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
  };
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
const STALE_CALL_MS = 15 * 60_000;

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

function pickPhoneNumber(body: Record<string, unknown>): string {
  for (const key of ['number', 'phone', 'to', 'phoneNumber', 'phone_number']) {
    const val = body[key];
    if (typeof val === 'string' && val.trim()) {
      return normalizePhone(val);
    }
  }
  return '';
}

function releaseStaleActiveCall(room: RoomState, force = false): void {
  if (!room.activeCall) return;
  const startedMs = new Date(room.activeCall.startedAt).getTime();
  if (force || Date.now() - startedMs > STALE_CALL_MS) {
    finalizeActiveCall(room, 'completed');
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
  status: 'completed' | 'rejected' | 'missed',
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
  pruneExpiredCommands(room);
  res.json({
    ok: true,
    connected: Boolean(room.pairedDevice),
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
  if (room.pairedDevice) {
    const rawBattery = Number(body.battery);
    if (Number.isFinite(rawBattery)) {
      room.pairedDevice.battery = Math.max(0, Math.min(100, Math.round(rawBattery)));
    }
    const devName = pickString(body, ['deviceName', 'device_name', 'name'], 60);
    if (devName) room.pairedDevice.name = devName;
    broadcastRoom(room);
  }
  pruneExpiredCommands(room);
  const shouldDrain = body.poll === true;
  const commands = shouldDrain ? drainDeviceCommands(room, false) : undefined;
  res.json({
    ok: true,
    status: 'online',
    roomId: room.roomId,
    activeCall: room.activeCall,
    pendingCommandsCount: room.pendingCommands.length,
    ...(shouldDrain ? { commands } : {}),
  });
}

function handleDeviceCommands(req: AuthenticatedRequest, res: Response): void {
  const room = req.room!;
  const peek = req.query.peek === '1' || req.query.peek === 'true';
  const commands = drainDeviceCommands(room, peek);
  res.json({
    ok: true,
    roomId: room.roomId,
    commands,
    activeCall: room.activeCall,
  });
}

function handleDeviceAck(req: AuthenticatedRequest, res: Response): void {
  const room = req.room!;
  res.json({ ok: true, roomId: room.roomId, pendingCommandsCount: room.pendingCommands.length });
}

function handleDeviceEvents(req: AuthenticatedRequest, res: Response): void {
  const room = req.room!;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const eventType = pickString(body, ['event', 'type', 'status'], 40).toLowerCase();
  const numberRaw = pickString(body, ['number', 'from', 'phoneNumber'], 24);
  const cleanNumber = normalizePhone(numberRaw);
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
    if (room.activeCall) {
      const finalStatus = eventType === 'call.rejected' ? 'rejected' : 'completed';
      finalizeActiveCall(room, finalStatus);
    }
  } else if (eventType === 'call.answered' && room.activeCall) {
    room.activeCall.state = 'active';
    room.activeCall.answeredAt = room.activeCall.answeredAt ?? new Date().toISOString();
    broadcastRoom(room);
  } else if ((eventType === 'call.started' || eventType === 'call.ringing') && cleanNumber && !room.activeCall) {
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
app.post('/api/device/heartbeat', requireApiKey, rateLimitV1, handleDeviceHeartbeat);
app.post('/v1/api/device/heartbeat', requireApiKey, rateLimitV1, handleDeviceHeartbeat);
app.get('/api/device/commands', requireApiKey, rateLimitV1, handleDeviceCommands);
app.get('/v1/api/device/commands', requireApiKey, rateLimitV1, handleDeviceCommands);
app.post('/api/device/events', requireApiKey, rateLimitV1, handleDeviceEvents);
app.post('/v1/api/device/events', requireApiKey, rateLimitV1, handleDeviceEvents);
app.get('/api/device/poll', requireApiKey, rateLimitV1, handleDeviceCommands);
app.get('/v1/api/device/poll', requireApiKey, rateLimitV1, handleDeviceCommands);
app.post('/api/device/ack', requireApiKey, rateLimitV1, handleDeviceAck);
app.post('/v1/api/device/ack', requireApiKey, rateLimitV1, handleDeviceAck);
app.get('/api/device/status', requireApiKey, rateLimitV1, handleDeviceStatus);
app.get('/v1/api/device/status', requireApiKey, rateLimitV1, handleDeviceStatus);
app.post('/api/device/reconnect', requireApiKey, rateLimitV1, handleDeviceStatus);
app.post('/v1/api/device/reconnect', requireApiKey, rateLimitV1, handleDeviceStatus);

// ---------- External REST API (/api/v1/*, room API-key authenticated) ----------

app.post('/api/v1/calls', requireApiKey, rateLimitV1, (req: AuthenticatedRequest, res) => {
  const room = req.room!;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const cleanNumber = pickPhoneNumber(body);
  const simSlot = parseSimSlot(body.simSlot ?? body.sim_slot ?? body.sim, 1);
  const rawName = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 60) : 'API Call';
  const force = body.force === true;

  if (!cleanNumber) {
    res.status(400).json({ error: 'Provide a valid phone number in `number` (7–15 digits).' });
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
  const { number, simSlot = 1, name = '' } = req.body ?? {};
  const cleanNumber = typeof number === 'string' ? normalizePhone(number) : '';
  if (!cleanNumber) {
    res.status(400).json({ error: 'Enter a valid phone number (7–15 digits).' });
    return;
  }
  if (!isValidSimSlot(simSlot)) {
    res.status(400).json({ error: 'simSlot must be 1 or 2.' });
    return;
  }
  if (!room.pairedDevice) {
    res.status(409).json({ error: 'No Android phone paired yet. Click "Pair Android APK" first.' });
    return;
  }
  releaseStaleActiveCall(room, false);
  if (room.activeCall) {
    res.status(409).json({ error: 'Another call is already active on the paired line.' });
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
  res.json({ ok: true, queuedToDevice: true, commandId: cmd.id, call: room.activeCall });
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
