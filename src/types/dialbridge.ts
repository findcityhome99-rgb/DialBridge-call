export type NavSection =
  | 'dialer'
  | 'queue'
  | 'ai-agent'
  | 'sms'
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
