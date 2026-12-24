import { ArrowRight, KeyRound, Server, Smartphone, Sparkles, Webhook } from 'lucide-react';

export function ArchitectureView() {
  return (
    <div className="space-y-6 max-w-[1040px]">
      <section className="bg-white border border-[#e2e8f0] rounded-xl p-6 md:p-8 space-y-6">
        <div>
          <h2 className="text-base font-semibold text-[#0f172a]">Private Phone Room Topology</h2>
          <p className="text-xs text-[#64748b] mt-1 leading-relaxed">
            Every browser console, external REST integration, and paired Android device
            connects inside one isolated room backed by Server-Sent Events and authenticated
            REST endpoints.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-5 gap-3 items-stretch">
          <div className="border border-[#e2e8f0] bg-[#f8fafc] rounded-lg p-4 space-y-2">
            <KeyRound className="w-5 h-5 text-[#182235]" />
            <h3 className="text-xs font-semibold text-[#0f172a]">External CRM / Desk</h3>
            <p className="text-[11px] text-[#64748b] leading-relaxed">
              REST API calls with Bearer or X-API-Key headers, plus this browser console.
            </p>
          </div>

          <div className="hidden md:flex items-center justify-center text-[#94a3b8]">
            <ArrowRight className="w-5 h-5" />
          </div>

          <div className="border border-[#182235] bg-[#182235] text-white rounded-lg p-4 space-y-2">
            <Server className="w-5 h-5 text-white" />
            <h3 className="text-xs font-semibold">DialBridge Room Server</h3>
            <p className="text-[11px] text-slate-300 leading-relaxed">
              Express REST v1, SHA-256 API keys, 60 req/min IP limiter, SSE live sync, and
              DND filtering.
            </p>
          </div>

          <div className="hidden md:flex items-center justify-center text-[#94a3b8]">
            <ArrowRight className="w-5 h-5" />
          </div>

          <div className="border border-[#e2e8f0] bg-[#f8fafc] rounded-lg p-4 space-y-2">
            <Smartphone className="w-5 h-5 text-[#182235]" />
            <h3 className="text-xs font-semibold text-[#0f172a]">Android SIM Companion</h3>
            <p className="text-[11px] text-[#64748b] leading-relaxed">
              Executes cellular voice calls and SMS through SIM 1 or SIM 2 on your existing
              plan.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4 border-t border-[#e2e8f0]">
          <div className="flex items-start gap-3">
            <Sparkles className="w-4 h-4 text-[#182235] mt-0.5 shrink-0" />
            <div>
              <h3 className="text-xs font-semibold text-[#0f172a]">
                AI Voice Agent (Server-Side Gemini)
              </h3>
              <p className="text-xs text-[#64748b] mt-0.5 leading-relaxed">
                Caller utterances post to <code className="font-mono">/api/ai-agent/reply</code>,
                which returns structured JSON replies, intent labels, and wrap-up signals
                without exposing model keys to the browser.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <Webhook className="w-4 h-4 text-[#182235] mt-0.5 shrink-0" />
            <div>
              <h3 className="text-xs font-semibold text-[#0f172a]">
                Outgoing Webhook Dispatcher
              </h3>
              <p className="text-xs text-[#64748b] mt-0.5 leading-relaxed">
                Validates destination URLs against localhost and private IP ranges before
                emitting <code className="font-mono">call.started</code>,{' '}
                <code className="font-mono">call.ended</code>,{' '}
                <code className="font-mono">dtmf.pressed</code>, and{' '}
                <code className="font-mono">sms.received</code>.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
