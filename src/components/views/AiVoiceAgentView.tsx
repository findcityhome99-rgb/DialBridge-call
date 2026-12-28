import { CheckCircle2, KeyRound, PhoneOff, RefreshCw, RotateCcw, Send, Sparkles, Volume2 } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';

interface ChatTurn {
  role: 'agent' | 'caller';
  text: string;
  intent?: string;
}

interface AiVoiceAgentViewProps {
  authFetch: (input: string, init?: RequestInit) => Promise<Response>;
  onSaveAiCallLog: (payload: {
    number: string;
    name: string;
    simSlot: 1 | 2;
    source: 'ai-agent';
    status: 'completed';
    durationSec: number;
    aiIntent: string;
    transcriptSummary: string;
  }) => Promise<void>;
}

export function AiVoiceAgentView({ authFetch, onSaveAiCallLog }: AiVoiceAgentViewProps) {
  const [agentName, setAgentName] = useState('Aria');
  const [businessContext, setBusinessContext] = useState(
    'We follow up with warm leads interested in solar rooftop installation and schedule a free 15-minute site assessment.',
  );
  const [language, setLanguage] = useState('Hinglish');
  const [tone, setTone] = useState('Warm & concise');
  const [rules, setRules] = useState(
    'Ask for preferred callback time. If caller says not interested, politely thank them and mark Opt-out.',
  );
  const [greeting, setGreeting] = useState(
    'Namaste! Main Aria bol rahi hoon rooftop solar team se. Kya aapke paas ek minute hai site visit confirm karne ke liye?',
  );
  const [speakReplies, setSpeakReplies] = useState(false);

  const [callerName, setCallerName] = useState('Sandeep Kulkarni');
  const [callerNumber, setCallerNumber] = useState('+919820998877');
  const [turns, setTurns] = useState<ChatTurn[]>([{ role: 'agent', text: greeting }]);
  const [callerInput, setCallerInput] = useState('');
  const [latestIntent, setLatestIntent] = useState<string>('Awaiting caller');
  const [latestSummary, setLatestSummary] = useState('');
  const [callEnded, setCallEnded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [savedNotice, setSavedNotice] = useState('');
  const [geminiConfigured, setGeminiConfigured] = useState<boolean | null>(null);
  const [geminiChecking, setGeminiChecking] = useState(false);
  const [geminiTesting, setGeminiTesting] = useState(false);
  const [geminiTestMsg, setGeminiTestMsg] = useState('');
  const [geminiTestErr, setGeminiTestErr] = useState('');

  const checkGeminiStatus = useCallback(async () => {
    setGeminiChecking(true);
    try {
      const res = await authFetch('/api/ai-agent/status');
      const data = await res.json();
      if (res.ok) setGeminiConfigured(Boolean(data.configured));
    } catch {
      // Ignore transient check errors
    } finally {
      setGeminiChecking(false);
    }
  }, [authFetch]);

  useEffect(() => {
    void checkGeminiStatus();
  }, [checkGeminiStatus]);

  const handleTestGemini = async () => {
    setGeminiTesting(true);
    setGeminiTestMsg('');
    setGeminiTestErr('');
    try {
      const res = await authFetch('/api/ai-agent/test', { method: 'POST' });
      const data = await res.json();
      if (res.ok && data.ok) {
        setGeminiConfigured(true);
        setGeminiTestMsg(`Connected (${data.latencyMs}ms): "${data.reply}"`);
      } else {
        setGeminiConfigured(Boolean(data.configured));
        setGeminiTestErr(data?.error || 'Gemini connection test failed.');
      }
    } catch {
      setGeminiTestErr('Network error while testing Gemini connection.');
    } finally {
      setGeminiTesting(false);
    }
  };

  const handleReset = () => {
    setTurns([{ role: 'agent', text: greeting }]);
    setLatestIntent('Awaiting caller');
    setLatestSummary('');
    setCallEnded(false);
    setError('');
    setSavedNotice('');
  };

  const speak = (text: string) => {
    if (!speakReplies || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1;
    window.speechSynthesis.speak(utter);
  };

  const handleSendTurn = async (e: FormEvent) => {
    e.preventDefault();
    const message = callerInput.trim();
    if (!message || loading) return;

    const updatedHistory: ChatTurn[] = [...turns, { role: 'caller', text: message }];
    setTurns(updatedHistory);
    setCallerInput('');
    setError('');
    setLoading(true);

    try {
      const response = await authFetch('/api/ai-agent/reply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agentName,
          businessContext,
          language,
          tone,
          rules,
          history: updatedHistory,
          callerMessage: message,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data?.error || 'Failed to get AI response.');
        return;
      }
      setTurns((prev) => [...prev, { role: 'agent', text: data.reply, intent: data.intent }]);
      setLatestIntent(data.intent || 'General Question');
      setLatestSummary(data.summary || '');
      if (data.shouldEndCall) setCallEnded(true);
      speak(data.reply);
    } catch {
      setError('Network error while reaching the AI Voice Agent server route.');
    } finally {
      setLoading(false);
    }
  };

  const handleEndAndLog = async () => {
    await onSaveAiCallLog({
      number: callerNumber.trim() || '+919820998877',
      name: callerName.trim() || 'AI Test Caller',
      simSlot: 1,
      source: 'ai-agent',
      status: 'completed',
      durationSec: Math.max(15, turns.length * 14),
      aiIntent: latestIntent,
      transcriptSummary: latestSummary || `${turns.length} conversational turns completed.`,
    });
    setCallEnded(true);
    setSavedNotice('Transcript summary saved to Call Log.');
  };

  return (
    <div className="space-y-6">
      <section className="bg-white border border-[#e2e8f0] rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div
            className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
              geminiConfigured ? 'bg-[#ecfdf5] text-[#15803d]' : 'bg-[#fef3c7] text-[#b45309]'
            }`}
          >
            {geminiConfigured ? <CheckCircle2 className="w-4 h-4" /> : <KeyRound className="w-4 h-4" />}
          </div>
          <div className="space-y-1">
            <p className="text-sm font-semibold text-[#0f172a]">
              Gemini API:{' '}
              {geminiConfigured === null
                ? 'Checking server...'
                : geminiConfigured
                  ? 'Connected on server (gemini-helium)'
                  : 'Not configured yet'}
            </p>
            <p className="text-xs text-[#64748b] leading-relaxed">
              For security, API keys are never entered in the browser. Add or update{' '}
              <code className="font-mono text-[#0f172a]">GEMINI_API_KEY</code> in{' '}
              <strong className="text-[#0f172a]">Settings → Secrets</strong>, then refresh or
              re-publish.
            </p>
            {geminiTestMsg && <p className="text-xs font-medium text-[#15803d]">{geminiTestMsg}</p>}
            {geminiTestErr && (
              <p role="alert" className="text-xs font-medium text-[#b91c1c]">
                {geminiTestErr}
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={geminiChecking}
            onClick={checkGeminiStatus}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#cbd5e1] bg-white hover:bg-[#f8fafc] text-xs font-medium text-[#0f172a]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${geminiChecking ? 'animate-spin' : ''}`} />
            Check Status
          </button>
          <button
            type="button"
            disabled={geminiTesting}
            onClick={handleTestGemini}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#182235] hover:bg-[#0f172a] disabled:opacity-60 text-white text-xs font-semibold"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {geminiTesting ? 'Testing...' : 'Test Gemini'}
          </button>
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Configuration */}
      <section className="xl:col-span-5 bg-white border border-[#e2e8f0] rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-[#182235]" />
          <h2 className="text-sm font-semibold text-[#0f172a]">Agent script & behavior</h2>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="ai-name" className="block text-xs font-medium text-[#334155] mb-1">
              Agent name
            </label>
            <input
              id="ai-name"
              type="text"
              value={agentName}
              onChange={(e) => setAgentName(e.target.value)}
              className="w-full h-9 rounded-md border border-[#cbd5e1] px-3 text-sm text-[#0f172a] focus:border-[#182235] focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="ai-lang" className="block text-xs font-medium text-[#334155] mb-1">
              Language
            </label>
            <select
              id="ai-lang"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="w-full h-9 rounded-md border border-[#cbd5e1] bg-white px-2.5 text-sm text-[#0f172a] focus:border-[#182235] focus:outline-none"
            >
              <option value="Hinglish">Hinglish</option>
              <option value="English">English</option>
              <option value="Hindi">Hindi</option>
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="ai-tone" className="block text-xs font-medium text-[#334155] mb-1">
            Speaking tone
          </label>
          <input
            id="ai-tone"
            type="text"
            value={tone}
            onChange={(e) => setTone(e.target.value)}
            className="w-full h-9 rounded-md border border-[#cbd5e1] px-3 text-sm text-[#0f172a] focus:border-[#182235] focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="ai-context" className="block text-xs font-medium text-[#334155] mb-1">
            Business context
          </label>
          <textarea
            id="ai-context"
            rows={3}
            value={businessContext}
            onChange={(e) => setBusinessContext(e.target.value)}
            className="w-full rounded-md border border-[#cbd5e1] px-3 py-2 text-sm text-[#0f172a] focus:border-[#182235] focus:outline-none resize-y"
          />
        </div>

        <div>
          <label htmlFor="ai-greeting" className="block text-xs font-medium text-[#334155] mb-1">
            Opening greeting
          </label>
          <textarea
            id="ai-greeting"
            rows={2}
            value={greeting}
            onChange={(e) => setGreeting(e.target.value)}
            className="w-full rounded-md border border-[#cbd5e1] px-3 py-2 text-sm text-[#0f172a] focus:border-[#182235] focus:outline-none resize-y"
          />
        </div>

        <div>
          <label htmlFor="ai-rules" className="block text-xs font-medium text-[#334155] mb-1">
            Objection & wrap-up rules
          </label>
          <textarea
            id="ai-rules"
            rows={2}
            value={rules}
            onChange={(e) => setRules(e.target.value)}
            className="w-full rounded-md border border-[#cbd5e1] px-3 py-2 text-sm text-[#0f172a] focus:border-[#182235] focus:outline-none resize-y"
          />
        </div>

        <label className="flex items-center gap-2 text-xs text-[#334155] cursor-pointer pt-1">
          <input
            type="checkbox"
            checked={speakReplies}
            onChange={(e) => setSpeakReplies(e.target.checked)}
            className="rounded border-[#cbd5e1]"
          />
          <Volume2 className="w-3.5 h-3.5 text-[#64748b]" />
          Read agent replies aloud using browser speech
        </label>
      </section>

      {/* Live Test Call */}
      <section className="xl:col-span-7 bg-white border border-[#e2e8f0] rounded-xl flex flex-col overflow-hidden min-h-[540px]">
        <div className="px-6 py-4 border-b border-[#e2e8f0] flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="text"
              value={callerName}
              onChange={(e) => setCallerName(e.target.value)}
              aria-label="Test caller name"
              className="h-8 w-40 rounded-md border border-[#cbd5e1] px-2.5 text-xs font-medium text-[#0f172a]"
            />
            <input
              type="tel"
              value={callerNumber}
              onChange={(e) => setCallerNumber(e.target.value)}
              aria-label="Test caller number"
              className="h-8 w-36 rounded-md border border-[#cbd5e1] px-2.5 text-xs font-mono text-[#0f172a] tabular-nums"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#cbd5e1] text-xs font-medium text-[#334155] hover:bg-[#f8fafc]"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              New Call
            </button>
            <button
              type="button"
              onClick={handleEndAndLog}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#182235] hover:bg-[#0f172a] text-white text-xs font-semibold"
            >
              <PhoneOff className="w-3.5 h-3.5" />
              Save to Log
            </button>
          </div>
        </div>

        <div className="px-6 py-2.5 bg-[#f8fafc] border-b border-[#e2e8f0] flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-[#64748b]">
            Detected intent: <strong className="text-[#0f172a] font-semibold">{latestIntent}</strong>
          </span>
          <span className="text-[#64748b]">
            {callEnded ? 'Call ready to wrap up' : 'Powered by server-side Gemini'}
          </span>
        </div>

        <div className="flex-1 p-6 space-y-4 overflow-y-auto bg-[#fafbfc]">
          {turns.map((turn, idx) => (
            <div
              key={`${turn.role}-${idx}`}
              className={`flex ${turn.role === 'caller' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[82%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
                  turn.role === 'caller'
                    ? 'bg-[#182235] text-white'
                    : 'bg-white border border-[#e2e8f0] text-[#0f172a]'
                }`}
              >
                <p className={`text-[11px] mb-1 font-medium ${turn.role === 'caller' ? 'text-slate-300' : 'text-[#64748b]'}`}>
                  {turn.role === 'caller' ? callerName || 'Caller' : agentName || 'Agent'}
                </p>
                <p>{turn.text}</p>
              </div>
            </div>
          ))}
          {loading && (
            <div className="text-xs text-[#64748b]">Agent is formulating a response...</div>
          )}
          {error && (
            <div role="alert" className="text-xs font-medium text-[#b91c1c] bg-[#fef2f2] border border-[#fecaca] rounded-lg px-3.5 py-2.5">
              {error}
            </div>
          )}
          {savedNotice && (
            <div className="text-xs font-medium text-[#15803d]">{savedNotice}</div>
          )}
        </div>

        <form onSubmit={handleSendTurn} className="p-4 border-t border-[#e2e8f0] bg-white flex gap-2">
          <input
            type="text"
            value={callerInput}
            onChange={(e) => setCallerInput(e.target.value)}
            placeholder='Type what the caller says (e.g., "Yes, call me tomorrow at 5 PM")'
            aria-label="Caller utterance"
            className="flex-1 h-10 rounded-lg border border-[#cbd5e1] px-3.5 text-sm text-[#0f172a] focus:border-[#182235] focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || !callerInput.trim()}
            className="inline-flex items-center gap-1.5 px-4 h-10 rounded-lg bg-[#182235] hover:bg-[#0f172a] disabled:opacity-50 text-white text-sm font-semibold whitespace-nowrap shrink-0"
          >
            <Send className="w-4 h-4" />
            Send
          </button>
        </form>
      </section>
      </div>
    </div>
  );
}
