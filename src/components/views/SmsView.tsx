import { MessageSquare, Send } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { PairedDevice, SmsLogRecord } from '../../types/dialbridge';
import { formatTimeAgo, parseRecipientLines } from '../../utils/format';

interface SmsViewProps {
  pairedDevice: PairedDevice | null;
  smsLog: SmsLogRecord[];
  onSendSms: (payload: {
    numbers: Array<{ number: string; name: string }>;
    message: string;
    simSlot: 1 | 2;
  }) => Promise<string | null>;
  onSimulateIncoming: () => Promise<void>;
  onOpenPairModal: () => void;
}

const TEMPLATES = [
  {
    label: 'Callback Confirmation',
    text: 'Hi {name}, thanks for speaking with us. We have scheduled your callback and will connect shortly.',
  },
  {
    label: 'Follow-up Link',
    text: 'Hello {name}, here are the details you requested on our call. Reply STOP anytime to opt out.',
  },
];

export function SmsView({
  pairedDevice,
  smsLog,
  onSendSms,
  onSimulateIncoming,
  onOpenPairModal,
}: SmsViewProps) {
  const [recipientsRaw, setRecipientsRaw] = useState('');
  const [message, setMessage] = useState('');
  const [simSlot, setSimSlot] = useState<1 | 2>(1);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [sending, setSending] = useState(false);

  const parsedRecipients = parseRecipientLines(recipientsRaw);
  const segments = Math.max(1, Math.ceil(message.length / 160));

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!pairedDevice) {
      setError('Pair an Android phone before sending SMS.');
      onOpenPairModal();
      return;
    }
    if (parsedRecipients.length === 0) {
      setError('Add at least one valid phone number.');
      return;
    }
    if (parsedRecipients.length > 100) {
      setError('Bulk SMS accepts up to 100 numbers per request.');
      return;
    }
    if (!message.trim()) {
      setError('Enter a message to send.');
      return;
    }

    setSending(true);
    try {
      const err = await onSendSms({
        numbers: parsedRecipients,
        message: message.trim(),
        simSlot,
      });
      if (err) {
        setError(err);
      } else {
        setNotice(`Dispatched ${parsedRecipients.length} SMS via SIM ${simSlot}.`);
        setRecipientsRaw('');
        setMessage('');
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      <form
        onSubmit={handleSubmit}
        className="xl:col-span-5 bg-white border border-[#e2e8f0] rounded-xl p-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-[#0f172a]">Send Single or Bulk SMS</h2>
          <span className="text-xs text-[#64748b] tabular-nums">Max 100 / batch</span>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label htmlFor="sms-recipients" className="text-xs font-medium text-[#334155]">
              Recipients (number, optional name)
            </label>
            <button
              type="button"
              onClick={() => setRecipientsRaw('+919876543210, Rahul\n+919811122233, Priya')}
              className="text-xs text-[#182235] underline underline-offset-2"
            >
              Insert sample
            </button>
          </div>
          <textarea
            id="sms-recipients"
            rows={3}
            value={recipientsRaw}
            onChange={(e) => setRecipientsRaw(e.target.value)}
            placeholder={'+919876543210, Rahul\n+919811122233, Priya'}
            className="w-full rounded-lg border border-[#cbd5e1] px-3 py-2.5 font-mono text-sm text-[#0f172a] placeholder:text-[#94a3b8] focus:border-[#182235] focus:outline-none"
          />
          <p className="mt-1 text-[11px] text-[#64748b] tabular-nums">
            {parsedRecipients.length} valid recipient{parsedRecipients.length === 1 ? '' : 's'} detected
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {TEMPLATES.map((tpl) => (
            <button
              key={tpl.label}
              type="button"
              onClick={() => setMessage(tpl.text)}
              className="px-2.5 py-1 rounded-md border border-[#e2e8f0] bg-[#f8fafc] hover:bg-[#f1f5f9] text-xs text-[#334155]"
            >
              {tpl.label}
            </button>
          ))}
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label htmlFor="sms-body" className="text-xs font-medium text-[#334155]">
              Message
            </label>
            <span className="text-[11px] font-mono text-[#64748b] tabular-nums">
              {message.length} chars · {segments} SMS
            </span>
          </div>
          <textarea
            id="sms-body"
            rows={4}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Hi {name}, ..."
            className="w-full rounded-lg border border-[#cbd5e1] px-3 py-2.5 text-sm text-[#0f172a] placeholder:text-[#94a3b8] focus:border-[#182235] focus:outline-none"
          />
        </div>

        <div className="flex items-center justify-between gap-4 pt-1">
          <div className="inline-flex items-center gap-1 p-0.5 bg-[#f1f5f9] rounded-md">
            {([1, 2] as const).map((slot) => (
              <button
                key={slot}
                type="button"
                onClick={() => setSimSlot(slot)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                  simSlot === slot ? 'bg-white text-[#0f172a] shadow-sm' : 'text-[#64748b]'
                }`}
              >
                SIM {slot}
              </button>
            ))}
          </div>

          <button
            type="submit"
            disabled={sending}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#182235] hover:bg-[#0f172a] disabled:opacity-50 text-white text-xs font-semibold"
          >
            <Send className="w-3.5 h-3.5" />
            {sending ? 'Sending...' : 'Send SMS'}
          </button>
        </div>

        {error && <p role="alert" className="text-xs font-medium text-[#b91c1c]">{error}</p>}
        {notice && <p className="text-xs font-medium text-[#15803d]">{notice}</p>}
      </form>

      <section className="xl:col-span-7 bg-white border border-[#e2e8f0] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#e2e8f0] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-[#182235]" />
            <h3 className="text-sm font-semibold text-[#0f172a]">SMS History</h3>
          </div>
          <button
            type="button"
            onClick={onSimulateIncoming}
            className="px-3 py-1.5 rounded-md border border-[#cbd5e1] bg-white hover:bg-[#f8fafc] text-xs font-medium text-[#0f172a]"
          >
            Simulate Incoming SMS
          </button>
        </div>

        {smsLog.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-[#64748b]">
            No SMS messages yet. Send a message on the left or simulate an incoming reply.
          </div>
        ) : (
          <div className="divide-y divide-[#f1f5f9] max-h-[520px] overflow-y-auto">
            {smsLog.map((item) => (
              <div key={item.id} className="px-6 py-4 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-[#0f172a]">{item.name}</span>
                    <span className="font-mono text-[#64748b] tabular-nums">{item.number}</span>
                  </div>
                  <div className="text-[#64748b] tabular-nums">
                    {item.direction} · SIM {item.simSlot} · {item.status} · {formatTimeAgo(item.timestamp)}
                  </div>
                </div>
                <p className="text-sm text-[#334155] leading-relaxed">{item.message}</p>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
