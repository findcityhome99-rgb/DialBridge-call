import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { buildAndroidCompanionFiles } from './server/androidProject.ts';
import { buildZipBuffer } from './server/zipBuilder.ts';
import {
  hasConnectedBaileysSender,
  listBaileysSenders,
  reconnectBaileysSender,
  removeBaileysSender,
  sendViaBaileysPool,
  startBaileysPairing,
} from './server/waBaileys.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// Load projectId for Firebase ID token verification (requires no IAM role)
const firebaseConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8')) as {
  projectId: string;
};
const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

// Shared Gemini client (server-side only; never exposed to the browser)
function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

// ---------- Types ----------

interface SimInfo {
  slot: 1 | 2;
  carrier: string;
  number: string;
  signalStrength: number;
  active: boolean;
}

interface PairedDevice {
  name: string;
  model: string;
  androidVersion: string;
  battery: number;
  connectedAt: string;
  sim1: SimInfo;
  sim2: SimInfo;
}

interface ActiveCall {
  id: string;
  number: string;
  name: string;
  direction: 'outgoing' | 'incoming';
  simSlot: 1 | 2;
  state: 'ringing' | 'active';
  startedAt: string;
  answeredAt: string | null;
  muted: boolean;
  speaker: boolean;
  source: 'dialer' | 'queue' | 'api' | 'ai-agent';
}

interface CallLogRecord {
  id: string;
  number: string;
  name: string;
  direction: 'outgoing' | 'incoming';
  simSlot: 1 | 2;
  source: 'dialer' | 'queue' | 'api' | 'ai-agent';
  status: 'answered' | 'completed' | 'missed' | 'rejected' | 'failed' | 'dnd-skipped';
  durationSec: number;
  dtmfKey: string | null;
  dtmfAction: string | null;
  aiIntent: string | null;
  transcriptSummary: string | null;
  timestamp: string;
}

interface SmsLogRecord {
  id: string;
  number: string;
  name: string;
  direction: 'outgoing' | 'incoming';
  simSlot: 1 | 2;
  message: string;
  source: 'sms-panel' | 'api' | 'ivr-followup';
  status: 'sent' | 'delivered' | 'received' | 'dnd-skipped';
  timestamp: string;
}

interface StoredApiKey {
  id: string;
  label: string;
  prefix: string;
  hash: string;
  createdAt: string;
  lastUsedAt: string | null;
}

interface WebhookConfig {
  url: string;
  enabled: boolean;
  events: {
    callStarted: boolean;
    callEnded: boolean;
    dtmfPressed: boolean;
    smsReceived: boolean;
  };
  signingSecretPrefix: string;
}

interface WebhookDelivery {
  id: string;
  event: string;
  url: string;
  statusCode: number | null;
  ok: boolean;
  message: string;
  timestamp: string;
}

interface DeviceCommand {
  id: string;
  type: 'call.place' | 'call.answer' | 'call.end' | 'sms.send';
  action: 'CALL' | 'ANSWER' | 'END_CALL' | 'SEND_SMS';
  command: 'PLACE_CALL' | 'ANSWER_CALL' | 'END_CALL' | 'SEND_SMS';
  callId?: string;
  smsId?: string;
  number?: string;
  name?: string;
  message?: string;
  simSlot: 1 | 2;
  createdAt: string;
}

interface WaOtpStoredKey {
  id: string;
  label: string;
  prefix: string;
  hash: string;
  createdAt: string;
  lastUsedAt: string | null;
}

type WaOtpStyle = 'plain' | 'spaced' | 'spaced_grouped';

interface WaOtpApp {
  id: string;
  name: string;
  slug: string;
  template: string;
  otpLength: 4 | 6 | 8;
  otpStyle: WaOtpStyle;
  boldOtp: boolean;
  ttlSeconds: number;
  spintaxEnabled: boolean;
  apiKeys: WaOtpStoredKey[];
  createdAt: string;
  stats: {
    sent: number;
    verified: number;
    failed: number;
  };
}

interface WaOtpChallenge {
  hash: string;
  expiresAt: number;
  attempts: number;
}

type WaProvider = 'baileys' | 'meta' | 'sandbox';

interface WaOtpLogRecord {
  id: string;
  appId: string;
  appName: string;
  phone: string;
  event: 'otp_sent' | 'otp_verified' | 'otp_failed' | 'otp_expired' | 'cooldown_hit' | 'send_error';
  status: 'ok' | 'warn' | 'error';
  provider: WaProvider;
  detail: string;
  timestamp: string;
}

interface RoomState {
  ownerUid: string;
  roomId: string;
  roomLabel: string;
  pairingCode: string;
  pairedDevice: PairedDevice | null;
  activeCall: ActiveCall | null;
  pendingCommands: DeviceCommand[];
  callsLog: CallLogRecord[];
  smsLog: SmsLogRecord[];
  dndList: string[];
  apiKeys: StoredApiKey[];
  webhookConfig: WebhookConfig;
  webhookDeliveries: WebhookDelivery[];
  rateLimitPerMinute: number;
  waOtpProvider: WaProvider;
  waOtpApps: WaOtpApp[];
  waOtpChallenges: Map<string, WaOtpChallenge>;
  waOtpCooldowns: Map<string, number>;
  waOtpLogs: WaOtpLogRecord[];
}

interface AuthenticatedRequest extends Request {
  userUid?: string;
  userEmail?: string;
  room?: RoomState;
}

// ---------- Helpers ----------

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function generatePairingCode(): string {
  return String(crypto.randomInt(100000, 999999));
}

function hashSecret(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function normalizePhone(input: string): string {
  const trimmed = input.trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return '';
  return hasPlus ? `+${digits}` : digits;
}

function normalizeDialNumber(input: string): string {
  const trimmed = input.trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 3 || digits.length > 15) return '';
  return hasPlus ? `+${digits}` : digits;
}

function isValidSimSlot(value: unknown): value is 1 | 2 {
  return value === 1 || value === 2;
}

function isPrivateOrBlockedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    lower === 'localhost' ||
    lower === 'ip6-localhost' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower === '0.0.0.0' ||
    lower === '::1'
  ) {
    return true;
  }

  const ipVersion = net.isIP(lower);
  if (ipVersion === 4) {
    const parts = lower.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    return false;
  }
  if (ipVersion === 6) {
    if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) {
      return true;
    }
    if (lower.startsWith('::ffff:127.') || lower.startsWith('::ffff:10.') || lower.startsWith('::ffff:192.168.')) {
      return true;
    }
    return false;
  }
  return false;
}

function validateWebhookUrl(rawUrl: string): { ok: true; url: string } | { ok: false; error: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, error: 'Webhook URL must be a valid http or https URL.' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Webhook URL must use http:// or https://.' };
  }
  if (isPrivateOrBlockedHost(parsed.hostname)) {
    return { ok: false, error: 'Webhook URL cannot point to localhost or private network addresses.' };
  }
  return { ok: true, url: parsed.toString() };
}

function createRoomForUser(ownerUid: string): RoomState {
  const now = Date.now();
  return {
    ownerUid,
    roomId: `rm_${hashSecret(`dialbridge-room:${ownerUid}`).slice(0, 8)}`,
    roomLabel: 'Private Phone Room',
    pairingCode: generatePairingCode(),
    pairedDevice: null,
    activeCall: null,
    pendingCommands: [],
    callsLog: [
      {
        id: makeId('call'),
        number: '+919876543210',
        name: 'Rahul Sharma',
        direction: 'outgoing',
        simSlot: 1,
        source: 'queue',
        status: 'completed',
        durationSec: 46,
        dtmfKey: '1',
        dtmfAction: 'Interested — Callback requested',
        aiIntent: null,
        transcriptSummary: null,
        timestamp: new Date(now - 1000 * 60 * 38).toISOString(),
      },
      {
        id: makeId('call'),
        number: '+919811122233',
        name: 'Priya Nair',
        direction: 'outgoing',
        simSlot: 1,
        source: 'ai-agent',
        status: 'completed',
        durationSec: 68,
        dtmfKey: null,
        dtmfAction: null,
        aiIntent: 'Follow-up scheduled',
        transcriptSummary: 'Confirmed demo call for tomorrow at 4:00 PM IST.',
        timestamp: new Date(now - 1000 * 60 * 115).toISOString(),
      },
    ],
    smsLog: [
      {
        id: makeId('sms'),
        number: '+919876543210',
        name: 'Rahul Sharma',
        direction: 'outgoing',
        simSlot: 1,
        message: 'Hi Rahul, thanks for pressing 1! Our team will reach out shortly.',
        source: 'ivr-followup',
        status: 'delivered',
        timestamp: new Date(now - 1000 * 60 * 37).toISOString(),
      },
    ],
    dndList: [],
    apiKeys: [],
    webhookConfig: {
      url: '',
      enabled: false,
      events: {
        callStarted: true,
        callEnded: true,
        dtmfPressed: true,
        smsReceived: true,
      },
      signingSecretPrefix: `whsec_${crypto.randomBytes(4).toString('hex')}`,
    },
    webhookDeliveries: [],
    rateLimitPerMinute: 60,
    waOtpProvider: getWaProviderStatus().provider,
    waOtpApps: [
      {
        id: makeId('waapp'),
        name: 'DialBridge Auth',
        slug: 'dialbridge-auth',
        template: DEFAULT_WA_OTP_TEMPLATE,
        otpLength: 6,
        otpStyle: 'spaced_grouped',
        boldOtp: true,
        ttlSeconds: 300,
        spintaxEnabled: false,
        apiKeys: [],
        createdAt: new Date(now).toISOString(),
        stats: { sent: 0, verified: 0, failed: 0 },
      },
    ],
    waOtpChallenges: new Map(),
    waOtpCooldowns: new Map(),
    waOtpLogs: [],
  };
}

// ---------- WhatsApp OTP (OpenWA-OTP merged module) ----------

const DEFAULT_WA_OTP_TEMPLATE = [
  '*{{appName}}* — Verification Code',
  '',
  'Your one-time password (OTP) is:',
  '',
  '{{otp}}',
  '',
  'Valid for *{{expiry}} minutes*.',
  'Do not share this code with anyone.',
].join('\n');

const WA_OTP_COOLDOWN_SEC = Math.max(10, Number(process.env.RECIPIENT_COOLDOWN_SECONDS || 60));
const WA_OTP_MAX_ATTEMPTS = Math.max(3, Math.min(10, Number(process.env.OTP_MAX_ATTEMPTS || 5)));
const WA_OTP_MAX_LOGS = 100;

const WA_INTRO_VARIATIONS = [
  'Your one-time password (OTP) is:',
  'Here is your verification code:',
  'Use this one-time code to continue:',
];

const WA_FOOTNOTE_VARIATIONS = [
  'Do not share this code with anyone.',
  'Please keep this verification code private.',
  'For your security, never share this OTP.',
  'If you did not request this, you can safely ignore this message.',
];

function getWaProviderStatus(): {
  provider: WaProvider;
  metaConfigured: boolean;
  apiVersion: string;
  phoneNumberId: string;
  accessToken: string;
  templateName: string;
  templateLang: string;
} {
  const apiVersion = (process.env.WHATSAPP_API_VERSION || 'v21.0').trim();
  const phoneNumberId = (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  const accessToken = (process.env.WHATSAPP_ACCESS_TOKEN || '').trim();
  const templateName = (process.env.WHATSAPP_TEMPLATE_NAME || 'otp_verification').trim();
  const templateLang = (process.env.WHATSAPP_TEMPLATE_LANG || 'en_US').trim();
  const metaConfigured = Boolean(phoneNumberId && accessToken);
  const requested = (process.env.WHATSAPP_PROVIDER || 'sandbox').trim().toLowerCase();
  const provider: WaProvider =
    requested === 'meta' && metaConfigured
      ? 'meta'
      : requested === 'baileys'
        ? 'baileys'
        : 'sandbox';
  return {
    provider,
    metaConfigured,
    apiVersion,
    phoneNumberId,
    accessToken,
    templateName,
    templateLang,
  };
}

function getEffectiveWaProvider(room: RoomState): WaProvider {
  const cfg = getWaProviderStatus();
  if (room.waOtpProvider === 'meta') {
    return cfg.metaConfigured ? 'meta' : 'sandbox';
  }
  if (room.waOtpProvider === 'baileys') {
    return 'baileys';
  }
  if (hasConnectedBaileysSender(room.ownerUid)) {
    return 'baileys';
  }
  return 'sandbox';
}

function normalizeWaPhone(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  if (digits.length < 10 || digits.length > 15) return '';
  return digits;
}

function slugifyWaApp(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

function generateWaOtp(length: 4 | 6 | 8): string {
  const len = length === 4 || length === 8 ? length : 6;
  const min = 10 ** (len - 1);
  const max = 10 ** len;
  return String(crypto.randomInt(min, max));
}

function formatWaOtpValue(otp: string, style: WaOtpStyle, bold: boolean): string {
  let formatted = otp;
  if (style === 'spaced_grouped') {
    if (otp.length === 6) {
      formatted = `${otp.slice(0, 3).split('').join(' ')}  ${otp.slice(3).split('').join(' ')}`;
    } else if (otp.length === 4) {
      formatted = `${otp.slice(0, 2).split('').join(' ')}  ${otp.slice(2).split('').join(' ')}`;
    } else if (otp.length === 8) {
      formatted = `${otp.slice(0, 4).split('').join(' ')}  ${otp.slice(4).split('').join(' ')}`;
    } else {
      formatted = otp.split('').join(' ');
    }
  } else if (style === 'spaced') {
    formatted = otp.split('').join(' ');
  }
  return bold ? `*${formatted}*` : formatted;
}

function applyWaSpintax(text: string): string {
  return text.replace(/\{([^{}]+)\}/g, (match, group: string) => {
    if (!group.includes('|')) return match;
    const options = group
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean);
    if (options.length === 0) return match;
    return options[crypto.randomInt(0, options.length)];
  });
}

function renderWaOtpMessage(app: WaOtpApp, otp: string): string {
  let body = (app.template || DEFAULT_WA_OTP_TEMPLATE).trim();
  const formattedOtp = formatWaOtpValue(otp, app.otpStyle, app.boldOtp);
  const expiryMinutes = Math.max(1, Math.round(app.ttlSeconds / 60));

  if (app.spintaxEnabled) {
    body = applyWaSpintax(body);
    if (body.includes('Your one-time password (OTP) is:')) {
      body = body.replace(
        'Your one-time password (OTP) is:',
        WA_INTRO_VARIATIONS[crypto.randomInt(0, WA_INTRO_VARIATIONS.length)],
      );
    }
    if (body.includes('Do not share this code with anyone.')) {
      body = body.replace(
        'Do not share this code with anyone.',
        WA_FOOTNOTE_VARIATIONS[crypto.randomInt(0, WA_FOOTNOTE_VARIATIONS.length)],
      );
    }
  }

  return body
    .replaceAll('{{appName}}', app.name)
    .replaceAll('{{otp}}', formattedOtp)
    .replaceAll('{{expiry}}', String(expiryMinutes));
}

function hashWaOtp(appId: string, phone: string, otp: string): string {
  return crypto.createHash('sha256').update(`${appId}:${phone}:${otp}`).digest('hex');
}

function verifyHexHash(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function pruneWaOtpState(room: RoomState): void {
  const now = Date.now();
  for (const [key, rec] of room.waOtpChallenges.entries()) {
    if (rec.expiresAt <= now) room.waOtpChallenges.delete(key);
  }
  for (const [phone, until] of room.waOtpCooldowns.entries()) {
    if (until <= now) room.waOtpCooldowns.delete(phone);
  }
}

function addWaOtpLog(
  room: RoomState,
  entry: Omit<WaOtpLogRecord, 'id' | 'timestamp'>,
): void {
  room.waOtpLogs.unshift({
    id: makeId('walog'),
    ...entry,
    timestamp: new Date().toISOString(),
  });
  if (room.waOtpLogs.length > WA_OTP_MAX_LOGS) {
    room.waOtpLogs = room.waOtpLogs.slice(0, WA_OTP_MAX_LOGS);
  }
}

function serializeWaOtpApp(app: WaOtpApp) {
  return {
    id: app.id,
    name: app.name,
    slug: app.slug,
    template: app.template,
    otpLength: app.otpLength,
    otpStyle: app.otpStyle,
    boldOtp: app.boldOtp,
    ttlSeconds: app.ttlSeconds,
    spintaxEnabled: app.spintaxEnabled,
    createdAt: app.createdAt,
    stats: app.stats,
    apiKeys: app.apiKeys.map((k) => ({
      id: k.id,
      label: k.label,
      prefix: k.prefix,
      createdAt: k.createdAt,
      lastUsedAt: k.lastUsedAt,
    })),
  };
}

function createWaOtpKey(app: WaOtpApp, label: string): {
  rawKey: string;
  summary: { id: string; label: string; prefix: string; createdAt: string; lastUsedAt: string | null };
} {
  const rawKey = `wa_live_${crypto.randomBytes(24).toString('hex')}`;
  const stored: WaOtpStoredKey = {
    id: makeId('wak'),
    label: label.trim().slice(0, 50) || 'Default key',
    prefix: `${rawKey.slice(0, 14)}…`,
    hash: hashSecret(rawKey),
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
  };
  app.apiKeys.unshift(stored);
  app.apiKeys = app.apiKeys.slice(0, 10);
  return {
    rawKey,
    summary: {
      id: stored.id,
      label: stored.label,
      prefix: stored.prefix,
      createdAt: stored.createdAt,
      lastUsedAt: stored.lastUsedAt,
    },
  };
}

async function sendWaMessage(params: {
  room: RoomState;
  to: string;
  otp: string;
  text: string;
}): Promise<{ id: string | null; provider: WaProvider; senderLabel: string }> {
  const cfg = getWaProviderStatus();
  const provider = getEffectiveWaProvider(params.room);

  if (provider === 'sandbox') {
    return {
      id: `sbx_${crypto.randomBytes(6).toString('hex')}`,
      provider: 'sandbox',
      senderLabel: 'Sandbox Simulator',
    };
  }

  if (provider === 'baileys') {
    const sent = await sendViaBaileysPool({
      ownerUid: params.room.ownerUid,
      to: params.to,
      text: params.text,
    });
    return {
      id: sent.id,
      provider: 'baileys',
      senderLabel: sent.senderLabel,
    };
  }

  const safeVersion = /^v\d+\.\d+$/.test(cfg.apiVersion) ? cfg.apiVersion : 'v21.0';
  const safePhoneId = encodeURIComponent(cfg.phoneNumberId);
  const url = `https://graph.facebook.com/${safeVersion}/${safePhoneId}/messages`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: params.to,
      type: 'template',
      template: {
        name: cfg.templateName,
        language: { code: cfg.templateLang },
        components: [
          { type: 'body', parameters: [{ type: 'text', text: params.otp }] },
          {
            type: 'button',
            sub_type: 'url',
            index: '0',
            parameters: [{ type: 'text', text: params.otp }],
          },
        ],
      },
    }),
  });

  const data = (await response.json().catch(() => ({}))) as {
    messages?: Array<{ id?: string }>;
    error?: { message?: string };
  };
  if (!response.ok) {
    throw new Error(data?.error?.message || `Meta Cloud API error (${response.status})`);
  }

  return {
    id: data?.messages?.[0]?.id ?? null,
    provider: 'meta',
    senderLabel: 'Meta Cloud API',
  };
}

async function issueAndSendWaOtp(
  room: RoomState,
  app: WaOtpApp,
  rawPhone: unknown,
  opts: { allowSandboxEcho: boolean },
): Promise<
  | {
      ok: true;
      phone: string;
      expiresIn: number;
      provider: WaProvider;
      senderLabel: string;
      messageId: string | null;
      previewText: string;
      sandboxOtp?: string;
    }
  | { ok: false; status: number; error: string; retryAfter?: number }
> {
  pruneWaOtpState(room);
  const phone = normalizeWaPhone(rawPhone);
  if (!phone) {
    return { ok: false, status: 400, error: 'Enter a valid phone number with country code (e.g. 919876543210).' };
  }

  const activeProvider = getEffectiveWaProvider(room);
  const cooldownUntil = room.waOtpCooldowns.get(phone);
  if (cooldownUntil && cooldownUntil > Date.now()) {
    const retryAfter = Math.ceil((cooldownUntil - Date.now()) / 1000);
    addWaOtpLog(room, {
      appId: app.id,
      appName: app.name,
      phone: `+${phone}`,
      event: 'cooldown_hit',
      status: 'warn',
      provider: activeProvider,
      detail: `Rate cooldown active (${retryAfter}s remaining)`,
    });
    return {
      ok: false,
      status: 429,
      error: `Please wait ${retryAfter}s before requesting another OTP for this number.`,
      retryAfter,
    };
  }

  const otp = generateWaOtp(app.otpLength);
  const previewText = renderWaOtpMessage(app, otp);

  try {
    const delivery = await sendWaMessage({ room, to: phone, otp, text: previewText });
    const expiresAt = Date.now() + app.ttlSeconds * 1000;
    room.waOtpChallenges.set(`${app.id}:${phone}`, {
      hash: hashWaOtp(app.id, phone, otp),
      expiresAt,
      attempts: 0,
    });
    room.waOtpCooldowns.set(phone, Date.now() + WA_OTP_COOLDOWN_SEC * 1000);
    app.stats.sent += 1;
    addWaOtpLog(room, {
      appId: app.id,
      appName: app.name,
      phone: `+${phone}`,
      event: 'otp_sent',
      status: 'ok',
      provider: delivery.provider,
      detail:
        delivery.provider === 'meta'
          ? `Sent via Meta Cloud API (${app.otpLength} digits)`
          : delivery.provider === 'baileys'
            ? `Sent via ${delivery.senderLabel} (${app.otpLength} digits)`
            : `Simulated via Sandbox (${app.otpLength} digits)`,
    });

    return {
      ok: true,
      phone: `+${phone}`,
      expiresIn: app.ttlSeconds,
      provider: delivery.provider,
      senderLabel: delivery.senderLabel,
      messageId: delivery.id,
      previewText,
      ...(opts.allowSandboxEcho && delivery.provider === 'sandbox' ? { sandboxOtp: otp } : {}),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to deliver WhatsApp OTP.';
    addWaOtpLog(room, {
      appId: app.id,
      appName: app.name,
      phone: `+${phone}`,
      event: 'send_error',
      status: 'error',
      provider: activeProvider,
      detail: msg.slice(0, 140),
    });
    return { ok: false, status: 502, error: msg };
  }
}

function verifyWaOtpChallenge(
  room: RoomState,
  app: WaOtpApp,
  rawPhone: unknown,
  rawOtp: unknown,
): { ok: true; phone: string } | { ok: false; status: number; error: string; attemptsLeft?: number } {
  pruneWaOtpState(room);
  const phone = normalizeWaPhone(rawPhone);
  if (!phone) {
    return { ok: false, status: 400, error: 'Valid phone number is required.' };
  }
  const cleanOtp = typeof rawOtp === 'string' || typeof rawOtp === 'number' ? String(rawOtp).replace(/\D/g, '') : '';
  if (!cleanOtp) {
    return { ok: false, status: 400, error: 'OTP code is required.' };
  }

  const key = `${app.id}:${phone}`;
  const record = room.waOtpChallenges.get(key);
  const activeProvider = getEffectiveWaProvider(room);

  if (!record) {
    app.stats.failed += 1;
    addWaOtpLog(room, {
      appId: app.id,
      appName: app.name,
      phone: `+${phone}`,
      event: 'otp_expired',
      status: 'warn',
      provider: activeProvider,
      detail: 'OTP not found, expired, or already used',
    });
    return { ok: false, status: 400, error: 'OTP not found, expired, or already used.' };
  }

  if (Date.now() > record.expiresAt) {
    room.waOtpChallenges.delete(key);
    app.stats.failed += 1;
    addWaOtpLog(room, {
      appId: app.id,
      appName: app.name,
      phone: `+${phone}`,
      event: 'otp_expired',
      status: 'warn',
      provider: activeProvider,
      detail: 'OTP expired before verification',
    });
    return { ok: false, status: 400, error: 'OTP expired. Request a new code.' };
  }

  if (record.attempts >= WA_OTP_MAX_ATTEMPTS) {
    room.waOtpChallenges.delete(key);
    app.stats.failed += 1;
    return { ok: false, status: 429, error: 'Too many invalid attempts. Request a new OTP.' };
  }

  record.attempts += 1;
  const candidate = hashWaOtp(app.id, phone, cleanOtp);
  if (!verifyHexHash(record.hash, candidate)) {
    const attemptsLeft = Math.max(0, WA_OTP_MAX_ATTEMPTS - record.attempts);
    if (attemptsLeft === 0) room.waOtpChallenges.delete(key);
    app.stats.failed += 1;
    addWaOtpLog(room, {
      appId: app.id,
      appName: app.name,
      phone: `+${phone}`,
      event: 'otp_failed',
      status: 'warn',
      provider: activeProvider,
      detail: `Invalid OTP (${attemptsLeft} attempts left)`,
    });
    return { ok: false, status: 400, error: 'Invalid OTP.', attemptsLeft };
  }

  room.waOtpChallenges.delete(key);
  app.stats.verified += 1;
  addWaOtpLog(room, {
    appId: app.id,
    appName: app.name,
    phone: `+${phone}`,
    event: 'otp_verified',
    status: 'ok',
    provider: activeProvider,
    detail: 'OTP verified successfully',
  });
  return { ok: true, phone: `+${phone}` };
}

function extractWaApiKeyFromReq(req: Request): string {
  const xKey = req.header('x-api-key');
  if (xKey && xKey.trim()) return xKey.trim();
  const authHeader = req.header('authorization') || '';
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }
  return '';
}

function findWaAppBySlugAndKey(
  slug: string,
  rawKey: string,
): { room: RoomState; app: WaOtpApp } | null {
  if (!rawKey) return null;
  const candidateHash = Buffer.from(hashSecret(rawKey), 'hex');
  for (const room of rooms.values()) {
    const app = room.waOtpApps.find((entry) => entry.slug === slug);
    if (!app) continue;
    const matchedKey = app.apiKeys.find((k) => {
      const storedHash = Buffer.from(k.hash, 'hex');
      return (
        storedHash.length === candidateHash.length &&
        crypto.timingSafeEqual(storedHash, candidateHash)
      );
    });
    if (matchedKey) {
      matchedKey.lastUsedAt = new Date().toISOString();
      return { room, app };
    }
  }
  return null;
}

const waPublicBuckets = new Map<string, { count: number; resetAt: number }>();

function rateLimitWaOtpPublic(req: Request, res: Response, next: NextFunction): void {
  const ip = (req.ip || req.socket.remoteAddress || 'unknown').toString();
  const slug = String(req.params.slug || 'default');
  const key = `wa:${ip}:${slug}`;
  const now = Date.now();
  const windowMs = 60_000;
  const maxReqs = 30;
  const bucket = waPublicBuckets.get(key);
  if (!bucket || now >= bucket.resetAt) {
    waPublicBuckets.set(key, { count: 1, resetAt: now + windowMs });
    next();
    return;
  }
  if (bucket.count >= maxReqs) {
    res.setHeader('Retry-After', String(Math.ceil((bucket.resetAt - now) / 1000)));
    res.status(429).json({ error: 'Rate limit exceeded. Maximum 30 OTP API requests per minute per IP.' });
    return;
  }
  bucket.count += 1;
  next();
}

// Per-user isolated rooms
const rooms = new Map<string, RoomState>();
const sseClientsByUid = new Map<string, Set<Response>>();

function getOrCreateRoom(uid: string): RoomState {
  let room = rooms.get(uid);
  if (!room) {
    room = createRoomForUser(uid);
    rooms.set(uid, room);
  }
  return room;
}

function getClientSafeState(room: RoomState) {
  return {
    roomId: room.roomId,
    roomLabel: room.roomLabel,
    pairingCode: room.pairingCode,
    pairedDevice: room.pairedDevice,
    activeCall: room.activeCall,
    pendingCommandsCount: room.pendingCommands.length,
    callsLog: room.callsLog,
    smsLog: room.smsLog,
    dndList: room.dndList,
    apiKeys: room.apiKeys.map((k) => ({
      id: k.id,
      label: k.label,
      prefix: k.prefix,
      createdAt: k.createdAt,
      lastUsedAt: k.lastUsedAt,
    })),
    webhookConfig: room.webhookConfig,
    webhookDeliveries: room.webhookDeliveries,
    rateLimitPerMinute: room.rateLimitPerMinute,
  };
}

const COMMAND_TTL_MS = 5 * 60_000;
const UNCONFIRMED_CALL_STALE_MS = 90_000;
const STALE_CALL_MS = 15 * 60_000;
const DEVICE_ONLINE_WINDOW_MS = 45_000;

const roomLastDeviceSeenMs = new Map<string, number>();
const roomLastCallConfirmedMs = new Map<string, number>();

function isDeviceOnline(room: RoomState): boolean {
  const seen = roomLastDeviceSeenMs.get(room.roomId) ?? 0;
  return seen > 0 && Date.now() - seen <= DEVICE_ONLINE_WINDOW_MS;
}

function getLastDeviceSeenIso(room: RoomState): string | null {
  const seen = roomLastDeviceSeenMs.get(room.roomId);
  return seen ? new Date(seen).toISOString() : null;
}

function ensureDeviceAttached(
  room: RoomState,
  meta?: { name?: string; battery?: number },
): void {
  const now = Date.now();
  roomLastDeviceSeenMs.set(room.roomId, now);

  if (!room.pairedDevice) {
    room.pairedDevice = {
      name: meta?.name || 'Android Companion',
      model: 'DialBridge Companion',
      androidVersion: 'Android',
      battery:
        typeof meta?.battery === 'number' && Number.isFinite(meta.battery)
          ? Math.max(0, Math.min(100, Math.round(meta.battery)))
          : 100,
      connectedAt: new Date(now).toISOString(),
      sim1: {
        slot: 1,
        carrier: 'SIM 1',
        number: '',
        signalStrength: 4,
        active: true,
      },
      sim2: {
        slot: 2,
        carrier: 'SIM 2',
        number: '',
        signalStrength: 3,
        active: true,
      },
    };
    broadcastRoom(room);
    return;
  }

  let changed = false;
  if (meta?.name && room.pairedDevice.name !== meta.name) {
    room.pairedDevice.name = meta.name;
    changed = true;
  }
  if (typeof meta?.battery === 'number' && Number.isFinite(meta.battery)) {
    const rounded = Math.max(0, Math.min(100, Math.round(meta.battery)));
    if (room.pairedDevice.battery !== rounded) {
      room.pairedDevice.battery = rounded;
      changed = true;
    }
  }
  if (changed) {
    broadcastRoom(room);
  }
}

function pruneExpiredCommands(room: RoomState): void {
  const cutoff = Date.now() - COMMAND_TTL_MS;
  room.pendingCommands = room.pendingCommands.filter(
    (cmd) => new Date(cmd.createdAt).getTime() >= cutoff,
  );
}

function enqueueDeviceCommand(
  room: RoomState,
  input: Omit<DeviceCommand, 'id' | 'createdAt'>,
): DeviceCommand {
  pruneExpiredCommands(room);
  const cmd: DeviceCommand = {
    id: makeId('cmd'),
    ...input,
    createdAt: new Date().toISOString(),
  };
  room.pendingCommands.push(cmd);
  if (room.pendingCommands.length > 100) {
    room.pendingCommands = room.pendingCommands.slice(-100);
  }
  return cmd;
}

function drainDeviceCommands(room: RoomState, peek = false): DeviceCommand[] {
  pruneExpiredCommands(room);
  if (peek) {
    return [...room.pendingCommands];
  }
  const batch = room.pendingCommands;
  room.pendingCommands = [];
  return batch;
}

function parseSimSlot(value: unknown, fallback: 1 | 2 = 1): 1 | 2 | null {
  if (value === undefined || value === null || value === '') return fallback;
  const num = Number(value);
  if (num === 1 || num === 2) return num;
  return null;
}

function pickPhoneNumber(body: Record<string, unknown>, allowShort = false): string {
  for (const key of ['number', 'phone', 'to', 'phoneNumber', 'phone_number']) {
    const val = body[key];
    if (typeof val === 'string' && val.trim()) {
      return allowShort ? normalizeDialNumber(val) : normalizePhone(val);
    }
  }
  return '';
}

function releaseStaleActiveCall(room: RoomState, force = false): void {
  if (!room.activeCall) return;
  const startedMs = new Date(room.activeCall.startedAt).getTime();
  const ageMs = Date.now() - startedMs;
  const confirmedMs = roomLastCallConfirmedMs.get(room.roomId) ?? 0;
  const isConfirmedForCall = confirmedMs >= startedMs - 1000;

  if (force || ageMs > STALE_CALL_MS) {
    finalizeActiveCall(room, 'completed');
  } else if (!isConfirmedForCall && ageMs > UNCONFIRMED_CALL_STALE_MS) {
    finalizeActiveCall(room, 'failed');
  }
}

function broadcastRoom(room: RoomState): void {
  const clients = sseClientsByUid.get(room.ownerUid);
  if (!clients || clients.size === 0) return;
  const payload = `data: ${JSON.stringify(getClientSafeState(room))}\n\n`;
  for (const client of clients) {
    client.write(payload);
  }
}

async function dispatchWebhook(room: RoomState, eventName: string, data: Record<string, unknown>): Promise<void> {
  const cfg = room.webhookConfig;
  if (!cfg.enabled || !cfg.url) return;

  const eventMap: Record<string, boolean> = {
    'call.started': cfg.events.callStarted,
    'call.ended': cfg.events.callEnded,
    'dtmf.pressed': cfg.events.dtmfPressed,
    'sms.received': cfg.events.smsReceived,
  };
  if (eventName !== 'webhook.test' && eventMap[eventName] === false) return;

  const check = validateWebhookUrl(cfg.url);
  if (!check.ok) {
    room.webhookDeliveries.unshift({
      id: makeId('wh'),
      event: eventName,
      url: cfg.url,
      statusCode: null,
      ok: false,
      message: check.error,
      timestamp: new Date().toISOString(),
    });
    room.webhookDeliveries = room.webhookDeliveries.slice(0, 30);
    broadcastRoom(room);
    return;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const response = await fetch(check.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-DialBridge-Event': eventName,
        'X-DialBridge-Room': room.roomId,
      },
      body: JSON.stringify({
        event: eventName,
        roomId: room.roomId,
        timestamp: new Date().toISOString(),
        data,
      }),
      redirect: 'error',
      signal: controller.signal,
    });
    clearTimeout(timer);

    room.webhookDeliveries.unshift({
      id: makeId('wh'),
      event: eventName,
      url: check.url,
      statusCode: response.status,
      ok: response.ok,
      message: response.ok ? 'Delivered' : `HTTP ${response.status}`,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Network error';
    room.webhookDeliveries.unshift({
      id: makeId('wh'),
      event: eventName,
      url: check.url,
      statusCode: null,
      ok: false,
      message,
      timestamp: new Date().toISOString(),
    });
  }
  room.webhookDeliveries = room.webhookDeliveries.slice(0, 30);
  broadcastRoom(room);
}

// ---------- Auth Middlewares ----------

async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.header('authorization') || '';
  if (!authHeader.toLowerCase().startsWith('bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken) {
    res.status(401).json({ error: 'Missing authentication token.' });
    return;
  }
  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    req.userUid = decoded.uid;
    req.userEmail = decoded.email;
    req.room = getOrCreateRoom(decoded.uid);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired session token. Please sign in again.' });
  }
}

const ipBuckets = new Map<string, { count: number; resetAt: number }>();

function rateLimitV1(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const ip = (req.ip || req.socket.remoteAddress || 'unknown').toString();
  const now = Date.now();
  const windowMs = 60_000;
  const maxReqs = req.room?.rateLimitPerMinute ?? 60;
  const key = `${ip}:${req.room?.roomId ?? 'global'}`;
  const bucket = ipBuckets.get(key);

  if (!bucket || now >= bucket.resetAt) {
    ipBuckets.set(key, { count: 1, resetAt: now + windowMs });
    next();
    return;
  }
  if (bucket.count >= maxReqs) {
    res.setHeader('Retry-After', String(Math.ceil((bucket.resetAt - now) / 1000)));
    res.status(429).json({
      error: `Rate limit exceeded. Maximum ${maxReqs} requests/minute per IP.`,
    });
    return;
  }
  bucket.count += 1;
  next();
}

const deviceBuckets = new Map<string, { count: number; resetAt: number }>();

function rateLimitDevice(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const ip = (req.ip || req.socket.remoteAddress || 'unknown').toString();
  const now = Date.now();
  const windowMs = 60_000;
  const maxReqs = Math.max(120, req.room?.rateLimitPerMinute ?? 60);
  const key = `dev:${ip}:${req.room?.roomId ?? 'global'}`;
  const bucket = deviceBuckets.get(key);

  if (!bucket || now >= bucket.resetAt) {
    deviceBuckets.set(key, { count: 1, resetAt: now + windowMs });
    next();
    return;
  }
  if (bucket.count >= maxReqs) {
    res.setHeader('Retry-After', String(Math.ceil((bucket.resetAt - now) / 1000)));
    res.status(429).json({
      error: `Device rate limit exceeded. Maximum ${maxReqs} requests/minute per IP.`,
    });
    return;
  }
  bucket.count += 1;
  next();
}

function requireApiKey(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.header('authorization') || '';
  const xApiKey = req.header('x-api-key') || '';
  const xDeviceToken = req.header('x-device-token') || '';
  const xRoomToken = req.header('x-room-token') || '';
  let candidate = '';

  if (authHeader.toLowerCase().startsWith('bearer ')) {
    candidate = authHeader.slice(7).trim();
  } else if (authHeader.toLowerCase().startsWith('token ')) {
    candidate = authHeader.slice(6).trim();
  } else if (xApiKey) {
    candidate = xApiKey.trim();
  } else if (xDeviceToken) {
    candidate = xDeviceToken.trim();
  } else if (xRoomToken) {
    candidate = xRoomToken.trim();
  }

  if (!candidate) {
    res.status(401).json({
      error: 'Missing API key. Pass Authorization: Bearer <API_KEY>, X-API-Key, or X-Device-Token header.',
    });
    return;
  }

  const candidateHash = Buffer.from(hashSecret(candidate), 'hex');
  for (const room of rooms.values()) {
    const matched = room.apiKeys.find((entry) => {
      const storedHash = Buffer.from(entry.hash, 'hex');
      return (
        storedHash.length === candidateHash.length &&
        crypto.timingSafeEqual(storedHash, candidateHash)
      );
    });
    if (matched) {
      matched.lastUsedAt = new Date().toISOString();
      req.room = room;
      req.userUid = room.ownerUid;
      next();
      return;
    }
  }

  res.status(401).json({ error: 'Invalid or revoked API key.' });
}

function finalizeActiveCall(
  room: RoomState,
  status: 'completed' | 'rejected' | 'missed' | 'failed',
  dtmfKey?: string,
  dtmfAction?: string,
): CallLogRecord | null {
  const call = room.activeCall;
  if (!call) return null;

  const endTime = Date.now();
  const baseStart = call.answeredAt ? new Date(call.answeredAt).getTime() : endTime;
  const durationSec = status === 'completed' ? Math.max(1, Math.round((endTime - baseStart) / 1000)) : 0;

  const record: CallLogRecord = {
    id: call.id,
    number: call.number,
    name: call.name,
    direction: call.direction,
    simSlot: call.simSlot,
    source: call.source,
    status,
    durationSec,
    dtmfKey: dtmfKey ?? null,
    dtmfAction: dtmfAction ?? null,
    aiIntent: null,
    transcriptSummary: null,
    timestamp: new Date().toISOString(),
  };

  room.callsLog.unshift(record);
  room.callsLog = room.callsLog.slice(0, 200);
  room.activeCall = null;
  roomLastCallConfirmedMs.delete(room.roomId);
  broadcastRoom(room);
  void dispatchWebhook(room, 'call.ended', { ...record });
  return record;
}

// ---------- Express App ----------

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

// Lightweight health check for Cloud Run & uptime monitoring
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'dialbridge' });
});

// ---------- Android Companion Device Pairing & Sync (/api/device/* & /v1/api/device/*) ----------

const pairAttemptBuckets = new Map<string, { count: number; resetAt: number }>();

function rateLimitDevicePair(req: Request, res: Response, next: NextFunction): void {
  const ip = (req.ip || req.socket.remoteAddress || 'unknown').toString();
  const body = (req.body ?? {}) as Record<string, unknown>;
  const rawRoom =
    typeof body.roomId === 'string'
      ? body.roomId
      : typeof body.room_id === 'string'
        ? body.room_id
        : '';
  const safeRoomKey = rawRoom.trim().toLowerCase().slice(0, 64) || 'unknown';
  const roomKey = `${ip}:${safeRoomKey}`;
  const ipKey = `ip:${ip}`;
  const now = Date.now();
  const windowMs = 15 * 60_000;
  const maxRoomAttempts = 8;
  const maxIpAttempts = 25;

  if (pairAttemptBuckets.size > 5000) {
    for (const [k, v] of pairAttemptBuckets) {
      if (now >= v.resetAt) pairAttemptBuckets.delete(k);
    }
  }

  for (const [key, limit] of [
    [roomKey, maxRoomAttempts],
    [ipKey, maxIpAttempts],
  ] as const) {
    const bucket = pairAttemptBuckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      pairAttemptBuckets.set(key, { count: 1, resetAt: now + windowMs });
    } else if (bucket.count >= limit) {
      res.setHeader('Retry-After', String(Math.ceil((bucket.resetAt - now) / 1000)));
      res.status(429).json({
        error: 'Too many pairing attempts. Please wait a few minutes and try again.',
      });
      return;
    } else {
      bucket.count += 1;
    }
  }
  next();
}

function constantTimeMatch(a: string, b: string): boolean {
  const ha = Buffer.from(hashSecret(a), 'hex');
  const hb = Buffer.from(hashSecret(b), 'hex');
  return ha.length === hb.length && crypto.timingSafeEqual(ha, hb);
}

function pickString(source: Record<string, unknown>, keys: string[], maxLen: number): string {
  for (const key of keys) {
    const val = source[key];
    if (typeof val === 'string' && val.trim()) {
      return val.trim().slice(0, maxLen);
    }
  }
  return '';
}

function handleDevicePair(req: Request, res: Response): void {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const roomId = pickString(body, ['roomId', 'room_id'], 64);
  const pairingCodeRaw = pickString(body, ['pairingCode', 'pairing_code', 'code'], 16);
  const pairingCode = pairingCodeRaw.replace(/\D/g, '').slice(0, 6);

  if (!roomId || pairingCode.length !== 6) {
    res.status(400).json({ error: 'Valid roomId and 6-digit pairingCode are required.' });
    return;
  }

  // Locate room by roomId without leaking existence
  let matchedRoom: RoomState | null = null;
  for (const candidate of rooms.values()) {
    if (constantTimeMatch(candidate.roomId, roomId)) {
      matchedRoom = candidate;
      break;
    }
  }

  if (!matchedRoom || !constantTimeMatch(matchedRoom.pairingCode, pairingCode)) {
    res.status(401).json({
      error: 'Invalid room ID or pairing code. Check your DialBridge web dashboard for the latest code.',
    });
    return;
  }

  const deviceName =
    pickString(body, ['deviceName', 'device_name', 'name'], 60) || 'Android Companion';
  const model =
    pickString(body, ['model', 'deviceModel', 'device_model'], 60) || 'DialBridge Agent';
  const androidVersion =
    pickString(body, ['androidVersion', 'android_version'], 20) || 'Android';
  const rawBattery = Number(body.battery);
  const battery = Number.isFinite(rawBattery)
    ? Math.max(0, Math.min(100, Math.round(rawBattery)))
    : 100;

  const sim1Obj = (body.sim1 && typeof body.sim1 === 'object' ? body.sim1 : {}) as Record<string, unknown>;
  const sim2Obj = (body.sim2 && typeof body.sim2 === 'object' ? body.sim2 : {}) as Record<string, unknown>;

  const sim1Carrier =
    pickString(body, ['sim1Carrier', 'sim1_carrier'], 30) ||
    pickString(sim1Obj, ['carrier', 'operator', 'name'], 30) ||
    'SIM 1';
  const sim1NumberRaw =
    pickString(body, ['sim1Number', 'sim1_number'], 24) ||
    pickString(sim1Obj, ['number', 'phoneNumber'], 24);
  const sim2Carrier =
    pickString(body, ['sim2Carrier', 'sim2_carrier'], 30) ||
    pickString(sim2Obj, ['carrier', 'operator', 'name'], 30) ||
    'SIM 2';
  const sim2NumberRaw =
    pickString(body, ['sim2Number', 'sim2_number'], 24) ||
    pickString(sim2Obj, ['number', 'phoneNumber'], 24);

  matchedRoom.pairedDevice = {
    name: deviceName,
    model,
    androidVersion,
    battery,
    connectedAt: new Date().toISOString(),
    sim1: {
      slot: 1,
      carrier: sim1Carrier,
      number: normalizePhone(sim1NumberRaw) || matchedRoom.pairedDevice?.sim1.number || '',
      signalStrength: 4,
      active: true,
    },
    sim2: {
      slot: 2,
      carrier: sim2Carrier,
      number: normalizePhone(sim2NumberRaw) || matchedRoom.pairedDevice?.sim2.number || '',
      signalStrength: 3,
      active: true,
    },
  };

  // Rotate one-time 6-digit pairing code immediately after successful pairing
  matchedRoom.pairingCode = generatePairingCode();

  // Issue a scoped device token (stored as SHA-256 hash only)
  const rawToken = `db_dev_${crypto.randomBytes(24).toString('base64url')}`;
  matchedRoom.apiKeys.unshift({
    id: makeId('devkey'),
    label: `Android Agent (${deviceName})`,
    prefix: `${rawToken.slice(0, 12)}...`,
    hash: hashSecret(rawToken),
    createdAt: new Date().toISOString(),
    lastUsedAt: new Date().toISOString(),
  });
  // Keep room key list bounded
  matchedRoom.apiKeys = matchedRoom.apiKeys.slice(0, 20);

  // Clear failed pairing counter for this caller/room on successful pair
  const callerIp = (req.ip || req.socket.remoteAddress || 'unknown').toString();
  pairAttemptBuckets.delete(`${callerIp}:${roomId.toLowerCase()}`);

  broadcastRoom(matchedRoom);

  res.json({
    ok: true,
    connected: true,
    paired: true,
    status: 'paired',
    roomId: matchedRoom.roomId,
    token: rawToken,
    deviceToken: rawToken,
    apiKey: rawToken,
    pollIntervalMs: 3000,
    pollUrl: '/api/device/commands',
    heartbeatUrl: '/api/device/heartbeat',
    eventsUrl: '/api/device/events',
    pairedDevice: matchedRoom.pairedDevice,
  });
}

function handleDeviceStatus(req: AuthenticatedRequest, res: Response): void {
  const room = req.room!;
  ensureDeviceAttached(room);
  pruneExpiredCommands(room);
  res.json({
    ok: true,
    connected: Boolean(room.pairedDevice),
    deviceOnline: isDeviceOnline(room),
    lastDeviceSeenAt: getLastDeviceSeenIso(room),
    paired: Boolean(room.pairedDevice),
    status: room.pairedDevice ? 'online' : 'unpaired',
    roomId: room.roomId,
    pairedDevice: room.pairedDevice,
    activeCall: room.activeCall,
    pendingCommandsCount: room.pendingCommands.length,
    pollUrl: '/api/device/commands',
    heartbeatUrl: '/api/device/heartbeat',
    eventsUrl: '/api/device/events',
  });
}

function handleDeviceHeartbeat(req: AuthenticatedRequest, res: Response): void {
  const room = req.room!;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const rawBattery = Number(body.battery);
  const devName = pickString(body, ['deviceName', 'device_name', 'name'], 60);
  ensureDeviceAttached(room, {
    name: devName || undefined,
    battery: Number.isFinite(rawBattery) ? rawBattery : undefined,
  });
  pruneExpiredCommands(room);
  const shouldDrain = body.poll === true;
  const commands = shouldDrain ? drainDeviceCommands(room, false) : undefined;
  res.json({
    ok: true,
    status: 'online',
    deviceOnline: true,
    lastDeviceSeenAt: getLastDeviceSeenIso(room),
    roomId: room.roomId,
    activeCall: room.activeCall,
    pendingCommandsCount: room.pendingCommands.length,
    ...(shouldDrain ? { commands } : {}),
  });
}

function handleDeviceCommands(req: AuthenticatedRequest, res: Response): void {
  const room = req.room!;
  ensureDeviceAttached(room);
  const peek = req.query.peek === '1' || req.query.peek === 'true';
  const commands = drainDeviceCommands(room, peek);
  res.json({
    ok: true,
    deviceOnline: true,
    lastDeviceSeenAt: getLastDeviceSeenIso(room),
    roomId: room.roomId,
    commands,
    activeCall: room.activeCall,
  });
}

function handleDeviceAck(req: AuthenticatedRequest, res: Response): void {
  const room = req.room!;
  ensureDeviceAttached(room);
  res.json({ ok: true, roomId: room.roomId, pendingCommandsCount: room.pendingCommands.length });
}

function handleDeviceEvents(req: AuthenticatedRequest, res: Response): void {
  const room = req.room!;
  ensureDeviceAttached(room);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const eventType = pickString(body, ['event', 'type', 'status'], 40).toLowerCase();
  const numberRaw = pickString(body, ['number', 'from', 'phoneNumber'], 24);
  const cleanNumber = normalizeDialNumber(numberRaw);
  const simSlot = parseSimSlot(body.simSlot, 1) ?? 1;

  if (eventType === 'sms.received' && cleanNumber) {
    const message = pickString(body, ['message', 'body', 'text'], 1000);
    if (message) {
      const record: SmsLogRecord = {
        id: makeId('sms'),
        number: cleanNumber,
        name: pickString(body, ['name'], 60) || cleanNumber,
        direction: 'incoming',
        simSlot,
        message,
        source: 'sms-panel',
        status: 'received',
        timestamp: new Date().toISOString(),
      };
      room.smsLog.unshift(record);
      room.smsLog = room.smsLog.slice(0, 200);
      broadcastRoom(room);
      void dispatchWebhook(room, 'sms.received', { ...record });
    }
  } else if (
    eventType === 'call.ended' ||
    eventType === 'call.completed' ||
    eventType === 'call.failed' ||
    eventType === 'call.rejected'
  ) {
    if (eventType === 'call.failed') {
      const reason = pickString(body, ['error', 'reason', 'message'], 200);
      console.warn(`[DialBridge] call.failed room=${room.roomId} number=${cleanNumber || 'unknown'} sim=${simSlot} reason=${reason || 'none'}`);
    }
    if (room.activeCall) {
      const finalStatus =
        eventType === 'call.rejected'
          ? 'rejected'
          : eventType === 'call.failed'
            ? 'failed'
            : 'completed';
      finalizeActiveCall(room, finalStatus);
    }
  } else if (eventType === 'call.answered' && room.activeCall) {
    roomLastCallConfirmedMs.set(room.roomId, Date.now());
    room.activeCall.state = 'active';
    room.activeCall.answeredAt = room.activeCall.answeredAt ?? new Date().toISOString();
    broadcastRoom(room);
  } else if (eventType === 'call.started' || eventType === 'call.ringing') {
    roomLastCallConfirmedMs.set(room.roomId, Date.now());
    if (cleanNumber && !room.activeCall) {
      const nowIso = new Date().toISOString();
      room.activeCall = {
        id: makeId('call'),
        number: cleanNumber,
        name: pickString(body, ['name'], 60) || cleanNumber,
        direction: eventType === 'call.ringing' ? 'incoming' : 'outgoing',
        simSlot,
        state: eventType === 'call.ringing' ? 'ringing' : 'active',
        startedAt: nowIso,
        answeredAt: eventType === 'call.ringing' ? null : nowIso,
        muted: false,
        speaker: false,
        source: 'dialer',
      };
      broadcastRoom(room);
      void dispatchWebhook(room, 'call.started', { ...room.activeCall });
    } else if (room.activeCall) {
      broadcastRoom(room);
    }
  } else if (eventType === 'dtmf.pressed') {
    const key = pickString(body, ['dtmfKey', 'digit', 'key'], 2);
    if (key) {
      void dispatchWebhook(room, 'dtmf.pressed', {
        callId: room.activeCall?.id ?? null,
        number: cleanNumber || room.activeCall?.number || '',
        dtmfKey: key,
      });
    }
  }

  res.json({ ok: true, received: true });
}

app.post('/api/device/pair', rateLimitDevicePair, handleDevicePair);
app.post('/v1/api/device/pair', rateLimitDevicePair, handleDevicePair);
app.post('/api/device/heartbeat', requireApiKey, rateLimitDevice, handleDeviceHeartbeat);
app.post('/v1/api/device/heartbeat', requireApiKey, rateLimitDevice, handleDeviceHeartbeat);
app.get('/api/device/commands', requireApiKey, rateLimitDevice, handleDeviceCommands);
app.get('/v1/api/device/commands', requireApiKey, rateLimitDevice, handleDeviceCommands);
app.post('/api/device/events', requireApiKey, rateLimitDevice, handleDeviceEvents);
app.post('/v1/api/device/events', requireApiKey, rateLimitDevice, handleDeviceEvents);
app.get('/api/device/poll', requireApiKey, rateLimitDevice, handleDeviceCommands);
app.get('/v1/api/device/poll', requireApiKey, rateLimitDevice, handleDeviceCommands);
app.post('/api/device/ack', requireApiKey, rateLimitDevice, handleDeviceAck);
app.post('/v1/api/device/ack', requireApiKey, rateLimitDevice, handleDeviceAck);
app.get('/api/device/status', requireApiKey, rateLimitDevice, handleDeviceStatus);
app.get('/v1/api/device/status', requireApiKey, rateLimitDevice, handleDeviceStatus);
app.post('/api/device/reconnect', requireApiKey, rateLimitDevice, handleDeviceStatus);
app.post('/v1/api/device/reconnect', requireApiKey, rateLimitDevice, handleDeviceStatus);

// ---------- External REST API (/api/v1/*, room API-key authenticated) ----------

app.post('/api/v1/calls', requireApiKey, rateLimitV1, (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const cleanNumber = pickPhoneNumber(body, true);
  const simSlot = parseSimSlot(body.simSlot ?? body.sim_slot ?? body.sim, 1);
  const rawName = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 60) : 'API Call';
  const force = body.force === true;

  if (!cleanNumber) {
    res.status(400).json({ error: 'Provide a valid phone number in `number` (3–15 digits).' });
    return;
  }
  if (!simSlot) {
    res.status(400).json({ error: '`simSlot` must be 1 or 2.' });
    return;
  }
  if (!room.pairedDevice) {
    res.status(409).json({ error: 'No paired Android phone connected to this room.' });
    return;
  }
  if (room.dndList.includes(cleanNumber)) {
    res.status(403).json({ error: 'Number is on the room DND suppression list.' });
    return;
  }

  releaseStaleActiveCall(room, force);
  if (room.activeCall) {
    res.status(409).json({
      error: 'Line busy: another call is currently active. Call POST /api/v1/calls/end or pass {"force":true}.',
    });
    return;
  }

  const nowIso = new Date().toISOString();
  room.activeCall = {
    id: makeId('call'),
    number: cleanNumber,
    name: rawName,
    direction: 'outgoing',
    simSlot,
    state: 'active',
    startedAt: nowIso,
    answeredAt: nowIso,
    muted: false,
    speaker: false,
    source: 'api',
  };
  const cmd = enqueueDeviceCommand(room, {
    type: 'call.place',
    action: 'CALL',
    command: 'PLACE_CALL',
    callId: room.activeCall.id,
    number: cleanNumber,
    name: rawName,
    simSlot,
  });
  broadcastRoom(room);
  void dispatchWebhook(room, 'call.started', { ...room.activeCall });
  res.status(201).json({
    ok: true,
    queuedToDevice: true,
    deviceOnline: isDeviceOnline(room),
    lastDeviceSeenAt: getLastDeviceSeenIso(room),
    commandId: cmd.id,
    call: room.activeCall,
  });
});

app.post('/api/v1/calls/answer', requireApiKey, rateLimitV1, (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  if (!room.activeCall) {
    res.status(404).json({ error: 'No ringing call to answer.' });
    return;
  }
  room.activeCall.state = 'active';
  room.activeCall.answeredAt = new Date().toISOString();
  const cmd = enqueueDeviceCommand(room, {
    type: 'call.answer',
    action: 'ANSWER',
    command: 'ANSWER_CALL',
    callId: room.activeCall.id,
    number: room.activeCall.number,
    simSlot: room.activeCall.simSlot,
  });
  broadcastRoom(room);
  res.json({ ok: true, queuedToDevice: true, commandId: cmd.id, call: room.activeCall });
});

app.post('/api/v1/calls/end', requireApiKey, rateLimitV1, (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  if (!room.activeCall) {
    res.status(404).json({ error: 'No active call to end.' });
    return;
  }
  const active = room.activeCall;
  const cmd = enqueueDeviceCommand(room, {
    type: 'call.end',
    action: 'END_CALL',
    command: 'END_CALL',
    callId: active.id,
    number: active.number,
    simSlot: active.simSlot,
  });
  const record = finalizeActiveCall(room, 'completed');
  res.json({ ok: true, queuedToDevice: true, commandId: cmd.id, call: record });
});

app.post('/api/v1/sms', requireApiKey, rateLimitV1, (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const { number, numbers, message } = body;
  const simSlot = parseSimSlot(body.simSlot ?? body.sim_slot ?? body.sim, 1);
  const list: string[] = Array.isArray(numbers)
    ? numbers.map(String)
    : typeof number === 'string'
      ? [number]
      : [];

  if (list.length === 0) {
    res.status(400).json({ error: 'Provide `number` or `numbers` array.' });
    return;
  }
  if (list.length > 100) {
    res.status(400).json({ error: 'Bulk SMS accepts up to 100 numbers per request.' });
    return;
  }
  if (typeof message !== 'string' || !message.trim()) {
    res.status(400).json({ error: 'Provide non-empty `message` string.' });
    return;
  }
  if (!simSlot) {
    res.status(400).json({ error: '`simSlot` must be 1 or 2.' });
    return;
  }
  if (!room.pairedDevice) {
    res.status(409).json({ error: 'No paired Android phone connected to this room.' });
    return;
  }

  const results: SmsLogRecord[] = [];
  for (const raw of list) {
    const cleanNum = normalizePhone(raw);
    if (!cleanNum) continue;
    const isDnd = room.dndList.includes(cleanNum);
    const trimmedMessage = message.trim().slice(0, 640);
    const rec: SmsLogRecord = {
      id: makeId('sms'),
      number: cleanNum,
      name: cleanNum,
      direction: 'outgoing',
      simSlot,
      message: trimmedMessage,
      source: 'api',
      status: isDnd ? 'dnd-skipped' : 'sent',
      timestamp: new Date().toISOString(),
    };
    if (!isDnd) {
      enqueueDeviceCommand(room, {
        type: 'sms.send',
        action: 'SEND_SMS',
        command: 'SEND_SMS',
        smsId: rec.id,
        number: cleanNum,
        message: trimmedMessage,
        simSlot,
      });
    }
    room.smsLog.unshift(rec);
    results.push(rec);
  }
  room.smsLog = room.smsLog.slice(0, 300);
  broadcastRoom(room);
  res.status(201).json({ ok: true, queued: results.length, messages: results });
});

app.get('/api/v1/logs', requireApiKey, rateLimitV1, (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  res.json({
    ok: true,
    roomId: room.roomId,
    calls: room.callsLog.slice(0, 50),
    sms: room.smsLog.slice(0, 50),
  });
});

// ---------- Authenticated Dashboard Routes (/api/*, Firebase ID Token) ----------

app.get('/api/state', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  res.json(getClientSafeState(req.room!));
});

// Stream live room updates over fetch + Bearer header (never puts token in URL query string)
app.get('/api/events', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  const uid = req.userUid!;
  const room = req.room!;
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  res.write(`data: ${JSON.stringify(getClientSafeState(room))}\n\n`);

  let set = sseClientsByUid.get(uid);
  if (!set) {
    set = new Set();
    sseClientsByUid.set(uid, set);
  }
  set.add(res);

  const heartbeat = setInterval(() => {
    res.write(': keep-alive\n\n');
  }, 25_000);

  req.on('close', () => {
    clearInterval(heartbeat);
    const activeSet = sseClientsByUid.get(uid);
    activeSet?.delete(res);
    if (activeSet && activeSet.size === 0) {
      sseClientsByUid.delete(uid);
    }
  });
});

// Sync Firestore-persisted settings & DND list into active room memory on login
app.post('/api/room/sync', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  const { roomLabel, rateLimitPerMinute, dndList } = req.body ?? {};
  if (typeof roomLabel === 'string' && roomLabel.trim()) {
    room.roomLabel = roomLabel.trim().slice(0, 60);
  }
  if (typeof rateLimitPerMinute === 'number' && rateLimitPerMinute >= 10 && rateLimitPerMinute <= 300) {
    room.rateLimitPerMinute = Math.round(rateLimitPerMinute);
  }
  if (Array.isArray(dndList)) {
    const cleanList = dndList
      .map((item) => (typeof item === 'string' ? normalizePhone(item) : ''))
      .filter(Boolean);
    room.dndList = Array.from(new Set(cleanList)).slice(0, 200);
  }
  broadcastRoom(room);
  res.json({ ok: true, state: getClientSafeState(room) });
});

app.post('/api/room/pair', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  const { name, model, androidVersion, sim1Carrier, sim1Number, sim2Carrier, sim2Number } = req.body ?? {};
  room.pairedDevice = {
    name: typeof name === 'string' && name.trim() ? name.trim().slice(0, 60) : 'Pixel 8 Pro',
    model: typeof model === 'string' && model.trim() ? model.trim().slice(0, 60) : 'Android Companion v2.4',
    androidVersion: typeof androidVersion === 'string' && androidVersion.trim() ? androidVersion.trim().slice(0, 20) : 'Android 15',
    battery: 84,
    connectedAt: new Date().toISOString(),
    sim1: {
      slot: 1,
      carrier: typeof sim1Carrier === 'string' && sim1Carrier.trim() ? sim1Carrier.trim().slice(0, 30) : 'Jio True 5G',
      number: typeof sim1Number === 'string' && normalizePhone(sim1Number) ? normalizePhone(sim1Number) : '+919800112233',
      signalStrength: 4,
      active: true,
    },
    sim2: {
      slot: 2,
      carrier: typeof sim2Carrier === 'string' && sim2Carrier.trim() ? sim2Carrier.trim().slice(0, 30) : 'Airtel',
      number: typeof sim2Number === 'string' && normalizePhone(sim2Number) ? normalizePhone(sim2Number) : '+919800445566',
      signalStrength: 3,
      active: true,
    },
  };
  broadcastRoom(room);
  res.json({ ok: true, state: getClientSafeState(room) });
});

app.post('/api/room/unpair', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  if (room.activeCall) finalizeActiveCall(room, 'completed');
  room.pairedDevice = null;
  broadcastRoom(room);
  res.json({ ok: true, state: getClientSafeState(room) });
});

app.post('/api/room/rotate-code', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  room.pairingCode = generatePairingCode();
  broadcastRoom(room);
  res.json({ ok: true, pairingCode: room.pairingCode });
});

app.post('/api/dialer/call', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const cleanNumber = pickPhoneNumber(body, true);
  const simSlot = parseSimSlot(body.simSlot ?? body.sim_slot ?? body.sim, 1);
  const name = body.name;
  const force = body.force === true;
  if (!cleanNumber) {
    res.status(400).json({ error: 'Enter a valid phone number (3–15 digits).' });
    return;
  }
  if (!simSlot) {
    res.status(400).json({ error: 'simSlot must be 1 or 2.' });
    return;
  }
  if (!room.pairedDevice) {
    res.status(409).json({ error: 'No Android phone connected yet. Start Bridge Service in the APK or click "Pair Android APK".' });
    return;
  }
  releaseStaleActiveCall(room, force);
  if (room.activeCall) {
    res.status(409).json({ error: 'Another call is already active on the paired line. Click End Call or retry after 90s.' });
    return;
  }

  const nowIso = new Date().toISOString();
  const callName = typeof name === 'string' && name.trim() ? name.trim().slice(0, 60) : 'Direct Dial';
  room.activeCall = {
    id: makeId('call'),
    number: cleanNumber,
    name: callName,
    direction: 'outgoing',
    simSlot,
    state: 'active',
    startedAt: nowIso,
    answeredAt: nowIso,
    muted: false,
    speaker: false,
    source: 'dialer',
  };
  const cmd = enqueueDeviceCommand(room, {
    type: 'call.place',
    action: 'CALL',
    command: 'PLACE_CALL',
    callId: room.activeCall.id,
    number: cleanNumber,
    name: callName,
    simSlot,
  });
  broadcastRoom(room);
  void dispatchWebhook(room, 'call.started', { ...room.activeCall });
  res.json({
    ok: true,
    queuedToDevice: true,
    deviceOnline: isDeviceOnline(room),
    lastDeviceSeenAt: getLastDeviceSeenIso(room),
    commandId: cmd.id,
    call: room.activeCall,
  });
});

app.post('/api/dialer/simulate-incoming', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  if (!room.pairedDevice) {
    res.status(409).json({ error: 'Pair an Android phone first to receive incoming calls.' });
    return;
  }
  if (room.activeCall) {
    res.status(409).json({ error: 'A call is already active.' });
    return;
  }
  const { number = '+919820112244', name = 'Ankit Verma', simSlot = 1 } = req.body ?? {};
  const cleanNumber = typeof number === 'string' ? normalizePhone(number) || '+919820112244' : '+919820112244';
  const slot: 1 | 2 = isValidSimSlot(simSlot) ? simSlot : 1;
  room.activeCall = {
    id: makeId('call'),
    number: cleanNumber,
    name: typeof name === 'string' && name.trim() ? name.trim().slice(0, 60) : 'Incoming Caller',
    direction: 'incoming',
    simSlot: slot,
    state: 'ringing',
    startedAt: new Date().toISOString(),
    answeredAt: null,
    muted: false,
    speaker: false,
    source: 'dialer',
  };
  broadcastRoom(room);
  void dispatchWebhook(room, 'call.started', { ...room.activeCall });
  res.json({ ok: true, call: room.activeCall });
});

app.post('/api/dialer/answer', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  if (!room.activeCall) {
    res.status(404).json({ error: 'No incoming call to answer.' });
    return;
  }
  room.activeCall.state = 'active';
  room.activeCall.answeredAt = new Date().toISOString();
  enqueueDeviceCommand(room, {
    type: 'call.answer',
    action: 'ANSWER',
    command: 'ANSWER_CALL',
    callId: room.activeCall.id,
    number: room.activeCall.number,
    simSlot: room.activeCall.simSlot,
  });
  broadcastRoom(room);
  res.json({ ok: true, call: room.activeCall });
});

app.post('/api/dialer/end', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  if (!room.activeCall) {
    res.status(404).json({ error: 'No active call to end.' });
    return;
  }
  const active = room.activeCall;
  enqueueDeviceCommand(room, {
    type: 'call.end',
    action: 'END_CALL',
    command: 'END_CALL',
    callId: active.id,
    number: active.number,
    simSlot: active.simSlot,
  });
  const status = req.body?.status === 'rejected' || active.state === 'ringing' ? 'rejected' : 'completed';
  const record = finalizeActiveCall(room, status);
  res.json({ ok: true, record });
});

app.post('/api/dialer/toggle-control', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  if (!room.activeCall) {
    res.status(404).json({ error: 'No active call.' });
    return;
  }
  if (typeof req.body?.muted === 'boolean') room.activeCall.muted = req.body.muted;
  if (typeof req.body?.speaker === 'boolean') room.activeCall.speaker = req.body.speaker;
  broadcastRoom(room);
  res.json({ ok: true, call: room.activeCall });
});

app.post('/api/sms/send', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  const { numbers, message, simSlot = 1, source = 'sms-panel' } = req.body ?? {};
  if (!Array.isArray(numbers) || numbers.length === 0) {
    res.status(400).json({ error: 'Provide at least one recipient phone number.' });
    return;
  }
  if (numbers.length > 100) {
    res.status(400).json({ error: 'Bulk SMS accepts up to 100 numbers per request.' });
    return;
  }
  if (typeof message !== 'string' || !message.trim()) {
    res.status(400).json({ error: 'Message text cannot be empty.' });
    return;
  }
  if (!isValidSimSlot(simSlot)) {
    res.status(400).json({ error: 'simSlot must be 1 or 2.' });
    return;
  }
  if (!room.pairedDevice) {
    res.status(409).json({ error: 'Pair an Android phone before sending SMS.' });
    return;
  }

  const created: SmsLogRecord[] = [];
  for (const entry of numbers) {
    const rawNum = typeof entry === 'string' ? entry : entry?.number ?? '';
    const rawName = typeof entry === 'object' && typeof entry?.name === 'string' ? entry.name : '';
    const cleanNum = normalizePhone(String(rawNum));
    if (!cleanNum) continue;
    const personalized = message.replace(/\{name\}/gi, rawName || 'there').trim().slice(0, 640);
    const isDnd = room.dndList.includes(cleanNum);
    const rec: SmsLogRecord = {
      id: makeId('sms'),
      number: cleanNum,
      name: rawName || cleanNum,
      direction: 'outgoing',
      simSlot,
      message: personalized,
      source: source === 'ivr-followup' ? 'ivr-followup' : 'sms-panel',
      status: isDnd ? 'dnd-skipped' : 'sent',
      timestamp: new Date().toISOString(),
    };
    if (!isDnd) {
      enqueueDeviceCommand(room, {
        type: 'sms.send',
        action: 'SEND_SMS',
        command: 'SEND_SMS',
        smsId: rec.id,
        number: cleanNum,
        message: personalized,
        simSlot,
      });
    }
    room.smsLog.unshift(rec);
    created.push(rec);
  }
  room.smsLog = room.smsLog.slice(0, 300);
  broadcastRoom(room);
  res.json({ ok: true, count: created.length, records: created });
});

app.post('/api/sms/simulate-incoming', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  const { number = '+919876543210', name = 'Rahul Sharma', message = 'Yes, please share pricing details.', simSlot = 1 } = req.body ?? {};
  const cleanNum = typeof number === 'string' ? normalizePhone(number) || '+919876543210' : '+919876543210';
  const slot: 1 | 2 = isValidSimSlot(simSlot) ? simSlot : 1;
  const rec: SmsLogRecord = {
    id: makeId('sms'),
    number: cleanNum,
    name: typeof name === 'string' && name.trim() ? name.trim().slice(0, 60) : cleanNum,
    direction: 'incoming',
    simSlot: slot,
    message: typeof message === 'string' && message.trim() ? message.trim().slice(0, 640) : 'Interested, call back.',
    source: 'sms-panel',
    status: 'received',
    timestamp: new Date().toISOString(),
  };
  room.smsLog.unshift(rec);
  room.smsLog = room.smsLog.slice(0, 300);
  broadcastRoom(room);
  void dispatchWebhook(room, 'sms.received', { ...rec });
  res.json({ ok: true, record: rec });
});

app.post('/api/logs/record', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  const {
    number,
    name = '',
    direction = 'outgoing',
    simSlot = 1,
    source = 'queue',
    status = 'completed',
    durationSec = 0,
    dtmfKey = null,
    dtmfAction = null,
    aiIntent = null,
    transcriptSummary = null,
  } = req.body ?? {};

  const cleanNum = typeof number === 'string' ? normalizePhone(number) : '';
  if (!cleanNum) {
    res.status(400).json({ error: 'Valid phone number required.' });
    return;
  }

  const record: CallLogRecord = {
    id: makeId('call'),
    number: cleanNum,
    name: typeof name === 'string' && name.trim() ? name.trim().slice(0, 60) : cleanNum,
    direction: direction === 'incoming' ? 'incoming' : 'outgoing',
    simSlot: isValidSimSlot(simSlot) ? simSlot : 1,
    source: source === 'ai-agent' || source === 'api' || source === 'dialer' ? source : 'queue',
    status: ['answered', 'completed', 'missed', 'rejected', 'failed', 'dnd-skipped'].includes(status)
      ? status
      : 'completed',
    durationSec: typeof durationSec === 'number' && durationSec >= 0 ? Math.round(durationSec) : 0,
    dtmfKey: typeof dtmfKey === 'string' ? dtmfKey.slice(0, 2) : null,
    dtmfAction: typeof dtmfAction === 'string' ? dtmfAction.slice(0, 100) : null,
    aiIntent: typeof aiIntent === 'string' ? aiIntent.slice(0, 80) : null,
    transcriptSummary: typeof transcriptSummary === 'string' ? transcriptSummary.slice(0, 300) : null,
    timestamp: new Date().toISOString(),
  };

  room.callsLog.unshift(record);
  room.callsLog = room.callsLog.slice(0, 200);
  broadcastRoom(room);

  if (record.dtmfKey) {
    void dispatchWebhook(room, 'dtmf.pressed', {
      callId: record.id,
      number: record.number,
      dtmfKey: record.dtmfKey,
      dtmfAction: record.dtmfAction,
    });
  } else {
    void dispatchWebhook(room, 'call.ended', { ...record });
  }

  res.json({ ok: true, record });
});

app.post('/api/dnd/add', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  const cleanNum = typeof req.body?.number === 'string' ? normalizePhone(req.body.number) : '';
  if (!cleanNum) {
    res.status(400).json({ error: 'Enter a valid phone number.' });
    return;
  }
  if (!room.dndList.includes(cleanNum)) {
    room.dndList.unshift(cleanNum);
    broadcastRoom(room);
  }
  res.json({ ok: true, number: cleanNum, dndList: room.dndList });
});

app.delete('/api/dnd/:number', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  const target = decodeURIComponent(req.params.number);
  room.dndList = room.dndList.filter((item) => item !== target);
  broadcastRoom(room);
  res.json({ ok: true, dndList: room.dndList });
});

app.post('/api/keys/generate', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  const label =
    typeof req.body?.label === 'string' && req.body.label.trim()
      ? req.body.label.trim().slice(0, 50)
      : 'External CRM Key';
  const rawKey = `db_live_${crypto.randomBytes(20).toString('hex')}`;
  const entry: StoredApiKey = {
    id: makeId('key'),
    label,
    prefix: `${rawKey.slice(0, 14)}••••${rawKey.slice(-4)}`,
    hash: hashSecret(rawKey),
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
  };
  room.apiKeys.unshift(entry);
  broadcastRoom(room);
  res.status(201).json({
    ok: true,
    rawKey,
    key: {
      id: entry.id,
      label: entry.label,
      prefix: entry.prefix,
      createdAt: entry.createdAt,
      lastUsedAt: entry.lastUsedAt,
    },
  });
});

app.delete('/api/keys/:id', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  const before = room.apiKeys.length;
  room.apiKeys = room.apiKeys.filter((k) => k.id !== req.params.id);
  if (room.apiKeys.length === before) {
    res.status(404).json({ error: 'API key not found.' });
    return;
  }
  broadcastRoom(room);
  res.json({ ok: true });
});

app.post('/api/webhook/config', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  const { url = '', enabled = false, events } = req.body ?? {};
  const trimmedUrl = typeof url === 'string' ? url.trim() : '';

  if (trimmedUrl) {
    const check = validateWebhookUrl(trimmedUrl);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    room.webhookConfig.url = check.url;
  } else {
    room.webhookConfig.url = '';
  }

  room.webhookConfig.enabled = Boolean(enabled && room.webhookConfig.url);
  if (events && typeof events === 'object') {
    room.webhookConfig.events = {
      callStarted: Boolean(events.callStarted),
      callEnded: Boolean(events.callEnded),
      dtmfPressed: Boolean(events.dtmfPressed),
      smsReceived: Boolean(events.smsReceived),
    };
  }
  broadcastRoom(room);
  res.json({ ok: true, webhookConfig: room.webhookConfig });
});

app.post('/api/webhook/test', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  if (!room.webhookConfig.url) {
    res.status(400).json({ error: 'Save a webhook URL before sending a test event.' });
    return;
  }
  await dispatchWebhook(room, 'webhook.test', { message: 'DialBridge test event' });
  res.json({ ok: true, latest: room.webhookDeliveries[0] ?? null });
});

app.post('/api/admin/settings', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  const { roomLabel, rateLimitPerMinute } = req.body ?? {};
  if (typeof roomLabel === 'string' && roomLabel.trim()) {
    room.roomLabel = roomLabel.trim().slice(0, 60);
  }
  if (typeof rateLimitPerMinute === 'number' && rateLimitPerMinute >= 10 && rateLimitPerMinute <= 300) {
    room.rateLimitPerMinute = Math.round(rateLimitPerMinute);
  }
  broadcastRoom(room);
  res.json({ ok: true, state: getClientSafeState(room) });
});

app.post('/api/admin/reset', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  const uid = req.userUid!;
  const fresh = createRoomForUser(uid);
  rooms.set(uid, fresh);
  broadcastRoom(fresh);
  res.json({ ok: true, state: getClientSafeState(fresh) });
});

// Server-side Gemini AI Voice Agent status & connection check (never exposes API key)
app.get('/api/ai-agent/status', requireFirebaseAuth, (_req: AuthenticatedRequest, res) => {
  const configured = Boolean(process.env.GEMINI_API_KEY?.trim());
  res.json({
    ok: true,
    configured,
    model: 'gemini-helium',
    secretName: 'GEMINI_API_KEY',
  });
});

app.post('/api/ai-agent/test', requireFirebaseAuth, async (_req: AuthenticatedRequest, res) => {
  const started = Date.now();
  try {
    const ai = getGeminiClient();
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: 'Reply with a short two-word confirmation: Gemini ready.',
      generation_config: { thinking_level: 'low' },
      store: false,
    });
    res.json({
      ok: true,
      configured: true,
      model: 'gemini-helium',
      latencyMs: Date.now() - started,
      reply: (interaction.output_text || 'Gemini ready.').trim().slice(0, 120),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to reach Gemini API.';
    const status = message.includes('GEMINI_API_KEY is not configured') ? 400 : 502;
    res.status(status).json({ ok: false, configured: Boolean(process.env.GEMINI_API_KEY?.trim()), error: message });
  }
});

// Server-side Gemini AI Voice Agent
app.post('/api/ai-agent/reply', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const {
      agentName = 'Aria',
      businessContext = '',
      language = 'Hinglish',
      tone = 'Warm & concise',
      rules = '',
      history = [],
      callerMessage = '',
    } = req.body ?? {};

    if (typeof callerMessage !== 'string' || !callerMessage.trim()) {
      res.status(400).json({ error: 'Caller message is required.' });
      return;
    }

    const ai = getGeminiClient();

    const transcriptText = Array.isArray(history)
      ? history
          .slice(-12)
          .map((turn: { role?: string; text?: string }) =>
            `${turn.role === 'agent' ? agentName : 'Caller'}: ${String(turn.text ?? '').slice(0, 400)}`,
          )
          .join('\n')
      : '';

    const systemInstruction = [
      `You are ${String(agentName).slice(0, 40)}, a real-time SIM phone voice agent calling on behalf of a business.`,
      businessContext ? `Business context: ${String(businessContext).slice(0, 600)}` : '',
      `Language preference: ${String(language).slice(0, 30)}. Match the caller's comfort level naturally.`,
      `Tone: ${String(tone).slice(0, 60)}. Keep every spoken reply short (1 to 2 natural phone-call sentences, no markdown or bullet lists).`,
      rules ? `Handling rules: ${String(rules).slice(0, 500)}` : '',
      'Classify the caller intent accurately and decide whether the call can politely conclude.',
    ]
      .filter(Boolean)
      .join('\n');

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: systemInstruction,
      input: [
        transcriptText ? `Previous call transcript:\n${transcriptText}\n` : '',
        `Latest caller utterance: "${callerMessage.trim().slice(0, 500)}"`,
      ]
        .filter(Boolean)
        .join('\n'),
      generation_config: { thinking_level: 'low' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            reply: {
              type: 'string',
              description: 'Natural short spoken response (1-2 sentences, plain text).',
            },
            intent: {
              type: 'string',
              description:
                'Short intent label such as Interested, Callback Requested, Price Inquiry, Opt-out, Follow-up, or General Question.',
            },
            shouldEndCall: {
              type: 'boolean',
              description: 'True only if the caller said goodbye, opted out, or the call objective is fully wrapped up.',
            },
            summary: {
              type: 'string',
              description: 'One short sentence summarizing the caller status for the call log.',
            },
          },
          required: ['reply', 'intent', 'shouldEndCall', 'summary'],
        },
      },
    });

    const raw = interaction.output_text?.trim() || '{}';
    const parsed = JSON.parse(raw) as {
      reply?: string;
      intent?: string;
      shouldEndCall?: boolean;
      summary?: string;
    };

    res.json({
      ok: true,
      reply: parsed.reply ?? '',
      intent: parsed.intent ?? 'General Question',
      shouldEndCall: Boolean(parsed.shouldEndCall),
      summary: parsed.summary ?? '',
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to generate AI voice response.';
    res.status(502).json({ error: message });
  }
});

// Downloadable Android Companion studio project (.zip) and source preview
app.get('/api/apk/files', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  const proto = (req.header('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
  const host = (req.header('x-forwarded-host') || req.header('host') || 'localhost:3000').split(',')[0].trim();
  const rawAppUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  const serverUrl = rawAppUrl || `${proto}://${host}`;
  const files = buildAndroidCompanionFiles({
    serverUrl,
    roomId: room.roomId,
    pairingCode: room.pairingCode,
  });
  res.json({ ok: true, serverUrl, roomId: room.roomId, files });
});

app.get('/api/apk/project.zip', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  const proto = (req.header('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
  const host = (req.header('x-forwarded-host') || req.header('host') || 'localhost:3000').split(',')[0].trim();
  const rawAppUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  const serverUrl = rawAppUrl || `${proto}://${host}`;
  const files = buildAndroidCompanionFiles({
    serverUrl,
    roomId: room.roomId,
    pairingCode: room.pairingCode,
  });
  const zipBuffer = buildZipBuffer(files);
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', 'attachment; filename="dialbridge-android-companion.zip"');
  res.setHeader('Content-Length', String(zipBuffer.length));
  res.send(zipBuffer);
});

// ---------- WhatsApp OTP Dashboard Routes (Firebase Auth required) ----------

app.get('/api/wa-otp/overview', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  const cfg = getWaProviderStatus();
  res.json({
    ok: true,
    provider: room.waOtpProvider,
    metaConfigured: cfg.metaConfigured,
    templateName: cfg.templateName,
    templateLang: cfg.templateLang,
    defaultTemplate: DEFAULT_WA_OTP_TEMPLATE,
    settings: {
      cooldownSeconds: WA_OTP_COOLDOWN_SEC,
      maxAttempts: WA_OTP_MAX_ATTEMPTS,
    },
    senders: listBaileysSenders(room.ownerUid),
    apps: room.waOtpApps.map(serializeWaOtpApp),
    logs: room.waOtpLogs,
  });
});

app.post('/api/wa-otp/provider', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  const cfg = getWaProviderStatus();
  const requested = String(req.body?.provider || '').trim().toLowerCase();
  if (requested !== 'baileys' && requested !== 'meta' && requested !== 'sandbox') {
    res.status(400).json({ error: 'Provider must be baileys, meta, or sandbox.' });
    return;
  }
  if (requested === 'meta' && !cfg.metaConfigured) {
    res.status(400).json({
      error: 'Add WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_ACCESS_TOKEN in Settings → Secrets before enabling Meta Cloud API.',
    });
    return;
  }
  room.waOtpProvider = requested;
  res.json({ ok: true, provider: room.waOtpProvider });
});

app.get('/api/wa-otp/senders', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  res.json({ ok: true, senders: listBaileysSenders(req.room!.ownerUid) });
});

app.post('/api/wa-otp/senders/pair', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  const { phone, label } = (req.body ?? {}) as { phone?: string; label?: string };
  const phoneDigits = normalizeWaPhone(phone);
  if (!phoneDigits) {
    res.status(400).json({
      error: 'Enter your WhatsApp phone number with country code (e.g. 919876543210).',
    });
    return;
  }
  try {
    const result = await startBaileysPairing({
      ownerUid: room.ownerUid,
      label,
      phoneDigits,
    });
    room.waOtpProvider = 'baileys';
    res.json({
      ok: true,
      pairingCode: result.pairingCode,
      sender: result.sender,
      senders: listBaileysSenders(room.ownerUid),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to generate 8-digit pairing code.';
    res.status(502).json({ ok: false, error: message });
  }
});

app.post(
  '/api/wa-otp/senders/:senderId/reconnect',
  requireFirebaseAuth,
  async (req: AuthenticatedRequest, res) => {
    const room = req.room!;
    try {
      const sender = await reconnectBaileysSender(room.ownerUid, req.params.senderId);
      res.json({ ok: true, sender, senders: listBaileysSenders(room.ownerUid) });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to reconnect sender.';
      res.status(400).json({ ok: false, error: message });
    }
  },
);

app.delete(
  '/api/wa-otp/senders/:senderId',
  requireFirebaseAuth,
  async (req: AuthenticatedRequest, res) => {
    const room = req.room!;
    const removed = await removeBaileysSender(room.ownerUid, req.params.senderId);
    if (!removed) {
      res.status(404).json({ ok: false, error: 'WhatsApp sender not found.' });
      return;
    }
    res.json({ ok: true, senders: listBaileysSenders(room.ownerUid) });
  },
);

app.post('/api/wa-otp/apps', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 60) : '';
  if (!name) {
    res.status(400).json({ error: 'App name is required.' });
    return;
  }
  if (room.waOtpApps.length >= 20) {
    res.status(400).json({ error: 'Maximum of 20 WhatsApp OTP apps per workspace.' });
    return;
  }

  const rawSlug = typeof body.slug === 'string' && body.slug.trim() ? body.slug : name;
  const slug = slugifyWaApp(rawSlug);
  if (!slug || slug.length < 2) {
    res.status(400).json({ error: 'Enter a valid app slug (letters, numbers, hyphens).' });
    return;
  }
  if (room.waOtpApps.some((a) => a.slug === slug)) {
    res.status(409).json({ error: `App slug "${slug}" already exists.` });
    return;
  }

  const rawLen = Number(body.otpLength);
  const otpLength: 4 | 6 | 8 = rawLen === 4 || rawLen === 8 ? rawLen : 6;
  const rawStyle = typeof body.otpStyle === 'string' ? body.otpStyle : 'spaced_grouped';
  const otpStyle: WaOtpStyle =
    rawStyle === 'plain' || rawStyle === 'spaced' || rawStyle === 'spaced_grouped'
      ? rawStyle
      : 'spaced_grouped';
  const ttlRaw = Number(body.ttlSeconds);
  const ttlSeconds = Number.isFinite(ttlRaw) ? Math.max(60, Math.min(1800, Math.round(ttlRaw))) : 300;
  const template =
    typeof body.template === 'string' && body.template.trim()
      ? body.template.trim().slice(0, 1000)
      : DEFAULT_WA_OTP_TEMPLATE;

  const appItem: WaOtpApp = {
    id: makeId('waapp'),
    name,
    slug,
    template,
    otpLength,
    otpStyle,
    boldOtp: body.boldOtp !== false,
    ttlSeconds,
    spintaxEnabled: Boolean(body.spintaxEnabled),
    apiKeys: [],
    createdAt: new Date().toISOString(),
    stats: { sent: 0, verified: 0, failed: 0 },
  };

  const initialKey = createWaOtpKey(appItem, 'Initial key');
  room.waOtpApps.unshift(appItem);

  res.status(201).json({
    ok: true,
    app: serializeWaOtpApp(appItem),
    rawKey: initialKey.rawKey,
  });
});

app.put('/api/wa-otp/apps/:id', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  const appItem = room.waOtpApps.find((a) => a.id === req.params.id);
  if (!appItem) {
    res.status(404).json({ error: 'App not found.' });
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  if (typeof body.name === 'string' && body.name.trim()) {
    appItem.name = body.name.trim().slice(0, 60);
  }
  if (typeof body.template === 'string' && body.template.trim()) {
    appItem.template = body.template.trim().slice(0, 1000);
  }
  if (body.otpLength !== undefined) {
    const len = Number(body.otpLength);
    if (len === 4 || len === 6 || len === 8) appItem.otpLength = len;
  }
  if (
    body.otpStyle === 'plain' ||
    body.otpStyle === 'spaced' ||
    body.otpStyle === 'spaced_grouped'
  ) {
    appItem.otpStyle = body.otpStyle;
  }
  if (typeof body.boldOtp === 'boolean') {
    appItem.boldOtp = body.boldOtp;
  }
  if (typeof body.spintaxEnabled === 'boolean') {
    appItem.spintaxEnabled = body.spintaxEnabled;
  }
  if (body.ttlSeconds !== undefined) {
    const ttl = Number(body.ttlSeconds);
    if (Number.isFinite(ttl)) {
      appItem.ttlSeconds = Math.max(60, Math.min(1800, Math.round(ttl)));
    }
  }

  res.json({ ok: true, app: serializeWaOtpApp(appItem) });
});

app.delete('/api/wa-otp/apps/:id', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  const idx = room.waOtpApps.findIndex((a) => a.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'App not found.' });
    return;
  }
  const [removed] = room.waOtpApps.splice(idx, 1);
  for (const key of Array.from(room.waOtpChallenges.keys())) {
    if (key.startsWith(`${removed.id}:`)) room.waOtpChallenges.delete(key);
  }
  res.json({ ok: true });
});

app.post('/api/wa-otp/apps/:id/keys', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  const appItem = room.waOtpApps.find((a) => a.id === req.params.id);
  if (!appItem) {
    res.status(404).json({ error: 'App not found.' });
    return;
  }
  const label = typeof req.body?.label === 'string' ? req.body.label : 'API key';
  const created = createWaOtpKey(appItem, label);
  res.status(201).json({
    ok: true,
    rawKey: created.rawKey,
    key: created.summary,
    app: serializeWaOtpApp(appItem),
  });
});

app.delete(
  '/api/wa-otp/apps/:id/keys/:keyId',
  requireFirebaseAuth,
  (req: AuthenticatedRequest, res) => {
    const room = req.room!;
    const appItem = room.waOtpApps.find((a) => a.id === req.params.id);
    if (!appItem) {
      res.status(404).json({ error: 'App not found.' });
      return;
    }
    const before = appItem.apiKeys.length;
    appItem.apiKeys = appItem.apiKeys.filter((k) => k.id !== req.params.keyId);
    if (appItem.apiKeys.length === before) {
      res.status(404).json({ error: 'API key not found.' });
      return;
    }
    res.json({ ok: true, app: serializeWaOtpApp(appItem) });
  },
);

app.post('/api/wa-otp/test/send', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  const { appId, phone } = (req.body ?? {}) as { appId?: string; phone?: string };
  const appItem = room.waOtpApps.find((a) => a.id === appId);
  if (!appItem) {
    res.status(404).json({ error: 'Select a valid WhatsApp OTP app.' });
    return;
  }
  const result = await issueAndSendWaOtp(room, appItem, phone, { allowSandboxEcho: true });
  if (!result.ok) {
    if (result.retryAfter) res.setHeader('Retry-After', String(result.retryAfter));
    res.status(result.status).json({ ok: false, error: result.error, retryAfter: result.retryAfter });
    return;
  }
  res.json(result);
});

app.post('/api/wa-otp/test/verify', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  const { appId, phone, otp } = (req.body ?? {}) as {
    appId?: string;
    phone?: string;
    otp?: string;
  };
  const appItem = room.waOtpApps.find((a) => a.id === appId);
  if (!appItem) {
    res.status(404).json({ error: 'Select a valid WhatsApp OTP app.' });
    return;
  }
  const result = verifyWaOtpChallenge(room, appItem, phone, otp);
  if (!result.ok) {
    res.status(result.status).json({ ok: false, error: result.error, attemptsLeft: result.attemptsLeft });
    return;
  }
  res.json({ ok: true, verified: true, phone: result.phone });
});

// ---------- Public App-Scoped WhatsApp OTP REST API (wa_live_* API key required) ----------

app.post('/api/v1/apps/:slug/send-otp', rateLimitWaOtpPublic, async (req, res) => {
  const slug = String(req.params.slug || '').trim().toLowerCase();
  const apiKey = extractWaApiKeyFromReq(req);
  if (!apiKey) {
    res.status(401).json({ error: 'Missing API key. Pass x-api-key or Authorization: Bearer <wa_live_key>.' });
    return;
  }
  const matched = findWaAppBySlugAndKey(slug, apiKey);
  if (!matched) {
    res.status(401).json({ error: 'Invalid API key or app slug.' });
    return;
  }
  const body = (req.body ?? {}) as Record<string, unknown>;
  const rawPhone = body.phone ?? body.number ?? body.to;
  const result = await issueAndSendWaOtp(matched.room, matched.app, rawPhone, {
    allowSandboxEcho: false,
  });
  if (!result.ok) {
    if (result.retryAfter) res.setHeader('Retry-After', String(result.retryAfter));
    res.status(result.status).json({ ok: false, error: result.error, retryAfter: result.retryAfter });
    return;
  }
  res.json({
    ok: true,
    phone: result.phone,
    expiresIn: result.expiresIn,
    provider: result.provider,
    messageId: result.messageId,
  });
});

app.post('/api/v1/apps/:slug/verify-otp', rateLimitWaOtpPublic, (req, res) => {
  const slug = String(req.params.slug || '').trim().toLowerCase();
  const apiKey = extractWaApiKeyFromReq(req);
  if (!apiKey) {
    res.status(401).json({ error: 'Missing API key. Pass x-api-key or Authorization: Bearer <wa_live_key>.' });
    return;
  }
  const matched = findWaAppBySlugAndKey(slug, apiKey);
  if (!matched) {
    res.status(401).json({ error: 'Invalid API key or app slug.' });
    return;
  }
  const body = (req.body ?? {}) as Record<string, unknown>;
  const rawPhone = body.phone ?? body.number ?? body.to;
  const result = verifyWaOtpChallenge(matched.room, matched.app, rawPhone, body.otp ?? body.code);
  if (!result.ok) {
    res.status(result.status).json({ ok: false, error: result.error, attemptsLeft: result.attemptsLeft });
    return;
  }
  res.json({ ok: true, verified: true, phone: result.phone });
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

app.use('/v1/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

app.use('/ws', (_req, res) => {
  res.status(426).json({
    error: 'WebSocket upgrade is not supported on this host. Use HTTP polling at GET /api/device/commands and POST /api/device/heartbeat.',
  });
});

// ---------- Vite Dev / Static Prod Server ----------

async function startServer() {
  if (!IS_PROD) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (req, res) => {
        if (req.path.startsWith('/assets/') || req.path.startsWith('/src/assets/')) {
          res.status(404).end();
          return;
        }
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`DialBridge server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start DialBridge server:', err);
  process.exit(1);
});
