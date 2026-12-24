import { Check, Copy, KeyRound, Play, RefreshCw, Send, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { ApiKeySummary, WebhookConfig, WebhookDelivery } from '../../types/dialbridge';
import { formatDateTime } from '../../utils/format';

interface ApiWebhooksViewProps {
  apiKeys: ApiKeySummary[];
  rateLimitPerMinute: number;
  webhookConfig: WebhookConfig;
  webhookDeliveries: WebhookDelivery[];
  onGenerateKey: (label: string) => Promise<{ rawKey?: string; error?: string }>;
  onRevokeKey: (id: string) => Promise<void>;
  onSaveWebhook: (config: {
    url: string;
    enabled: boolean;
    events: WebhookConfig['events'];
  }) => Promise<string | null>;
  onTestWebhook: () => Promise<string | null>;
}

export function ApiWebhooksView({
  apiKeys,
  rateLimitPerMinute,
  webhookConfig,
  webhookDeliveries,
  onGenerateKey,
  onRevokeKey,
  onSaveWebhook,
  onTestWebhook,
}: ApiWebhooksViewProps) {
  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://dialbridge.ai.studio';

  // Held in React state memory only (never localStorage)
  const [freshRawKey, setFreshRawKey] = useState<string | null>(null);
  const [keyLabel, setKeyLabel] = useState('CRM Integration');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [apiTestResult, setApiTestResult] = useState<string>('');
  const [testingEndpoint, setTestingEndpoint] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);

  const [whUrl, setWhUrl] = useState(webhookConfig.url);
  const [whEnabled, setWhEnabled] = useState(webhookConfig.enabled);
  const [whEvents, setWhEvents] = useState(webhookConfig.events);
  const [whNotice, setWhNotice] = useState('');
  const [whError, setWhError] = useState('');

  const keyPlaceholder = freshRawKey || 'YOUR_API_KEY';

  const endpoints = [
    {
      id: 'place-call',
      method: 'POST',
      path: '/api/v1/calls',
      description: 'Place a voice call (SIM 1 or SIM 2)',
      body: { number: '+919876543210', simSlot: 1 },
      curl: `curl -X POST "${origin}/api/v1/calls" \\
  -H "Authorization: Bearer ${keyPlaceholder}" \\
  -H "Content-Type: application/json" \\
  -d '{"number":"+919876543210","simSlot":1}'`,
    },
    {
      id: 'end-call',
      method: 'POST',
      path: '/api/v1/calls/end',
      description: 'End active call (or POST /api/v1/calls/answer to answer incoming)',
      body: {},
      curl: `curl -X POST "${origin}/api/v1/calls/end" \\
  -H "Authorization: Bearer ${keyPlaceholder}" \\
  -H "Content-Type: application/json"`,
    },
    {
      id: 'send-sms',
      method: 'POST',
      path: '/api/v1/sms',
      description: 'Send single or bulk SMS (up to 100 numbers per request)',
      body: {
        numbers: ['+919876543210'],
        message: 'Hello from DialBridge API',
        simSlot: 1,
      },
      curl: `curl -X POST "${origin}/api/v1/sms" \\
  -H "Authorization: Bearer ${keyPlaceholder}" \\
  -H "Content-Type: application/json" \\
  -d '{"numbers":["+919876543210"],"message":"Hello from DialBridge API","simSlot":1}'`,
    },
    {
      id: 'get-logs',
      method: 'GET',
      path: '/api/v1/logs',
      description: 'Read recent call and SMS logs for your private room',
      body: null,
      curl: `curl -X GET "${origin}/api/v1/logs" \\
  -H "X-API-Key: ${keyPlaceholder}"`,
    },
  ];

  const handleCopy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === id ? null : cur));
      }, 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleGenerate = async () => {
    setGenerating(true);
    setApiTestResult('');
    try {
      const result = await onGenerateKey(keyLabel.trim() || 'External CRM Key');
      if (result.rawKey) {
        setFreshRawKey(result.rawKey);
      } else if (result.error) {
        setApiTestResult(result.error);
      }
    } finally {
      setGenerating(false);
    }
  };

  const handleRunEndpoint = async (ep: (typeof endpoints)[number]) => {
    if (!freshRawKey) {
      setApiTestResult('Generate an API key above first so the browser test can authenticate.');
      return;
    }
    setTestingEndpoint(ep.id);
    setApiTestResult('');
    try {
      const res = await fetch(ep.path, {
        method: ep.method,
        headers: {
          Authorization: `Bearer ${freshRawKey}`,
          'Content-Type': 'application/json',
        },
        body: ep.method === 'POST' ? JSON.stringify(ep.body) : undefined,
      });
      const json = await res.json();
      setApiTestResult(`${ep.method} ${ep.path} -> HTTP ${res.status}\n${JSON.stringify(json, null, 2)}`);
    } catch {
      setApiTestResult(`${ep.method} ${ep.path} -> Network error`);
    } finally {
      setTestingEndpoint(null);
    }
  };

  const handleSaveWebhook = async (e: FormEvent) => {
    e.preventDefault();
    setWhError('');
    setWhNotice('');
    const err = await onSaveWebhook({
      url: whUrl,
      enabled: whEnabled,
      events: whEvents,
    });
    if (err) setWhError(err);
    else setWhNotice('Webhook settings saved.');
  };

  const handleTestWebhook = async () => {
    setWhError('');
    setWhNotice('');
    const err = await onTestWebhook();
    if (err) setWhError(err);
    else setWhNotice('Test webhook request recorded below.');
  };

  return (
    <div className="space-y-6 max-w-[980px]">
      {/* Third-party API key card — exact screenshot flow */}
      <section className="bg-white border border-[#e2e8f0] rounded-xl p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#f1f5f9] text-[#334155] flex items-center justify-center shrink-0">
            <KeyRound className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-[#0f172a]">Third-party API key</h2>
            <p className="text-xs text-[#64748b] mt-0.5 leading-relaxed">
              Authenticate external software with <code className="font-mono">Authorization: Bearer</code>{' '}
              or <code className="font-mono">X-API-Key</code>. Scoped strictly to your private phone room.
            </p>
          </div>
        </div>

        {freshRawKey && (
          <div className="rounded-lg border border-[#bbf7d0] bg-[#f0fdf4] p-4 space-y-2">
            <p className="text-xs font-semibold text-[#166534]">
              Copy your new API key now — only its SHA-256 hash is kept on the server.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <code className="flex-1 min-w-[200px] bg-white border border-[#bbf7d0] rounded-md px-3 py-2 font-mono text-xs text-[#0f172a] break-all">
                {freshRawKey}
              </code>
              <button
                type="button"
                onClick={() => handleCopy(freshRawKey, 'fresh-key')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-[#182235] text-white text-xs font-semibold whitespace-nowrap shrink-0"
              >
                {copiedId === 'fresh-key' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedId === 'fresh-key' ? 'Copied' : 'Copy Key'}
              </button>
            </div>
          </div>
        )}

        {apiKeys.length === 0 ? (
          <div className="rounded-lg bg-[#f8fafc] border border-[#e2e8f0] px-4 py-3 text-xs text-[#64748b]">
            No API key created yet.
          </div>
        ) : (
          <div className="divide-y divide-[#f1f5f9] border border-[#e2e8f0] rounded-lg">
            {apiKeys.map((key) => (
              <div key={key.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-[#0f172a]">{key.label}</p>
                  <p className="text-xs font-mono text-[#64748b] tabular-nums">
                    {key.prefix} · Created {formatDateTime(key.createdAt)}
                    {key.lastUsedAt ? ` · Last used ${formatDateTime(key.lastUsedAt)}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void onRevokeKey(key.id);
                    if (apiKeys.length === 1) setFreshRawKey(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#fecaca] text-[#b91c1c] hover:bg-[#fef2f2] text-xs font-medium"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Revoke
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <input
            type="text"
            value={keyLabel}
            onChange={(e) => setKeyLabel(e.target.value)}
            placeholder="Key label (e.g., HubSpot CRM)"
            aria-label="API key label"
            className="h-9 w-56 rounded-lg border border-[#cbd5e1] px-3 text-xs text-[#0f172a] focus:border-[#182235] focus:outline-none"
          />
          <button
            type="button"
            onClick={handleGenerate}
            disabled={generating}
            className="inline-flex items-center gap-2 px-4 h-9 rounded-lg bg-[#182235] hover:bg-[#0f172a] disabled:opacity-60 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${generating ? 'animate-spin' : ''}`} />
            {apiKeys.length > 0 ? 'Generate Another Key' : 'Generate API Key'}
          </button>
        </div>
      </section>

      {/* REST API Endpoints card — exact screenshot flow */}
      <section className="bg-white border border-[#e2e8f0] rounded-xl p-6 space-y-6">
        <div>
          <h2 className="text-sm font-semibold text-[#0f172a]">REST API endpoints</h2>
          <p className="text-xs text-[#64748b] mt-0.5 tabular-nums">
            Rate limit: {rateLimitPerMinute} requests/minute per IP. Bulk SMS accepts up to
            100 numbers per request.
          </p>
        </div>

        <div className="space-y-5">
          {endpoints.map((ep) => (
            <div key={ep.id} className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2.5 text-xs">
                  <span
                    className={`font-mono font-semibold px-1.5 py-0.5 rounded ${
                      ep.method === 'POST'
                        ? 'bg-[#dcfce7] text-[#166534]'
                        : 'bg-[#e0f2fe] text-[#075985]'
                    }`}
                  >
                    {ep.method}
                  </span>
                  <span className="font-mono font-semibold text-[#0f172a]">{ep.path}</span>
                  <span className="text-[#64748b]">· {ep.description}</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleRunEndpoint(ep)}
                    disabled={testingEndpoint === ep.id}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#cbd5e1] bg-white hover:bg-[#f8fafc] text-xs font-medium text-[#0f172a]"
                  >
                    <Play className="w-3 h-3" />
                    {testingEndpoint === ep.id ? 'Testing...' : 'Test'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopy(ep.curl, ep.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#cbd5e1] bg-white hover:bg-[#f8fafc] text-xs font-medium text-[#0f172a]"
                  >
                    {copiedId === ep.id ? <Check className="w-3 h-3 text-[#15803d]" /> : <Copy className="w-3 h-3" />}
                    {copiedId === ep.id ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>
              <pre className="rounded-lg bg-[#0f172a] text-[#e2e8f0] p-4 font-mono text-xs overflow-x-auto leading-relaxed">
                <code>{ep.curl}</code>
              </pre>
            </div>
          ))}
        </div>

        {apiTestResult && (
          <div className="space-y-1.5 pt-2 border-t border-[#e2e8f0]">
            <p className="text-xs font-semibold text-[#334155]">Live API test response</p>
            <pre className="rounded-lg bg-[#f8fafc] border border-[#e2e8f0] text-[#0f172a] p-3.5 font-mono text-xs overflow-x-auto">
              {apiTestResult}
            </pre>
          </div>
        )}
      </section>

      {/* Outgoing Webhooks */}
      <section className="bg-white border border-[#e2e8f0] rounded-xl p-6 space-y-5">
        <div>
          <h2 className="text-sm font-semibold text-[#0f172a]">Outgoing Webhooks</h2>
          <p className="text-xs text-[#64748b] mt-0.5">
            Receive JSON POST events whenever calls start, finish, record DTMF presses, or
            incoming SMS messages arrive. Public http/https endpoints only.
          </p>
        </div>

        <form onSubmit={handleSaveWebhook} className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="url"
              value={whUrl}
              onChange={(e) => setWhUrl(e.target.value)}
              placeholder="https://crm.yourcompany.com/webhooks/dialbridge"
              aria-label="Webhook destination URL"
              className="flex-1 h-10 rounded-lg border border-[#cbd5e1] px-3.5 font-mono text-xs text-[#0f172a] focus:border-[#182235] focus:outline-none"
            />
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#334155] shrink-0">
              <input
                type="checkbox"
                checked={whEnabled}
                onChange={(e) => setWhEnabled(e.target.checked)}
                className="rounded border-[#cbd5e1]"
              />
              Enabled
            </label>
          </div>

          <div className="flex flex-wrap gap-5 text-xs text-[#334155]">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={whEvents.callStarted}
                onChange={(e) => setWhEvents((prev) => ({ ...prev, callStarted: e.target.checked }))}
              />
              call.started
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={whEvents.callEnded}
                onChange={(e) => setWhEvents((prev) => ({ ...prev, callEnded: e.target.checked }))}
              />
              call.ended
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={whEvents.dtmfPressed}
                onChange={(e) => setWhEvents((prev) => ({ ...prev, dtmfPressed: e.target.checked }))}
              />
              dtmf.pressed
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={whEvents.smsReceived}
                onChange={(e) => setWhEvents((prev) => ({ ...prev, smsReceived: e.target.checked }))}
              />
              sms.received
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[#182235] hover:bg-[#0f172a] text-white text-xs font-semibold"
            >
              Save Webhook
            </button>
            <button
              type="button"
              onClick={handleTestWebhook}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#cbd5e1] bg-white hover:bg-[#f8fafc] text-xs font-medium text-[#0f172a]"
            >
              <Send className="w-3.5 h-3.5" />
              Send Test Event
            </button>
          </div>

          {whError && <p role="alert" className="text-xs font-medium text-[#b91c1c]">{whError}</p>}
          {whNotice && <p className="text-xs font-medium text-[#15803d]">{whNotice}</p>}
        </form>

        {webhookDeliveries.length > 0 && (
          <div className="pt-4 border-t border-[#e2e8f0]">
            <p className="text-xs font-semibold text-[#334155] mb-2">Recent Deliveries</p>
            <div className="divide-y divide-[#f1f5f9] text-xs">
              {webhookDeliveries.slice(0, 8).map((d) => (
                <div key={d.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[#0f172a]">{d.event}</span>
                  <span className={d.ok ? 'text-[#15803d] font-medium' : 'text-[#b91c1c] font-medium'}>
                    {d.ok ? `OK (${d.statusCode})` : d.message}
                  </span>
                  <span className="text-[#64748b] tabular-nums">{formatDateTime(d.timestamp)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
