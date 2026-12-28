import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pino from 'pino';
import {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  makeWASocket,
  useMultiFileAuthState,
  type WASocket,
} from '@whiskeysockets/baileys';

export type WaSenderStatus =
  | 'pairing'
  | 'connecting'
  | 'connected'
  | 'disconnected'
  | 'logged_out'
  | 'error';

export interface WaSenderSummary {
  id: string;
  label: string;
  phone: string;
  status: WaSenderStatus;
  pairingCode: string | null;
  lastError: string | null;
  sentCount: number;
  lastUsedAt: string | null;
  createdAt: string;
}

interface WaSenderRecord extends WaSenderSummary {
  ownerKey: string;
  authDir: string;
  sock: WASocket | null;
  manualClose: boolean;
}

const AUTH_BASE_DIR = process.env.WA_AUTH_DIR
  ? path.resolve(process.env.WA_AUTH_DIR)
  : path.join(os.tmpdir(), 'dialbridge-wa-auth');

const MAX_SENDERS_PER_OWNER = 3;
const silentLogger = pino({ level: 'silent' });

const sendersByOwner = new Map<string, Map<string, WaSenderRecord>>();
const sendQueuesByOwner = new Map<string, Promise<unknown>>();

function safeHash(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16);
}

function getOwnerMap(ownerUid: string): Map<string, WaSenderRecord> {
  const ownerKey = safeHash(`wa-owner:${ownerUid}`);
  let map = sendersByOwner.get(ownerKey);
  if (!map) {
    map = new Map();
    sendersByOwner.set(ownerKey, map);
  }
  return map;
}

function toSummary(rec: WaSenderRecord): WaSenderSummary {
  return {
    id: rec.id,
    label: rec.label,
    phone: rec.phone,
    status: rec.status,
    pairingCode: rec.pairingCode,
    lastError: rec.lastError,
    sentCount: rec.sentCount,
    lastUsedAt: rec.lastUsedAt,
    createdAt: rec.createdAt,
  };
}

function formatPairingCode(code: string): string {
  const clean = code.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (clean.length === 8) {
    return `${clean.slice(0, 4)}-${clean.slice(4)}`;
  }
  return clean;
}

function ensureAuthDir(ownerKey: string, senderId: string): string {
  const dir = path.join(AUTH_BASE_DIR, ownerKey, senderId);
  const resolved = path.resolve(dir);
  const resolvedBase = path.resolve(AUTH_BASE_DIR);
  if (!resolved.startsWith(`${resolvedBase}${path.sep}`)) {
    throw new Error('Invalid session storage path.');
  }
  fs.mkdirSync(resolved, { recursive: true });
  return resolved;
}

function removeAuthDir(authDir: string): void {
  const resolved = path.resolve(authDir);
  const resolvedBase = path.resolve(AUTH_BASE_DIR);
  if (!resolved.startsWith(`${resolvedBase}${path.sep}`)) return;
  try {
    fs.rmSync(resolved, { recursive: true, force: true });
  } catch {
    // Ignore cleanup errors on ephemeral filesystem
  }
}

function stopSocket(rec: WaSenderRecord, manual = true): void {
  rec.manualClose = manual;
  if (rec.sock) {
    try {
      rec.sock.ev.removeAllListeners('connection.update');
      rec.sock.ev.removeAllListeners('creds.update');
      rec.sock.end(undefined);
    } catch {
      // Ignore socket teardown errors
    }
    rec.sock = null;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getDisconnectStatusCode(lastDisconnect: unknown): number | undefined {
  const err = (lastDisconnect as { error?: { output?: { statusCode?: number } } } | undefined)
    ?.error;
  return err?.output?.statusCode;
}

async function openBaileysSocket(rec: WaSenderRecord): Promise<WASocket> {
  stopSocket(rec, true);
  rec.manualClose = false;
  rec.lastError = null;

  const { state, saveCreds } = await useMultiFileAuthState(rec.authDir);
  let version: [number, number, number] | undefined;
  try {
    const latest = await fetchLatestBaileysVersion();
    version = latest.version;
  } catch {
    // Fall back to library default if version lookup fails
  }

  const sock = makeWASocket({
    ...(version ? { version } : {}),
    logger: silentLogger,
    printQRInTerminal: false,
    browser: Browsers.ubuntu('Chrome'),
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, silentLogger),
    },
    markOnlineOnConnect: false,
    generateHighQualityLinkPreview: false,
    syncFullHistory: false,
  });

  rec.sock = sock;

  sock.ev.on('creds.update', () => {
    void saveCreds().catch(() => {});
  });

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect } = update;

    if (connection === 'open') {
      rec.status = 'connected';
      rec.pairingCode = null;
      rec.lastError = null;
      const connectedJid = sock.user?.id || '';
      const connectedDigits = connectedJid.split('@')[0]?.split(':')[0]?.replace(/\D/g, '') || '';
      if (connectedDigits) rec.phone = connectedDigits;
      return;
    }

    if (connection === 'connecting') {
      if (rec.status !== 'pairing') {
        rec.status = 'connecting';
      }
      return;
    }

    if (connection === 'close') {
      rec.sock = null;
      if (rec.manualClose) {
        rec.status = 'disconnected';
        return;
      }

      const code = getDisconnectStatusCode(lastDisconnect);
      const isLoggedOut = code === DisconnectReason.loggedOut || code === 401;

      if (isLoggedOut) {
        rec.status = 'logged_out';
        rec.pairingCode = null;
        rec.lastError = 'WhatsApp session logged out from phone. Pair again with a new 8-digit code.';
        removeAuthDir(rec.authDir);
        return;
      }

      // 515 restartRequired happens right after pairing code is entered on phone
      if (code === DisconnectReason.restartRequired || code === 515) {
        rec.status = 'connecting';
        setTimeout(() => {
          if (!rec.manualClose) {
            void openBaileysSocket(rec).catch((err) => {
              rec.status = 'error';
              rec.lastError = err instanceof Error ? err.message : 'Reconnect failed.';
            });
          }
        }, 1200).unref();
        return;
      }

      const message =
        (lastDisconnect as { error?: { message?: string } } | undefined)?.error?.message ||
        `Connection closed (${code ?? 'unknown'})`;
      rec.status = 'disconnected';
      rec.lastError = message.slice(0, 160);
    }
  });

  return sock;
}

export function listBaileysSenders(ownerUid: string): WaSenderSummary[] {
  const map = getOwnerMap(ownerUid);
  return Array.from(map.values())
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(toSummary);
}

export async function startBaileysPairing(params: {
  ownerUid: string;
  label?: string;
  phoneDigits: string;
}): Promise<{ sender: WaSenderSummary; pairingCode: string }> {
  const ownerKey = safeHash(`wa-owner:${params.ownerUid}`);
  const map = getOwnerMap(params.ownerUid);

  // Clean up disconnected duplicate sender for the same phone number
  let existing: WaSenderRecord | undefined;
  for (const item of map.values()) {
    if (item.phone === params.phoneDigits) {
      existing = item;
      break;
    }
  }

  if (!existing && map.size >= MAX_SENDERS_PER_OWNER) {
    throw new Error(`Maximum of ${MAX_SENDERS_PER_OWNER} linked WhatsApp senders per workspace.`);
  }

  let rec: WaSenderRecord;
  if (existing) {
    stopSocket(existing, true);
    removeAuthDir(existing.authDir);
    existing.authDir = ensureAuthDir(ownerKey, existing.id);
    existing.label = (params.label || existing.label || 'Primary WhatsApp').trim().slice(0, 40);
    existing.status = 'pairing';
    existing.pairingCode = null;
    existing.lastError = null;
    rec = existing;
  } else {
    const id = `was_${crypto.randomBytes(5).toString('hex')}`;
    rec = {
      id,
      ownerKey,
      label: (params.label || `WhatsApp ${map.size + 1}`).trim().slice(0, 40),
      phone: params.phoneDigits,
      status: 'pairing',
      pairingCode: null,
      lastError: null,
      sentCount: 0,
      lastUsedAt: null,
      createdAt: new Date().toISOString(),
      authDir: ensureAuthDir(ownerKey, id),
      sock: null,
      manualClose: false,
    };
    map.set(id, rec);
  }

  try {
    const sock = await openBaileysSocket(rec);
    // Allow socket handshake to initialize before requesting pairing code
    await sleep(2200);

    if (!sock.authState.creds.registered) {
      const rawCode = await sock.requestPairingCode(params.phoneDigits);
      const formatted = formatPairingCode(rawCode);
      rec.pairingCode = formatted;
      rec.status = 'pairing';
      return { sender: toSummary(rec), pairingCode: formatted };
    }

    rec.status = 'connected';
    rec.pairingCode = null;
    throw new Error('This WhatsApp session is already registered and connected.');
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to request 8-digit pairing code.';
    if (!rec.pairingCode && rec.status !== 'connected') {
      rec.status = 'error';
      rec.lastError = message.slice(0, 160);
      stopSocket(rec, true);
    }
    throw new Error(message);
  }
}

export async function reconnectBaileysSender(
  ownerUid: string,
  senderId: string,
): Promise<WaSenderSummary> {
  const map = getOwnerMap(ownerUid);
  const rec = map.get(senderId);
  if (!rec) {
    throw new Error('WhatsApp sender not found.');
  }
  rec.status = 'connecting';
  rec.lastError = null;
  await openBaileysSocket(rec);
  return toSummary(rec);
}

export async function removeBaileysSender(ownerUid: string, senderId: string): Promise<boolean> {
  const map = getOwnerMap(ownerUid);
  const rec = map.get(senderId);
  if (!rec) return false;

  if (rec.sock) {
    try {
      await rec.sock.logout();
    } catch {
      // Proceed with local teardown even if remote logout fails
    }
  }
  stopSocket(rec, true);
  removeAuthDir(rec.authDir);
  map.delete(senderId);
  return true;
}

export function hasConnectedBaileysSender(ownerUid: string): boolean {
  const map = getOwnerMap(ownerUid);
  for (const rec of map.values()) {
    if (rec.status === 'connected' && rec.sock) return true;
  }
  return false;
}

export async function sendViaBaileysPool(params: {
  ownerUid: string;
  to: string;
  text: string;
}): Promise<{ id: string | null; senderLabel: string }> {
  const prev = sendQueuesByOwner.get(params.ownerUid) ?? Promise.resolve();

  const task = prev.then(async () => {
    const map = getOwnerMap(params.ownerUid);
    const candidates = Array.from(map.values())
      .filter((rec) => rec.status === 'connected' && rec.sock)
      .sort((a, b) => {
        const aTime = a.lastUsedAt ? new Date(a.lastUsedAt).getTime() : 0;
        const bTime = b.lastUsedAt ? new Date(b.lastUsedAt).getTime() : 0;
        return aTime - bTime;
      });

    if (candidates.length === 0) {
      throw new Error(
        'No connected Baileys WhatsApp sender. Link your WhatsApp using the 8-digit pairing code first.',
      );
    }

    const jid = `${params.to}@s.whatsapp.net`;
    let lastError: Error | null = null;

    for (const rec of candidates) {
      const sock = rec.sock;
      if (!sock) continue;
      try {
        if (typeof sock.onWhatsApp === 'function') {
          const check = await sock.onWhatsApp(jid);
          const match = Array.isArray(check) ? check[0] : null;
          if (check && !match?.exists) {
            const err = new Error('This phone number is not registered on WhatsApp.');
            (err as Error & { isRecipientError?: boolean }).isRecipientError = true;
            throw err;
          }
        }

        if (typeof sock.sendPresenceUpdate === 'function') {
          await sock.sendPresenceUpdate('composing', jid).catch(() => {});
          await sleep(900 + crypto.randomInt(0, 700));
          await sock.sendPresenceUpdate('paused', jid).catch(() => {});
        }

        const sent = await sock.sendMessage(jid, { text: params.text });
        rec.sentCount += 1;
        rec.lastUsedAt = new Date().toISOString();
        rec.lastError = null;
        return {
          id: sent?.key?.id ?? null,
          senderLabel: `Baileys (${rec.label})`,
        };
      } catch (err) {
        if ((err as { isRecipientError?: boolean } | undefined)?.isRecipientError) {
          throw err;
        }
        lastError = err instanceof Error ? err : new Error('Baileys send error.');
        rec.lastError = lastError.message.slice(0, 140);
      }
    }

    throw lastError || new Error('All connected Baileys senders failed to deliver.');
  });

  sendQueuesByOwner.set(
    params.ownerUid,
    task.catch(() => {}),
  );
  return task;
}
