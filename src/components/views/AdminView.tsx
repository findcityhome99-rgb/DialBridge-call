import { CheckCircle2, KeyRound, Plus, RefreshCw, RotateCcw, Shield, Sparkles, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { RoomState } from '../../types/dialbridge';

interface AdminViewProps {
  state: RoomState;
  authFetch: (input: string, init?: RequestInit) => Promise<Response>;
  onSaveSettings: (payload: { roomLabel: string; rateLimitPerMinute: number }) => Promise<void>;
  onAddDnd: (number: string) => Promise<string | null>;
  onRemoveDnd: (number: string) => Promise<void>;
  onResetRoom: () => Promise<void>;
}

export function AdminView({
  state,
  authFetch,
  onSaveSettings,
  onAddDnd,
  onRemoveDnd,
  onResetRoom,
}: AdminViewProps) {
  const [roomLabel, setRoomLabel] = useState(state.roomLabel);
  const [rateLimit, setRateLimit] = useState(state.rateLimitPerMinute);
  const [dndInput, setDndInput] = useState('');
  const [dndError, setDndError] = useState('');
  const [savedNotice, setSavedNotice] = useState('');
  const [geminiConfigured, setGeminiConfigured] = useState<boolean | null>(null);
  const [geminiBusy, setGeminiBusy] = useState(false);
  const [geminiNotice, setGeminiNotice] = useState('');
  const [geminiError, setGeminiError] = useState('');

  const checkGemini = useCallback(async () => {
    setGeminiBusy(true);
    try {
      const res = await authFetch('/api/ai-agent/status');
      const data = await res.json();
      if (res.ok) setGeminiConfigured(Boolean(data.configured));
    } catch {
      // Ignore transient check errors
    } finally {
      setGeminiBusy(false);
    }
  }, [authFetch]);

  useEffect(() => {
    void checkGemini();
  }, [checkGemini]);

  const testGemini = async () => {
    setGeminiBusy(true);
    setGeminiNotice('');
    setGeminiError('');
    try {
      const res = await authFetch('/api/ai-agent/test', { method: 'POST' });
      const data = await res.json();
      if (res.ok && data.ok) {
        setGeminiConfigured(true);
        setGeminiNotice(`Gemini connected (${data.latencyMs}ms): "${data.reply}"`);
      } else {
        setGeminiConfigured(Boolean(data.configured));
        setGeminiError(data?.error || 'Unable to verify Gemini API key.');
      }
    } catch {
      setGeminiError('Network error while testing Gemini connection.');
    } finally {
      setGeminiBusy(false);
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    await onSaveSettings({
      roomLabel: roomLabel.trim() || 'Private Phone Room',
      rateLimitPerMinute: Math.max(10, Math.min(300, Number(rateLimit) || 60)),
    });
    setSavedNotice('Workspace settings updated.');
    window.setTimeout(() => setSavedNotice(''), 2500);
  };

  const handleAddDnd = async (e: FormEvent) => {
    e.preventDefault();
    setDndError('');
    const err = await onAddDnd(dndInput);
    if (err) setDndError(err);
    else setDndInput('');
  };

  return (
    <div className="space-y-6 max-w-[1040px]">
      <section className="bg-white border border-[#e2e8f0] rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div
            className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
              geminiConfigured ? 'bg-[#ecfdf5] text-[#15803d]' : 'bg-[#fef3c7] text-[#b45309]'
            }`}
          >
            {geminiConfigured ? <CheckCircle2 className="w-4 h-4" /> : <KeyRound className="w-4 h-4" />}
          </div>
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-[#0f172a]">
              Gemini API Key (Server Secret) —{' '}
              {geminiConfigured === null
                ? 'Checking...'
                : geminiConfigured
                  ? 'Configured'
                  : 'Not Configured'}
            </h2>
            <p className="text-xs text-[#64748b] leading-relaxed">
              Keep your Gemini key safely on the server: open{' '}
              <strong className="text-[#0f172a]">Settings → Secrets</strong>, add{' '}
              <code className="font-mono text-[#0f172a]">GEMINI_API_KEY</code>, then refresh or
              re-publish.
            </p>
            {geminiNotice && <p className="text-xs font-medium text-[#15803d]">{geminiNotice}</p>}
            {geminiError && (
              <p role="alert" className="text-xs font-medium text-[#b91c1c]">
                {geminiError}
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={geminiBusy}
            onClick={checkGemini}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#cbd5e1] bg-white hover:bg-[#f8fafc] text-xs font-medium text-[#0f172a]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${geminiBusy ? 'animate-spin' : ''}`} />
            Check Status
          </button>
          <button
            type="button"
            disabled={geminiBusy}
            onClick={testGemini}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#182235] hover:bg-[#0f172a] disabled:opacity-60 text-white text-xs font-semibold"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Test Gemini
          </button>
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      <section className="xl:col-span-6 bg-white border border-[#e2e8f0] rounded-xl p-6 space-y-5">
        <div className="flex items-center gap-2">
          <Shield className="w-4 h-4 text-[#182235]" />
          <h2 className="text-sm font-semibold text-[#0f172a]">Room & API Limits</h2>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label htmlFor="admin-room-label" className="block text-xs font-medium text-[#334155] mb-1">
              Workspace label
            </label>
            <input
              id="admin-room-label"
              type="text"
              value={roomLabel}
              onChange={(e) => setRoomLabel(e.target.value)}
              className="w-full h-10 rounded-lg border border-[#cbd5e1] px-3 text-sm text-[#0f172a] focus:border-[#182235] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="admin-rate-limit" className="block text-xs font-medium text-[#334155] mb-1">
              REST API rate limit (requests / minute / IP)
            </label>
            <input
              id="admin-rate-limit"
              type="number"
              min={10}
              max={300}
              value={rateLimit}
              onChange={(e) => setRateLimit(Number(e.target.value))}
              className="w-full h-10 rounded-lg border border-[#cbd5e1] px-3 font-mono text-sm text-[#0f172a] tabular-nums focus:border-[#182235] focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-3">
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[#182235] hover:bg-[#0f172a] text-white text-xs font-semibold"
            >
              Save Settings
            </button>
            {savedNotice && <span className="text-xs font-medium text-[#15803d]">{savedNotice}</span>}
          </div>
        </form>

        <div className="pt-5 border-t border-[#e2e8f0] space-y-2 text-xs text-[#64748b]">
          <p className="font-mono text-[#0f172a]">Room ID: {state.roomId}</p>
          <p className="tabular-nums">
            Active API keys: {state.apiKeys.length} · Logged calls: {state.callsLog.length} · SMS:{' '}
            {state.smsLog.length}
          </p>
          <button
            type="button"
            onClick={onResetRoom}
            className="mt-2 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#fecaca] bg-[#fef2f2] hover:bg-[#fee2e2] text-[#b91c1c] text-xs font-semibold"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Room Data
          </button>
        </div>
      </section>

      <section className="xl:col-span-6 bg-white border border-[#e2e8f0] rounded-xl p-6 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-[#0f172a]">DND Suppression List</h2>
          <p className="text-xs text-[#64748b] mt-0.5">
            Numbers listed here are automatically skipped across Call Queue, Bulk SMS, and
            REST API requests.
          </p>
        </div>

        <form onSubmit={handleAddDnd} className="flex gap-2">
          <input
            type="tel"
            value={dndInput}
            onChange={(e) => setDndInput(e.target.value)}
            placeholder="+919900112233"
            aria-label="Phone number to add to DND list"
            className="flex-1 h-9 rounded-lg border border-[#cbd5e1] px-3 font-mono text-xs text-[#0f172a] focus:border-[#182235] focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-lg bg-[#182235] hover:bg-[#0f172a] text-white text-xs font-semibold whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add
          </button>
        </form>
        {dndError && <p role="alert" className="text-xs font-medium text-[#b91c1c]">{dndError}</p>}

        {state.dndList.length === 0 ? (
          <p className="text-xs text-[#64748b] py-4">No numbers suppressed.</p>
        ) : (
          <ul className="divide-y divide-[#f1f5f9] border border-[#e2e8f0] rounded-lg">
            {state.dndList.map((num) => (
              <li key={num} className="px-4 py-2.5 flex items-center justify-between gap-2">
                <span className="font-mono text-xs text-[#0f172a] tabular-nums">{num}</span>
                <button
                  type="button"
                  onClick={() => onRemoveDnd(num)}
                  aria-label={`Remove ${num} from DND list`}
                  className="text-[#94a3b8] hover:text-[#dc2626]"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      </div>
    </div>
  );
}
