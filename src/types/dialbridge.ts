export type NavSection =
  | 'dialer'
  | 'queue'
  | 'ai-agent'
  | 'sms'
  | 'wa-otp'
  | 'call-log'
  | 'api'
  | 'apk'
  | 'architecture'
  | 'admin';

export interface SimInfo {
  slot: 1 | 2;
  carrier: string;
  number: string;
  signalStrength: number;
  active: boolean;
}

export interface PairedDevice {
  name: string;
  model: string;
  androidVersion: string;
  battery: number;
  connectedAt: string;
  sim1: SimInfo;
  sim2: SimInfo;
}

export interface ActiveCall {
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

export interface CallLogRecord {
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

export interface SmsLogRecord {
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

export interface ApiKeySummary {
  id: string;
  label: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface WebhookConfig {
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

export interface WebhookDelivery {
  id: string;
  event: string;
  url: string;
  statusCode: number | null;
  ok: boolean;
  message: string;
  timestamp: string;
}

export interface RoomState {
  roomId: string;
  roomLabel: string;
  pairingCode: string;
  pairedDevice: PairedDevice | null;
  activeCall: ActiveCall | null;
  callsLog: CallLogRecord[];
  smsLog: SmsLogRecord[];
  dndList: string[];
  apiKeys: ApiKeySummary[];
  webhookConfig: WebhookConfig;
  webhookDeliveries: WebhookDelivery[];
  rateLimitPerMinute: number;
}

export type WaOtpStyle = 'plain' | 'spaced' | 'spaced_grouped';

export interface WaOtpKeySummary {
  id: string;
  label: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface WaOtpApp {
  id: string;
  name: string;
  slug: string;
  template: string;
  otpLength: 4 | 6 | 8;
  otpStyle: WaOtpStyle;
  boldOtp: boolean;
  ttlSeconds: number;
  spintaxEnabled: boolean;
  apiKeys: WaOtpKeySummary[];
  createdAt: string;
  stats: {
    sent: number;
    verified: number;
    failed: number;
  };
}

export type WaProvider = 'baileys' | 'meta' | 'sandbox';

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

export interface WaOtpLogRecord {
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

export interface WaOtpOverview {
  ok: boolean;
  provider: WaProvider;
  metaConfigured: boolean;
  templateName: string;
  templateLang: string;
  defaultTemplate: string;
  settings: {
    cooldownSeconds: number;
    maxAttempts: number;
  };
  senders: WaSenderSummary[];
  apps: WaOtpApp[];
  logs: WaOtpLogRecord[];
}


