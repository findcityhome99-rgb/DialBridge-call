import {
  Pause,
  Play,
  RotateCcw,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import type { CallLogRecord, PairedDevice } from '../../types/dialbridge';
import { parseRecipientLines } from '../../utils/format';

interface QueueItem {
  id: string;
  number: string;
  name: string;
  status: 'pending' | 'dialing' | 'completed' | 'dnd-skipped';
  dtmfKey: string | null;
  dtmfAction: string | null;
  durationSec: number;
}

interface CallQueueViewProps {
  pairedDevice: PairedDevice | null;
  dndList: string[];
  callsLog: CallLogRecord[];
  onRecordCall: (payload: {
    number: string;
    name: string;
    simSlot: 1 | 2;
    source: 'queue';
    status: 'completed' | 'dnd-skipped';
    durationSec: number;
    dtmfKey: string | null;
    dtmfAction: string | null;
  }) => Promise<void>;
  onSendFollowupSms: (number: string, name: string, message: string, simSlot: 1 | 2) => Promise<void>;
  onAddDnd: (number: string) => Promise<void>;
  onPendingCountChange: (count: number) => void;
  onOpenPairModal: () => void;
}

const SAMPLE_NUMBERS = `+919876543210, Rahul
+919811122233, Priya
+919820445511, Arjun
+15550148920, Maya`;

export function CallQueueView({
  pairedDevice,
  dndList,
  callsLog,
  onRecordCall,
  onSendFollowupSms,
  onAddDnd,
  onPendingCountChange,
  onOpenPairModal,
}: CallQueueViewProps) {
  const [rawNumbers, setRawNumbers] = useState('');
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [simSlot, setSimSlot] = useState<1 | 2>(1);
  const [delaySec, setDelaySec] = useState(3);
  const [audioName, setAudioName] = useState('Welcome_IVR_Prompt.wav');
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [ivr1Action, setIvr1Action] = useState('Interested — Request callback');
  const [ivr2Action, setIvr2Action] = useState('Send details via SMS');
  const [ivr3Action, setIvr3Action] = useState('Opt-out & add to DND');
  const [notice, setNotice] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);

  const pendingCount = useMemo(
    () => queue.filter((q) => q.status === 'pending' || q.status === 'dialing').length,
    [queue],
  );
  const completedCount = useMemo(
    () => queue.filter((q) => q.status === 'completed').length,
    [queue],
  );
  const keypadRecords = useMemo(
    () => callsLog.filter((c) => c.dtmfKey !== null).slice(0, 10),
    [callsLog],
  );

  useEffect(() => {
    onPendingCountChange(pendingCount);
  }, [pendingCount, onPendingCountChange]);

  // Step through pending queue items when running
  useEffect(() => {
    if (!isRunning) return;
    const nextIdx = queue.findIndex((item) => item.status === 'pending');
    if (nextIdx === -1) {
      setIsRunning(false);
      setNotice('Queue finished — all numbers processed.');
      return;
    }

    const current = queue[nextIdx];
    const isDnd = dndList.includes(current.number);

    if (isDnd) {
      setQueue((prev) =>
        prev.map((q) => (q.id === current.id ? { ...q, status: 'dnd-skipped' } : q)),
      );
      void onRecordCall({
        number: current.number,
        name: current.name,
        simSlot,
        source: 'queue',
        status: 'dnd-skipped',
        durationSec: 0,
        dtmfKey: null,
        dtmfAction: 'Skipped (DND list)',
      });
      return;
    }

    setQueue((prev) =>
      prev.map((q) => (q.id === current.id ? { ...q, status: 'dialing' } : q)),
    );

    const timer = window.setTimeout(() => {
      const keys = ['1', '2', '1', '3', null];
      const chosenKey = keys[nextIdx % keys.length];
      const actionMap: Record<string, string> = {
        '1': ivr1Action,
        '2': ivr2Action,
        '3': ivr3Action,
      };
      const actionLabel = chosenKey ? actionMap[chosenKey] : null;
      const durationSec = chosenKey ? 18 + ((nextIdx * 9) % 28) : 12;

      setQueue((prev) =>
        prev.map((q) =>
          q.id === current.id
            ? {
                ...q,
                status: 'completed',
                dtmfKey: chosenKey,
                dtmfAction: actionLabel,
                durationSec,
              }
            : q,
        ),
      );

      void onRecordCall({
        number: current.number,
        name: current.name,
        simSlot,
        source: 'queue',
        status: 'completed',
        durationSec,
        dtmfKey: chosenKey,
        dtmfAction: actionLabel,
      });

      if (chosenKey === '2' && pairedDevice) {
        void onSendFollowupSms(
          current.number,
          current.name,
          `Hi ${current.name || 'there'}, thanks for pressing 2 on our call. Here are the requested details from DialBridge.`,
          simSlot,
        );
      } else if (chosenKey === '3') {
        void onAddDnd(current.number);
      }
    }, Math.max(1200, Math.min(delaySec * 1000, 5000)));

    return () => window.clearTimeout(timer);
  }, [
    isRunning,
    queue,
    dndList,
    simSlot,
    delaySec,
    ivr1Action,
    ivr2Action,
    ivr3Action,
    pairedDevice,
    onRecordCall,
    onSendFollowupSms,
    onAddDnd,
  ]);

  const handleAddToQueue = () => {
    const parsed = parseRecipientLines(rawNumbers);
    if (parsed.length === 0) {
      setNotice('Enter at least one valid phone number (one per line, optional comma + name).');
      return;
    }
    const existingNums = new Set(queue.map((q) => q.number));
    const additions: QueueItem[] = parsed
      .filter((entry) => !existingNums.has(entry.number))
      .map((entry, idx) => ({
        id: `q_${Date.now()}_${idx}`,
        number: entry.number,
        name: entry.name || entry.number,
        status: 'pending',
        dtmfKey: null,
        dtmfAction: null,
        durationSec: 0,
      }));
    if (additions.length === 0) {
      setNotice('Those numbers are already in the current queue.');
      return;
    }
    setQueue((prev) => [...prev, ...additions]);
    setRawNumbers('');
    setNotice(`Added ${additions.length} number${additions.length === 1 ? '' : 's'} to queue.`);
  };

  const handleImportCsv = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      setRawNumbers((prev) => (prev.trim() ? `${prev.trim()}\n${content.trim()}` : content.trim()));
      setNotice(`Loaded ${file.name}. Click "Add to Queue" to enqueue.`);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleAudioUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioUrl(URL.createObjectURL(file));
    setAudioName(file.name);
  };

  const handlePreviewPrompt = () => {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(
        'Hello, this is a DialBridge broadcast message. Press 1 to request a callback, press 2 to receive details by SMS, or press 3 to opt out.',
      );
      utter.rate = 0.98;
      window.speechSynthesis.speak(utter);
    }
  };

  const handleStartToggle = () => {
    if (!pairedDevice) {
      setNotice('Pair an Android phone first to launch the call queue.');
      onOpenPairModal();
      return;
    }
    if (pendingCount === 0) {
      setNotice('Add phone numbers to the queue before starting auto-dial.');
      return;
    }
    setNotice('');
    setIsRunning((r) => !r);
  };

  const handleClearQueue = () => {
    setIsRunning(false);
    setQueue([]);
    setNotice('Queue cleared.');
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Left 7 columns: Steps 1 & 2 */}
      <div className="xl:col-span-7 space-y-6">
        <section className="bg-white border border-[#e2e8f0] rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-[#0f172a]">1. Add phone numbers</h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setRawNumbers(SAMPLE_NUMBERS)}
                className="px-3 py-1.5 rounded-md border border-[#e2e8f0] bg-[#f8fafc] hover:bg-[#f1f5f9] text-xs font-medium text-[#334155]"
              >
                Load Sample
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#cbd5e1] bg-white hover:bg-[#f8fafc] text-xs font-medium text-[#0f172a]"
              >
                <Upload className="w-3.5 h-3.5" />
                Import CSV / TXT
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.txt"
                onChange={handleImportCsv}
                className="hidden"
              />
            </div>
          </div>

          <textarea
            rows={4}
            value={rawNumbers}
            onChange={(e) => setRawNumbers(e.target.value)}
            placeholder={'+919876543210, Rahul\n+919811122233, Priya\n+15550148920'}
            aria-label="Phone numbers list"
            className="w-full rounded-lg border border-[#cbd5e1] px-3.5 py-3 font-mono text-sm text-[#0f172a] placeholder:text-[#94a3b8] focus:border-[#182235] focus:outline-none resize-y"
          />

          <button
            type="button"
            onClick={handleAddToQueue}
            className="w-full h-10 rounded-lg bg-[#182235] hover:bg-[#0f172a] text-white text-sm font-semibold transition-colors"
          >
            Add to Queue
          </button>

          {notice && <p className="text-xs text-[#475569]">{notice}</p>}
        </section>

        <section className="bg-white border border-[#e2e8f0] rounded-xl p-6 space-y-5">
          <h2 className="text-sm font-semibold text-[#0f172a]">2. Sound & auto-dial settings</h2>

          <div className="p-4 rounded-lg border border-[#e2e8f0] bg-[#f8fafc] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Volume2 className="w-4 h-4 text-[#182235] shrink-0" />
                <span className="text-sm font-medium text-[#0f172a] truncate">{audioName}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePreviewPrompt}
                  className="px-3 py-1.5 rounded-md border border-[#cbd5e1] bg-white hover:bg-[#f1f5f9] text-xs font-medium text-[#0f172a]"
                >
                  Preview Voice
                </button>
                <button
                  type="button"
                  onClick={() => audioInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-md border border-[#cbd5e1] bg-white hover:bg-[#f1f5f9] text-xs font-medium text-[#0f172a]"
                >
                  Upload Audio
                </button>
                <input
                  ref={audioInputRef}
                  type="file"
                  accept="audio/*"
                  onChange={handleAudioUpload}
                  className="hidden"
                />
              </div>
            </div>
            {audioUrl && <audio controls src={audioUrl} className="w-full h-9" />}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="queue-sim" className="block text-xs font-medium text-[#334155] mb-1.5">
                SIM slot
              </label>
              <select
                id="queue-sim"
                value={simSlot}
                onChange={(e) => setSimSlot(Number(e.target.value) as 1 | 2)}
                className="w-full h-10 rounded-lg border border-[#cbd5e1] bg-white px-3 text-sm text-[#0f172a] focus:border-[#182235] focus:outline-none"
              >
                <option value={1}>SIM 1 (Primary)</option>
                <option value={2}>SIM 2 (Secondary)</option>
              </select>
            </div>
            <div>
              <label htmlFor="queue-delay" className="block text-xs font-medium text-[#334155] mb-1.5">
                Delay between calls (seconds)
              </label>
              <input
                id="queue-delay"
                type="number"
                min={2}
                max={30}
                value={delaySec}
                onChange={(e) => setDelaySec(Math.max(2, Math.min(30, Number(e.target.value) || 3)))}
                className="w-full h-10 rounded-lg border border-[#cbd5e1] bg-white px-3 font-mono text-sm text-[#0f172a] tabular-nums focus:border-[#182235] focus:outline-none"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-[#f1f5f9] space-y-2.5">
            <p className="text-xs font-semibold text-[#334155]">Keypad IVR actions (DTMF)</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="ivr-1" className="block text-[11px] font-medium text-[#64748b] mb-1">
                  Press 1
                </label>
                <input
                  id="ivr-1"
                  type="text"
                  value={ivr1Action}
                  onChange={(e) => setIvr1Action(e.target.value)}
                  className="w-full h-9 rounded-md border border-[#cbd5e1] px-2.5 text-xs text-[#0f172a] focus:border-[#182235] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="ivr-2" className="block text-[11px] font-medium text-[#64748b] mb-1">
                  Press 2
                </label>
                <input
                  id="ivr-2"
                  type="text"
                  value={ivr2Action}
                  onChange={(e) => setIvr2Action(e.target.value)}
                  className="w-full h-9 rounded-md border border-[#cbd5e1] px-2.5 text-xs text-[#0f172a] focus:border-[#182235] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="ivr-3" className="block text-[11px] font-medium text-[#64748b] mb-1">
                  Press 3
                </label>
                <input
                  id="ivr-3"
                  type="text"
                  value={ivr3Action}
                  onChange={(e) => setIvr3Action(e.target.value)}
                  className="w-full h-9 rounded-md border border-[#cbd5e1] px-2.5 text-xs text-[#0f172a] focus:border-[#182235] focus:outline-none"
                />
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Right 5 columns: Queue Runner & Recorded Keypad Responses */}
      <div className="xl:col-span-5 space-y-6">
        <section className="bg-white border border-[#e2e8f0] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#e2e8f0] space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="text-xs text-[#64748b] tabular-nums">
                <span className="font-semibold text-[#0f172a]">{pendingCount} pending</span> ·{' '}
                <span>{completedCount} completed</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleStartToggle}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#182235] hover:bg-[#0f172a] text-white text-xs font-semibold"
                >
                  {isRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  {isRunning ? 'Pause' : 'Start Queue'}
                </button>
                <button
                  type="button"
                  onClick={handleClearQueue}
                  disabled={queue.length === 0}
                  aria-label="Clear queue"
                  className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-[#cbd5e1] text-[#64748b] hover:text-[#0f172a] disabled:opacity-40"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <p className="text-xs text-[#64748b]">
              {isRunning
                ? `Auto-dialing via SIM ${simSlot}...`
                : queue.length > 0 && pendingCount === 0
                  ? 'Queue finished — all numbers dialed.'
                  : 'Ready to process queued phone numbers.'}
            </p>
          </div>

          {queue.length === 0 ? (
            <div className="px-5 py-10 text-center text-sm text-[#64748b]">
              Queue is empty. Add numbers on the left to begin.
            </div>
          ) : (
            <ul className="divide-y divide-[#f1f5f9] max-h-[260px] overflow-y-auto">
              {queue.map((item) => (
                <li key={item.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#0f172a] truncate">{item.name}</p>
                    <p className="text-xs font-mono text-[#64748b] tabular-nums">{item.number}</p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-xs font-medium text-[#334155] capitalize tabular-nums">
                      {item.status === 'completed' && item.dtmfKey
                        ? `Pressed ${item.dtmfKey}`
                        : item.status}
                    </span>
                    <button
                      type="button"
                      onClick={() => setQueue((prev) => prev.filter((q) => q.id !== item.id))}
                      aria-label={`Remove ${item.number}`}
                      className="text-[#94a3b8] hover:text-[#dc2626]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="bg-white border border-[#e2e8f0] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#e2e8f0] flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#0f172a]">Recorded Keypad Responses</h3>
            <span className="text-xs text-[#64748b] tabular-nums">{keypadRecords.length}</span>
          </div>
          {keypadRecords.length === 0 ? (
            <div className="px-5 py-8 text-center text-sm text-[#64748b]">
              DTMF presses (1 / 2 / 3) appear here automatically.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#f8fafc] text-left text-[#64748b] border-b border-[#e2e8f0]">
                  <tr>
                    <th className="px-5 py-2.5 font-medium">Number</th>
                    <th className="px-3 py-2.5 font-medium">Key</th>
                    <th className="px-5 py-2.5 font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f1f5f9]">
                  {keypadRecords.map((rec) => (
                    <tr key={rec.id} className="hover:bg-[#f8fafc]">
                      <td className="px-5 py-2.5 font-mono text-[#0f172a] tabular-nums whitespace-nowrap">
                        {rec.number}
                      </td>
                      <td className="px-3 py-2.5 font-mono font-semibold text-[#182235] tabular-nums">
                        {rec.dtmfKey}
                      </td>
                      <td className="px-5 py-2.5 text-[#475569]">{rec.dtmfAction}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
