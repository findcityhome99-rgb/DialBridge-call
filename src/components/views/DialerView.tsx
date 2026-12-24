import {
  Delete,
  Mic,
  MicOff,
  Phone,
  PhoneIncoming,
  PhoneOff,
  Smartphone,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ActiveCall, CallLogRecord, PairedDevice } from '../../types/dialbridge';
import { formatDuration, formatTimeAgo } from '../../utils/format';

interface DialerViewProps {
  pairedDevice: PairedDevice | null;
  activeCall: ActiveCall | null;
  recentCalls: CallLogRecord[];
  onOpenPairModal: () => void;
  onPlaceCall: (number: string, simSlot: 1 | 2) => Promise<string | null>;
  onAnswerCall: () => Promise<void>;
  onEndCall: (status?: 'completed' | 'rejected') => Promise<void>;
  onToggleControl: (patch: { muted?: boolean; speaker?: boolean }) => Promise<void>;
  onSimulateIncoming: (simSlot: 1 | 2) => Promise<string | null>;
}

const DIAL_KEYS = [
  { digit: '1', letters: '' },
  { digit: '2', letters: 'ABC' },
  { digit: '3', letters: 'DEF' },
  { digit: '4', letters: 'GHI' },
  { digit: '5', letters: 'JKL' },
  { digit: '6', letters: 'MNO' },
  { digit: '7', letters: 'PQRS' },
  { digit: '8', letters: 'TUV' },
  { digit: '9', letters: 'WXYZ' },
  { digit: '*', letters: '' },
  { digit: '0', letters: '+' },
  { digit: '#', letters: '' },
];

export function DialerView({
  pairedDevice,
  activeCall,
  recentCalls,
  onOpenPairModal,
  onPlaceCall,
  onAnswerCall,
  onEndCall,
  onToggleControl,
  onSimulateIncoming,
}: DialerViewProps) {
  const [number, setNumber] = useState('');
  const [simSlot, setSimSlot] = useState<1 | 2>(1);
  const [error, setError] = useState('');
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (!activeCall || activeCall.state !== 'active' || !activeCall.answeredAt) {
      setElapsedSec(0);
      return;
    }
    const update = () => {
      const start = new Date(activeCall.answeredAt as string).getTime();
      setElapsedSec(Math.max(0, Math.floor((Date.now() - start) / 1000)));
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [activeCall]);

  const handleDial = async () => {
    setError('');
    if (!pairedDevice) {
      setError('Connect an Android phone first using "Pair Android APK".');
      return;
    }
    const err = await onPlaceCall(number, simSlot);
    if (err) {
      setError(err);
    }
  };

  const handleSimulate = async () => {
    setError('');
    const err = await onSimulateIncoming(simSlot);
    if (err) setError(err);
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      <div className="xl:col-span-7 space-y-6">
        {/* Line Status Card */}
        <section className="bg-white border border-[#e2e8f0] rounded-xl p-6">
          <p className="text-xs font-medium text-[#64748b] mb-2">
            Line status ·{' '}
            {activeCall
              ? activeCall.state === 'ringing'
                ? 'Incoming call ringing'
                : `Active call on SIM ${activeCall.simSlot}`
              : pairedDevice
                ? `Ready · ${pairedDevice.name}`
                : 'Waiting for paired phone'}
          </p>

          {activeCall ? (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-xl font-semibold text-[#0f172a]">{activeCall.name}</h2>
                  <p className="font-mono text-sm text-[#475569] tabular-nums">
                    {activeCall.number} · SIM {activeCall.simSlot} · {activeCall.direction}
                  </p>
                </div>
                <span className="font-mono text-lg font-semibold text-[#0f172a] tabular-nums">
                  {activeCall.state === 'ringing' ? 'Ringing...' : formatDuration(elapsedSec)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-[#f1f5f9]">
                {activeCall.state === 'ringing' ? (
                  <>
                    <button
                      type="button"
                      onClick={onAnswerCall}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#15803d] hover:bg-[#166534] text-white text-sm font-semibold transition-colors"
                    >
                      <Phone className="w-4 h-4" />
                      Answer Call
                    </button>
                    <button
                      type="button"
                      onClick={() => onEndCall('rejected')}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#dc2626] hover:bg-[#b91c1c] text-white text-sm font-semibold transition-colors"
                    >
                      <PhoneOff className="w-4 h-4" />
                      Reject
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onToggleControl({ muted: !activeCall.muted })}
                      className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg border text-sm font-medium transition-colors ${
                        activeCall.muted
                          ? 'bg-[#182235] text-white border-[#182235]'
                          : 'bg-white text-[#0f172a] border-[#cbd5e1] hover:bg-[#f8fafc]'
                      }`}
                    >
                      {activeCall.muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                      {activeCall.muted ? 'Muted' : 'Mute'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleControl({ speaker: !activeCall.speaker })}
                      className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg border text-sm font-medium transition-colors ${
                        activeCall.speaker
                          ? 'bg-[#182235] text-white border-[#182235]'
                          : 'bg-white text-[#0f172a] border-[#cbd5e1] hover:bg-[#f8fafc]'
                      }`}
                    >
                      {activeCall.speaker ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                      {activeCall.speaker ? 'Speaker On' : 'Speaker'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onEndCall('completed')}
                      className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[#dc2626] hover:bg-[#b91c1c] text-white text-sm font-semibold transition-colors ml-auto"
                    >
                      <PhoneOff className="w-4 h-4" />
                      End Call
                    </button>
                  </>
                )}
              </div>
            </div>
          ) : !pairedDevice ? (
            <div className="space-y-4">
              <h2 className="text-xl font-semibold text-[#0f172a]">
                Connect your Android phone to control calls
              </h2>
              <p className="text-sm leading-relaxed text-[#64748b] max-w-[60ch]">
                Outgoing numbers are dialed through your normal SIM card. Incoming calls
                appear here immediately so you can answer or reject from your desk.
              </p>
              <button
                type="button"
                onClick={onOpenPairModal}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#182235] hover:bg-[#0f172a] text-white text-sm font-semibold transition-colors"
              >
                <Smartphone className="w-4 h-4" />
                Pair Android APK
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-xl font-semibold text-[#0f172a]">
                    {pairedDevice.name} connected
                  </h2>
                  <p className="text-sm text-[#64748b] font-mono tabular-nums">
                    SIM 1: {pairedDevice.sim1.carrier} ({pairedDevice.sim1.number}) · SIM 2:{' '}
                    {pairedDevice.sim2.carrier} ({pairedDevice.sim2.number})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleSimulate}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#cbd5e1] bg-white hover:bg-[#f8fafc] text-xs font-medium text-[#0f172a] transition-colors whitespace-nowrap shrink-0"
                >
                  <PhoneIncoming className="w-3.5 h-3.5" />
                  Test Incoming Call
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Recent Calls Preview */}
        <section className="bg-white border border-[#e2e8f0] rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#e2e8f0] flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#0f172a]">Recent Line Activity</h3>
            <span className="text-xs text-[#64748b] tabular-nums">
              {recentCalls.slice(0, 5).length} shown
            </span>
          </div>
          {recentCalls.length === 0 ? (
            <div className="px-6 py-10 text-center text-sm text-[#64748b]">
              No calls recorded yet. Place a call or run a bulk queue batch.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-[#f8fafc] text-left text-xs font-medium text-[#64748b] border-b border-[#e2e8f0]">
                  <tr>
                    <th className="px-6 py-2.5">Contact</th>
                    <th className="px-4 py-2.5">SIM</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Duration</th>
                    <th className="px-6 py-2.5 text-right">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f1f5f9]">
                  {recentCalls.slice(0, 5).map((call) => (
                    <tr
                      key={call.id}
                      onClick={() => setNumber(call.number)}
                      className="hover:bg-[#f8fafc] cursor-pointer transition-colors"
                    >
                      <td className="px-6 py-3">
                        <p className="font-medium text-[#0f172a]">{call.name}</p>
                        <p className="text-xs font-mono text-[#64748b] tabular-nums">
                          {call.number}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-xs font-mono text-[#475569] tabular-nums">
                        SIM {call.simSlot}
                      </td>
                      <td className="px-4 py-3 text-xs font-medium text-[#334155] capitalize">
                        {call.status}
                        {call.dtmfKey ? ` · Key ${call.dtmfKey}` : ''}
                      </td>
                      <td className="px-4 py-3 text-xs font-mono text-right text-[#475569] tabular-nums">
                        {formatDuration(call.durationSec)}
                      </td>
                      <td className="px-6 py-3 text-xs text-right text-[#64748b] tabular-nums whitespace-nowrap">
                        {formatTimeAgo(call.timestamp)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Direct SIM Dialpad */}
      <section className="xl:col-span-5 bg-white border border-[#e2e8f0] rounded-xl p-6">
        <div className="flex items-center justify-between gap-4 mb-4">
          <h2 className="text-sm font-semibold text-[#0f172a]">Direct SIM dialpad</h2>
          <div className="inline-flex items-center gap-1 p-0.5 bg-[#f1f5f9] rounded-md">
            {([1, 2] as const).map((slot) => (
              <button
                key={slot}
                type="button"
                onClick={() => setSimSlot(slot)}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
                  simSlot === slot
                    ? 'bg-white text-[#0f172a] shadow-sm'
                    : 'text-[#64748b] hover:text-[#0f172a]'
                }`}
              >
                SIM {slot}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 mb-4">
          <input
            type="tel"
            value={number}
            onChange={(e) => setNumber(e.target.value)}
            placeholder="+91 98765 43210"
            aria-label="Phone number to dial"
            className="flex-1 h-12 rounded-lg border border-[#cbd5e1] px-4 font-mono text-lg text-[#0f172a] tracking-wide focus:border-[#182235] focus:outline-none tabular-nums"
          />
          <button
            type="button"
            onClick={() => setNumber((prev) => prev.slice(0, -1))}
            aria-label="Backspace digit"
            className="h-12 w-12 inline-flex items-center justify-center rounded-lg border border-[#cbd5e1] text-[#475569] hover:bg-[#f1f5f9] hover:text-[#0f172a]"
          >
            <Delete className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2.5 mb-5">
          {DIAL_KEYS.map((key) => (
            <button
              key={key.digit}
              type="button"
              onClick={() => setNumber((prev) => (prev.length < 18 ? prev + key.digit : prev))}
              className="h-14 rounded-lg border border-[#e2e8f0] bg-[#f8fafc] hover:bg-[#eef2f6] active:bg-[#e2e8f0] flex flex-col items-center justify-center transition-colors"
            >
              <span className="text-lg font-semibold text-[#0f172a] leading-none tabular-nums">
                {key.digit}
              </span>
              {key.letters && (
                <span className="text-[10px] text-[#64748b] mt-1 tracking-wider">
                  {key.letters}
                </span>
              )}
            </button>
          ))}
        </div>

        {error && (
          <p role="alert" className="mb-3 text-xs font-medium text-[#b91c1c]">
            {error}
          </p>
        )}

        <button
          type="button"
          onClick={handleDial}
          disabled={Boolean(activeCall)}
          className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-lg bg-[#182235] hover:bg-[#0f172a] disabled:opacity-50 text-white text-sm font-semibold transition-colors"
        >
          <Phone className="w-4 h-4" />
          Call via SIM {simSlot}
        </button>
      </section>
    </div>
  );
}
