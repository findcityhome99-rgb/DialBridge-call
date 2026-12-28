/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { onAuthStateChanged, type User } from 'firebase/auth';
import { Menu } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { LoginScreen } from './components/LoginScreen';
import { PairPhoneModal } from './components/PairPhoneModal';
import { Sidebar } from './components/Sidebar';
import { AdminView } from './components/views/AdminView';
import { AiVoiceAgentView } from './components/views/AiVoiceAgentView';
import { AndroidApkView } from './components/views/AndroidApkView';
import { ApiWebhooksView } from './components/views/ApiWebhooksView';
import { ArchitectureView } from './components/views/ArchitectureView';
import { CallLogView } from './components/views/CallLogView';
import { CallQueueView } from './components/views/CallQueueView';
import { DialerView } from './components/views/DialerView';
import { SmsView } from './components/views/SmsView';
import { WhatsAppOtpView } from './components/views/WhatsAppOtpView';
import {
  addDndToFirestore,
  auth,
  ensureUserWorkspaceDocs,
  loadDndNumbersFromFirestore,
  persistCallLogToFirestore,
  removeDndFromFirestore,
  saveWorkspaceSettingsToFirestore,
  signInWithGoogle,
  signOutUser,
} from './lib/firebase';
import type { NavSection, RoomState, WebhookConfig } from './types/dialbridge';

const PAGE_META: Record<NavSection, { title: string; subtitle: string }> = {
  dialer: {
    title: 'Dialer & Call Control',
    subtitle: 'Place and answer regular SIM calls on your private paired phone.',
  },
  queue: {
    title: 'Bulk Call Queue & Keypad IVR',
    subtitle: 'Broadcast audio, detect caller button press (1 / 2 / 3), and log results.',
  },
  'ai-agent': {
    title: 'AI Voice Agent',
    subtitle: 'Configure your automated caller script and run live voice tests.',
  },
  sms: {
    title: 'SMS Gateway',
    subtitle: 'Send single or bulk SMS (up to 100 numbers per batch) through SIM 1 or SIM 2.',
  },
  'wa-otp': {
    title: 'WhatsApp OTP',
    subtitle: 'Multi-app OTP API, live message templates, test console, and verification logs.',
  },
  'call-log': {
    title: 'Call Log',
    subtitle: 'Review outgoing, incoming, bulk IVR, AI agent, and API call history.',
  },
  api: {
    title: 'Third-Party API & Webhooks',
    subtitle: 'Trigger voice calls and send/receive SMS from external software.',
  },
  apk: {
    title: 'Android APK Setup',
    subtitle: 'Pair your dual-SIM Android companion phone to this private room.',
  },
  architecture: {
    title: 'System Architecture',
    subtitle: 'How your desk console, REST API, AI agent, and Android handset connect.',
  },
  admin: {
    title: 'Workspace Admin',
    subtitle: 'Manage room label, rate limits, DND suppression list, and resets.',
  },
};

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [active, setActive] = useState<NavSection>('dialer');
  const [roomState, setRoomState] = useState<RoomState | null>(null);
  const [loadError, setLoadError] = useState('');
  const [pairModalOpen, setPairModalOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [queuePendingCount, setQueuePendingCount] = useState(0);

  const userRef = useRef<User | null>(null);
  userRef.current = user;

  // Listen to Firebase Auth readiness
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setRoomState(null);
        setLoadError('');
      }
    });
    return unsubscribe;
  }, []);

  const authFetch = useCallback(async (input: string, init: RequestInit = {}) => {
    const currentUser = userRef.current;
    if (!currentUser) {
      throw new Error('Not signed in.');
    }
    const idToken = await currentUser.getIdToken();
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${idToken}`);
    return fetch(input, { ...init, headers });
  }, []);

  // Bootstrap Firestore profile + DND list + server room + authenticated SSE stream
  useEffect(() => {
    if (!authReady || !user) return;
    let cancelled = false;
    const streamController = new AbortController();

    async function bootWorkspace(activeUser: User) {
      try {
        const [profile, dndNumbers] = await Promise.all([
          ensureUserWorkspaceDocs(activeUser),
          loadDndNumbersFromFirestore(activeUser.uid),
        ]);

        const syncRes = await authFetch('/api/room/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            roomLabel: profile.roomLabel,
            rateLimitPerMinute: profile.rateLimitPerMinute,
            dndList: dndNumbers,
          }),
        });
        if (!syncRes.ok) {
          throw new Error('Unable to sync private room state.');
        }
        const syncJson = await syncRes.json();
        if (!cancelled && syncJson.state) {
          setRoomState(syncJson.state as RoomState);
          setLoadError('');
        }

        // Keep authenticated SSE stream connected with auto-reconnect (token stays out of URL)
        while (!cancelled) {
          try {
            const idToken = await activeUser.getIdToken();
            const streamRes = await fetch('/api/events', {
              headers: { Authorization: `Bearer ${idToken}` },
              signal: streamController.signal,
            });
            if (!streamRes.ok || !streamRes.body) {
              await new Promise((r) => window.setTimeout(r, 3000));
              continue;
            }

            const reader = streamRes.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';

            while (!cancelled) {
              const { done, value } = await reader.read();
              if (done) break;
              buffer += decoder.decode(value, { stream: true });
              const frames = buffer.split('\n\n');
              buffer = frames.pop() ?? '';
              for (const frame of frames) {
                const line = frame
                  .split('\n')
                  .find((l) => l.startsWith('data: '));
                if (!line) continue;
                try {
                  const nextState = JSON.parse(line.slice(6)) as RoomState;
                  if (!cancelled) {
                    setRoomState(nextState);
                    setLoadError('');
                  }
                } catch {
                  // Ignore malformed heartbeat frames
                }
              }
            }
          } catch (streamErr) {
            if (cancelled || (streamErr instanceof DOMException && streamErr.name === 'AbortError')) {
              return;
            }
          }
          if (!cancelled) {
            await new Promise((r) => window.setTimeout(r, 3000));
          }
        }
      } catch (err) {
        if (!cancelled && !(err instanceof DOMException && err.name === 'AbortError')) {
          setLoadError(err instanceof Error ? err.message : 'Unable to connect to workspace.');
        }
      }
    }

    void bootWorkspace(user);

    return () => {
      cancelled = true;
      streamController.abort();
    };
  }, [authReady, user, authFetch]);

  const handleSignIn = async () => {
    await signInWithGoogle();
  };

  const handleSignOut = async () => {
    await signOutUser();
    setActive('dialer');
    setPairModalOpen(false);
    setMobileMenuOpen(false);
  };

  const handlePairDevice = async (payload: {
    name: string;
    model: string;
    androidVersion: string;
    sim1Carrier: string;
    sim1Number: string;
    sim2Carrier: string;
    sim2Number: string;
  }) => {
    const res = await authFetch('/api/room/pair', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (res.ok && data.state) setRoomState(data.state);
  };

  const handleUnpairDevice = async () => {
    const res = await authFetch('/api/room/unpair', { method: 'POST' });
    const data = await res.json();
    if (res.ok && data.state) setRoomState(data.state);
  };

  const handleRotateCode = async () => {
    const res = await authFetch('/api/room/rotate-code', { method: 'POST' });
    const data = await res.json();
    if (res.ok && data.pairingCode) {
      setRoomState((prev) => (prev ? { ...prev, pairingCode: data.pairingCode } : prev));
    }
  };

  const handlePlaceCall = async (number: string, simSlot: 1 | 2): Promise<string | null> => {
    const res = await authFetch('/api/dialer/call', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ number, simSlot }),
    });
    const data = await res.json();
    if (!res.ok) return data?.error || 'Could not place call.';
    return null;
  };

  const handleAnswerCall = async () => {
    await authFetch('/api/dialer/answer', { method: 'POST' });
  };

  const handleEndCall = async (status: 'completed' | 'rejected' = 'completed') => {
    const res = await authFetch('/api/dialer/end', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    const data = await res.json();
    if (res.ok && data.record && userRef.current) {
      await persistCallLogToFirestore(userRef.current.uid, data.record.id, {
        number: data.record.number,
        name: data.record.name,
        direction: data.record.direction,
        simSlot: data.record.simSlot,
        source: data.record.source,
        status: data.record.status,
        durationSec: data.record.durationSec,
      });
    }
  };

  const handleToggleControl = async (patch: { muted?: boolean; speaker?: boolean }) => {
    await authFetch('/api/dialer/toggle-control', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
  };

  const handleSimulateIncoming = async (simSlot: 1 | 2): Promise<string | null> => {
    const res = await authFetch('/api/dialer/simulate-incoming', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ simSlot }),
    });
    const data = await res.json();
    if (!res.ok) return data?.error || 'Could not simulate incoming call.';
    return null;
  };

  const handleRecordCall = useCallback(
    async (payload: Record<string, unknown>) => {
      const res = await authFetch('/api/logs/record', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.ok && data.record && userRef.current) {
        await persistCallLogToFirestore(userRef.current.uid, data.record.id, {
          number: data.record.number,
          name: data.record.name,
          direction: data.record.direction,
          simSlot: data.record.simSlot,
          source: data.record.source,
          status: data.record.status,
          durationSec: data.record.durationSec,
          dtmfKey: data.record.dtmfKey,
          dtmfAction: data.record.dtmfAction,
          aiIntent: data.record.aiIntent,
          transcriptSummary: data.record.transcriptSummary,
        });
      }
    },
    [authFetch],
  );

  const handleSendSms = async (payload: {
    numbers: Array<{ number: string; name: string }>;
    message: string;
    simSlot: 1 | 2;
    source?: 'sms-panel' | 'ivr-followup';
  }): Promise<string | null> => {
    const res = await authFetch('/api/sms/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) return data?.error || 'Failed to send SMS.';
    return null;
  };

  const handleSimulateIncomingSms = async () => {
    await authFetch('/api/sms/simulate-incoming', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        number: '+919820445511',
        name: 'Arjun Mehta',
        message: 'Received your message. Please call back after 4 PM today.',
        simSlot: 1,
      }),
    });
  };

  const handleAddDnd = useCallback(
    async (number: string): Promise<string | null> => {
      const res = await authFetch('/api/dnd/add', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ number }),
      });
      const data = await res.json();
      if (!res.ok) return data?.error || 'Could not add number to DND list.';
      if (data.number && userRef.current) {
        await addDndToFirestore(userRef.current.uid, data.number);
      }
      return null;
    },
    [authFetch],
  );

  const handleRemoveDnd = async (number: string) => {
    await authFetch(`/api/dnd/${encodeURIComponent(number)}`, { method: 'DELETE' });
    if (userRef.current) {
      await removeDndFromFirestore(userRef.current.uid, number);
    }
  };

  const handleGenerateKey = async (label: string) => {
    const res = await authFetch('/api/keys/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label }),
    });
    const data = await res.json();
    if (!res.ok) return { error: data?.error || 'Could not generate API key.' };
    return { rawKey: data.rawKey as string };
  };

  const handleRevokeKey = async (id: string) => {
    await authFetch(`/api/keys/${encodeURIComponent(id)}`, { method: 'DELETE' });
  };

  const handleSaveWebhook = async (config: {
    url: string;
    enabled: boolean;
    events: WebhookConfig['events'];
  }): Promise<string | null> => {
    const res = await authFetch('/api/webhook/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
    });
    const data = await res.json();
    if (!res.ok) return data?.error || 'Could not save webhook settings.';
    return null;
  };

  const handleTestWebhook = async (): Promise<string | null> => {
    const res = await authFetch('/api/webhook/test', { method: 'POST' });
    const data = await res.json();
    if (!res.ok) return data?.error || 'Webhook test failed.';
    return null;
  };

  const handleSaveAdminSettings = async (payload: {
    roomLabel: string;
    rateLimitPerMinute: number;
  }) => {
    await authFetch('/api/admin/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (userRef.current) {
      await saveWorkspaceSettingsToFirestore(
        userRef.current.uid,
        payload.roomLabel,
        payload.rateLimitPerMinute,
      );
    }
  };

  const handleResetRoom = async () => {
    await authFetch('/api/admin/reset', { method: 'POST' });
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#f4f6f9] flex items-center justify-center">
        <div className="text-sm text-[#64748b]">Loading DialBridge...</div>
      </div>
    );
  }

  if (!user) {
    return <LoginScreen onSignIn={handleSignIn} />;
  }

  const meta = PAGE_META[active];

  return (
    <div className="min-h-screen bg-[#f4f6f9] text-[#0f172a] flex">
      <Sidebar
        active={active}
        onSelect={setActive}
        pairedDevice={roomState?.pairedDevice ?? null}
        roomLabel={roomState?.roomLabel ?? 'Private Phone Room'}
        userName={user.displayName || 'Workspace User'}
        userEmail={user.email || ''}
        queuePendingCount={queuePendingCount}
        hasRingingCall={roomState?.activeCall?.state === 'ringing'}
        onOpenPairModal={() => setPairModalOpen(true)}
        onSignOut={() => void handleSignOut()}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="bg-white border-b border-[#e2e8f0] px-5 lg:px-8 h-16 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-md text-[#334155] hover:bg-[#f1f5f9]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base font-semibold text-[#0f172a] truncate">{meta.title}</h1>
              <p className="text-xs text-[#64748b] truncate hidden sm:block">{meta.subtitle}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setPairModalOpen(true)}
            className="px-3.5 py-2 rounded-lg border border-[#cbd5e1] bg-white hover:bg-[#f8fafc] text-xs font-semibold text-[#0f172a] whitespace-nowrap shrink-0"
          >
            {roomState?.pairedDevice ? `${roomState.pairedDevice.name}` : 'Pair Phone'}
          </button>
        </header>

        <main className="flex-1 p-5 lg:p-8 max-w-[1280px] w-full">
          {loadError && !roomState ? (
            <div className="bg-white border border-[#fecaca] rounded-xl p-6 space-y-3">
              <p className="text-sm font-semibold text-[#b91c1c]">{loadError}</p>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 rounded-lg bg-[#182235] text-white text-xs font-semibold"
              >
                Retry
              </button>
            </div>
          ) : !roomState ? (
            <div className="space-y-4">
              <div className="h-32 bg-white border border-[#e2e8f0] rounded-xl animate-pulse" />
              <div className="h-64 bg-white border border-[#e2e8f0] rounded-xl animate-pulse" />
            </div>
          ) : (
            <>
              {active === 'dialer' && (
                <DialerView
                  pairedDevice={roomState.pairedDevice}
                  activeCall={roomState.activeCall}
                  recentCalls={roomState.callsLog}
                  onOpenPairModal={() => setPairModalOpen(true)}
                  onPlaceCall={handlePlaceCall}
                  onAnswerCall={handleAnswerCall}
                  onEndCall={handleEndCall}
                  onToggleControl={handleToggleControl}
                  onSimulateIncoming={handleSimulateIncoming}
                />
              )}
              {active === 'queue' && (
                <CallQueueView
                  pairedDevice={roomState.pairedDevice}
                  dndList={roomState.dndList}
                  callsLog={roomState.callsLog}
                  onRecordCall={handleRecordCall}
                  onSendFollowupSms={async (number, name, message, simSlot) => {
                    await handleSendSms({
                      numbers: [{ number, name }],
                      message,
                      simSlot,
                      source: 'ivr-followup',
                    });
                  }}
                  onAddDnd={async (number) => {
                    await handleAddDnd(number);
                  }}
                  onPendingCountChange={setQueuePendingCount}
                  onOpenPairModal={() => setPairModalOpen(true)}
                />
              )}
              {active === 'ai-agent' && (
                <AiVoiceAgentView
                  authFetch={authFetch}
                  onSaveAiCallLog={async (payload) => {
                    await handleRecordCall(payload);
                  }}
                />
              )}
              {active === 'sms' && (
                <SmsView
                  pairedDevice={roomState.pairedDevice}
                  smsLog={roomState.smsLog}
                  onSendSms={handleSendSms}
                  onSimulateIncoming={handleSimulateIncomingSms}
                  onOpenPairModal={() => setPairModalOpen(true)}
                />
              )}
              {active === 'wa-otp' && <WhatsAppOtpView authFetch={authFetch} />}
              {active === 'call-log' && <CallLogView callsLog={roomState.callsLog} />}
              {active === 'api' && (
                <ApiWebhooksView
                  apiKeys={roomState.apiKeys}
                  rateLimitPerMinute={roomState.rateLimitPerMinute}
                  webhookConfig={roomState.webhookConfig}
                  webhookDeliveries={roomState.webhookDeliveries}
                  onGenerateKey={handleGenerateKey}
                  onRevokeKey={handleRevokeKey}
                  onSaveWebhook={handleSaveWebhook}
                  onTestWebhook={handleTestWebhook}
                />
              )}
              {active === 'apk' && (
                <AndroidApkView
                  roomId={roomState.roomId}
                  pairingCode={roomState.pairingCode}
                  pairedDevice={roomState.pairedDevice}
                  authFetch={authFetch}
                  onOpenPairModal={() => setPairModalOpen(true)}
                />
              )}
              {active === 'architecture' && <ArchitectureView />}
              {active === 'admin' && (
                <AdminView
                  state={roomState}
                  authFetch={authFetch}
                  onSaveSettings={handleSaveAdminSettings}
                  onAddDnd={handleAddDnd}
                  onRemoveDnd={handleRemoveDnd}
                  onResetRoom={handleResetRoom}
                />
              )}
            </>
          )}
        </main>
      </div>

      {roomState && (
        <PairPhoneModal
          open={pairModalOpen}
          onClose={() => setPairModalOpen(false)}
          roomId={roomState.roomId}
          pairingCode={roomState.pairingCode}
          pairedDevice={roomState.pairedDevice}
          onRotateCode={handleRotateCode}
          onPairDevice={handlePairDevice}
          onUnpairDevice={handleUnpairDevice}
        />
      )}
    </div>
  );
}
