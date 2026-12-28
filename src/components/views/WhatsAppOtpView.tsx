import {
  Check,
  CheckCheck,
  Copy,
  KeyRound,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import type {
  WaOtpApp,
  WaOtpOverview,
  WaOtpStyle,
  WaProvider,
  WaSenderSummary,
} from '../../types/dialbridge';

interface WhatsAppOtpViewProps {
  authFetch: (input: string, init?: RequestInit) => Promise<Response>;
}

type SubTab = 'senders' | 'apps' | 'test' | 'logs' | 'docs';
type CodeLang = 'curl' | 'js' | 'node' | 'python';

function renderInlineFormatting(text: string, keyPrefix: string): ReactNode[] {
  const pattern = /(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~)/g;
  const parts = text.split(pattern);
  return parts.map((part, idx) => {
    const k = `${keyPrefix}-${idx}`;
    if (part.length > 2 && part.startsWith('*') && part.endsWith('*')) {
      return (
        <strong key={k} className="font-semibold text-[#111b21]">
          {part.slice(1, -1)}
        </strong>
      );
    }
    if (part.length > 2 && part.startsWith('_') && part.endsWith('_')) {
      return (
        <em key={k} className="italic">
          {part.slice(1, -1)}
        </em>
      );
    }
    if (part.length > 2 && part.startsWith('~') && part.endsWith('~')) {
      return (
        <span key={k} className="line-through">
          {part.slice(1, -1)}
        </span>
      );
    }
    return <span key={k}>{part}</span>;
  });
}

function formatPreviewOtp(otpLength: 4 | 6 | 8, style: WaOtpStyle, bold: boolean): string {
  const sample = otpLength === 4 ? '4829' : otpLength === 8 ? '48291736' : '482917';
  let formatted = sample;
  if (style === 'spaced_grouped') {
    if (sample.length === 6) {
      formatted = `${sample.slice(0, 3).split('').join(' ')}  ${sample.slice(3).split('').join(' ')}`;
    } else if (sample.length === 4) {
      formatted = `${sample.slice(0, 2).split('').join(' ')}  ${sample.slice(2).split('').join(' ')}`;
    } else {
      formatted = `${sample.slice(0, 4).split('').join(' ')}  ${sample.slice(4).split('').join(' ')}`;
    }
  } else if (style === 'spaced') {
    formatted = sample.split('').join(' ');
  }
  return bold ? `*${formatted}*` : formatted;
}

function WhatsAppPreview({
  appName,
  template,
  otpLength,
  otpStyle,
  boldOtp,
  ttlSeconds,
  renderedText,
}: {
  appName: string;
  template: string;
  otpLength: 4 | 6 | 8;
  otpStyle: WaOtpStyle;
  boldOtp: boolean;
  ttlSeconds: number;
  renderedText?: string;
}) {
  const text = useMemo(() => {
    if (renderedText) return renderedText;
    const expiryMin = Math.max(1, Math.round(ttlSeconds / 60));
    const sampleOtp = formatPreviewOtp(otpLength, otpStyle, boldOtp);
    return (template || '')
      .replaceAll('{{appName}}', appName || 'Your App')
      .replaceAll('{{otp}}', sampleOtp)
      .replaceAll('{{expiry}}', String(expiryMin));
  }, [appName, boldOtp, otpLength, otpStyle, renderedText, template, ttlSeconds]);

  const lines = text.split('\n');

  return (
    <div className="rounded-xl border border-[#e2e8f0] overflow-hidden bg-[#efeae2]">
      <div className="bg-[#075e54] px-4 py-2.5 flex items-center gap-2.5 text-white">
        <div className="w-7 h-7 rounded-full bg-white/20 flex items-center justify-center text-xs font-semibold shrink-0">
          {(appName || 'D').slice(0, 1).toUpperCase()}
        </div>
        <div className="min-w-0">
          <p className="text-xs font-semibold truncate">{appName || 'DialBridge OTP'}</p>
          <p className="text-[11px] text-emerald-100/90 truncate">WhatsApp verification message</p>
        </div>
      </div>

      <div className="p-4">
        <div className="max-w-[92%] rounded-lg rounded-tl-none bg-white px-3.5 py-2.5 shadow-sm border border-[#e2e8f0]/60 space-y-0.5 text-[13px] leading-relaxed text-[#111b21] break-words">
          {lines.map((line, idx) => (
            <p key={idx} className={line.trim() === '' ? 'h-2.5' : ''}>
              {renderInlineFormatting(line, `wa-${idx}`)}
            </p>
          ))}
          <div className="pt-1 flex items-center justify-end gap-1 text-[10px] text-[#667781] tabular-nums">
            <span>Just now</span>
            <CheckCheck className="w-3.5 h-3.5 text-[#53bdeb]" aria-hidden="true" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function WhatsAppOtpView({ authFetch }: WhatsAppOtpViewProps) {
  const [overview, setOverview] = useState<WaOtpOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [tab, setTab] = useState<SubTab>('senders');
  const [selectedAppId, setSelectedAppId] = useState<string>('');

  // Dual provider & Baileys 8-digit pairing state
  const [switchingProvider, setSwitchingProvider] = useState(false);
  const [pairLabel, setPairLabel] = useState('Primary WhatsApp');
  const [pairPhone, setPairPhone] = useState('');
  const [pairingBusy, setPairingBusy] = useState(false);
  const [activePairingCode, setActivePairingCode] = useState<string | null>(null);
  const [activePairingPhone, setActivePairingPhone] = useState('');

  // Create app state
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newSlug, setNewSlug] = useState('');
  const [newOtpLength, setNewOtpLength] = useState<4 | 6 | 8>(6);

  // Edit selected app draft
  const [draftName, setDraftName] = useState('');
  const [draftTemplate, setDraftTemplate] = useState('');
  const [draftOtpLength, setDraftOtpLength] = useState<4 | 6 | 8>(6);
  const [draftOtpStyle, setDraftOtpStyle] = useState<WaOtpStyle>('spaced_grouped');
  const [draftBoldOtp, setDraftBoldOtp] = useState(true);
  const [draftSpintax, setDraftSpintax] = useState(false);
  const [draftTtlMin, setDraftTtlMin] = useState(5);
  const [saving, setSaving] = useState(false);

  // One-time raw API key reveal
  const [newKeyLabel, setNewKeyLabel] = useState('Production server');
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Test console
  const [testPhone, setTestPhone] = useState('+919876543210');
  const [testOtpInput, setTestOtpInput] = useState('');
  const [testSending, setTestSending] = useState(false);
  const [testVerifying, setTestVerifying] = useState(false);
  const [testPreviewText, setTestPreviewText] = useState('');
  const [sandboxOtp, setSandboxOtp] = useState('');
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  // Docs
  const [codeLang, setCodeLang] = useState<CodeLang>('curl');

  const fetchOverview = useCallback(async () => {
    setError('');
    try {
      const res = await authFetch('/api/wa-otp/overview');
      const data = (await res.json()) as WaOtpOverview & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Could not load WhatsApp OTP workspace.');
      }
      setOverview(data);
      setSelectedAppId((prev) => {
        if (prev && data.apps.some((a) => a.id === prev)) return prev;
        return data.apps[0]?.id ?? '';
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load WhatsApp OTP data.');
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    void fetchOverview();
  }, [fetchOverview]);

  // Poll sender status automatically while pairing or connecting
  useEffect(() => {
    const hasPending = overview?.senders.some(
      (s) => s.status === 'pairing' || s.status === 'connecting',
    );
    if (!hasPending) return;
    const timer = window.setInterval(() => {
      void (async () => {
        try {
          const res = await authFetch('/api/wa-otp/senders');
          if (!res.ok) return;
          const data = (await res.json()) as { senders?: WaSenderSummary[] };
          if (data.senders) {
            setOverview((prev) => (prev ? { ...prev, senders: data.senders! } : prev));
            const justConnected = data.senders.find(
              (s) => s.status === 'connected' && s.phone === activePairingPhone.replace(/\D/g, ''),
            );
            if (justConnected && activePairingCode) {
              setActivePairingCode(null);
              setNotice(`WhatsApp +${justConnected.phone} connected via 8-digit pairing.`);
            }
          }
        } catch {
          // Ignore transient poll errors
        }
      })();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [activePairingCode, activePairingPhone, authFetch, overview?.senders]);

  const handleSwitchProvider = async (nextProvider: WaProvider) => {
    setSwitchingProvider(true);
    setError('');
    setNotice('');
    try {
      const res = await authFetch('/api/wa-otp/provider', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: nextProvider }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not switch provider.');
      setOverview((prev) => (prev ? { ...prev, provider: data.provider as WaProvider } : prev));
      setNotice(
        nextProvider === 'baileys'
          ? 'Switched to Baileys (linked WhatsApp sender).'
          : nextProvider === 'meta'
            ? 'Switched to Official Meta Cloud API.'
            : 'Switched to Sandbox Simulator mode.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to switch provider.');
    } finally {
      setSwitchingProvider(false);
    }
  };

  const handleStartPairing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pairPhone.trim()) return;
    setPairingBusy(true);
    setError('');
    setNotice('');
    setActivePairingCode(null);
    try {
      const res = await authFetch('/api/wa-otp/senders/pair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: pairLabel.trim() || 'Primary WhatsApp',
          phone: pairPhone.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not generate 8-digit pairing code.');
      setActivePairingCode(data.pairingCode || null);
      setActivePairingPhone(pairPhone.trim());
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              provider: 'baileys',
              senders: (data.senders as WaSenderSummary[]) ?? prev.senders,
            }
          : prev,
      );
      setNotice('8-digit pairing code generated. Enter it in WhatsApp → Linked Devices.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Pairing request failed.');
    } finally {
      setPairingBusy(false);
    }
  };

  const handleReconnectSender = async (senderId: string) => {
    setError('');
    setNotice('');
    try {
      const res = await authFetch(`/api/wa-otp/senders/${encodeURIComponent(senderId)}/reconnect`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not reconnect sender.');
      if (data.senders) {
        setOverview((prev) => (prev ? { ...prev, senders: data.senders as WaSenderSummary[] } : prev));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reconnect failed.');
    }
  };

  const handleRemoveSender = async (senderId: string) => {
    setError('');
    setNotice('');
    try {
      const res = await authFetch(`/api/wa-otp/senders/${encodeURIComponent(senderId)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not unlink sender.');
      setActivePairingCode(null);
      if (data.senders) {
        setOverview((prev) => (prev ? { ...prev, senders: data.senders as WaSenderSummary[] } : prev));
      }
      setNotice('WhatsApp sender disconnected and unlinked.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unlink failed.');
    }
  };

  const selectedApp: WaOtpApp | null = useMemo(
    () => overview?.apps.find((a) => a.id === selectedAppId) ?? overview?.apps[0] ?? null,
    [overview, selectedAppId],
  );

  useEffect(() => {
    if (!selectedApp) return;
    setDraftName(selectedApp.name);
    setDraftTemplate(selectedApp.template);
    setDraftOtpLength(selectedApp.otpLength);
    setDraftOtpStyle(selectedApp.otpStyle);
    setDraftBoldOtp(selectedApp.boldOtp);
    setDraftSpintax(selectedApp.spintaxEnabled);
    setDraftTtlMin(Math.max(1, Math.round(selectedApp.ttlSeconds / 60)));
  }, [selectedApp]);

  const copyText = async (value: string, id: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      setError('Clipboard copy failed.');
    }
  };

  const handleCreateApp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    setError('');
    setNotice('');
    try {
      const res = await authFetch('/api/wa-otp/apps', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newName.trim(),
          slug: newSlug.trim() || undefined,
          otpLength: newOtpLength,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not create app.');
      setRevealedKey(data.rawKey ?? null);
      setNewName('');
      setNewSlug('');
      setSelectedAppId(data.app.id);
      setNotice(`Created "${data.app.name}" and generated its first API key.`);
      await fetchOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create app.');
    } finally {
      setCreating(false);
    }
  };

  const handleSaveApp = async () => {
    if (!selectedApp) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const res = await authFetch(`/api/wa-otp/apps/${encodeURIComponent(selectedApp.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: draftName.trim(),
          template: draftTemplate,
          otpLength: draftOtpLength,
          otpStyle: draftOtpStyle,
          boldOtp: draftBoldOtp,
          spintaxEnabled: draftSpintax,
          ttlSeconds: draftTtlMin * 60,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save template settings.');
      setNotice(`Saved settings for "${data.app.name}".`);
      await fetchOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save app.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteApp = async (app: WaOtpApp) => {
    setError('');
    setNotice('');
    try {
      const res = await authFetch(`/api/wa-otp/apps/${encodeURIComponent(app.id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to delete app.');
      }
      setNotice(`Deleted "${app.name}".`);
      setRevealedKey(null);
      await fetchOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete app.');
    }
  };

  const handleCreateKey = async () => {
    if (!selectedApp) return;
    setError('');
    setNotice('');
    try {
      const res = await authFetch(`/api/wa-otp/apps/${encodeURIComponent(selectedApp.id)}/keys`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: newKeyLabel.trim() || 'API key' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate API key.');
      setRevealedKey(data.rawKey);
      setNotice('New API key created. Copy it now — it will not be shown again.');
      await fetchOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create API key.');
    }
  };

  const handleRevokeKey = async (keyId: string) => {
    if (!selectedApp) return;
    setError('');
    try {
      const res = await authFetch(
        `/api/wa-otp/apps/${encodeURIComponent(selectedApp.id)}/keys/${encodeURIComponent(keyId)}`,
        { method: 'DELETE' },
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to revoke key.');
      }
      await fetchOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not revoke API key.');
    }
  };

  const handleTestSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedApp) return;
    setTestSending(true);
    setTestResult(null);
    setSandboxOtp('');
    setError('');
    try {
      const res = await authFetch('/api/wa-otp/test/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appId: selectedApp.id, phone: testPhone }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTestResult({ ok: false, text: data.error || 'Failed to send test OTP.' });
      } else {
        setTestPreviewText(data.previewText || '');
        if (data.sandboxOtp) {
          setSandboxOtp(data.sandboxOtp);
          setTestOtpInput(data.sandboxOtp);
        }
        setTestResult({
          ok: true,
          text:
            data.provider === 'meta'
              ? `OTP sent to ${data.phone} via Meta Cloud API.`
              : `Simulated OTP sent to ${data.phone} (Sandbox mode).`,
        });
      }
      await fetchOverview();
    } catch (err) {
      setTestResult({ ok: false, text: err instanceof Error ? err.message : 'Network error.' });
    } finally {
      setTestSending(false);
    }
  };

  const handleTestVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedApp) return;
    setTestVerifying(true);
    setTestResult(null);
    try {
      const res = await authFetch('/api/wa-otp/test/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appId: selectedApp.id, phone: testPhone, otp: testOtpInput }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTestResult({
          ok: false,
          text: data.error || 'Verification failed.',
        });
      } else {
        setSandboxOtp('');
        setTestResult({ ok: true, text: `Verified OTP for ${data.phone}. Challenge cleared.` });
      }
      await fetchOverview();
    } catch (err) {
      setTestResult({ ok: false, text: err instanceof Error ? err.message : 'Network error.' });
    } finally {
      setTestVerifying(false);
    }
  };

  const baseUrl =
    typeof window !== 'undefined' ? window.location.origin : 'https://dialbridge.ai.studio';
  const activeSlug = selectedApp?.slug || 'dialbridge-auth';

  const codeSnippets: Record<CodeLang, string> = useMemo(
    () => ({
      curl: `# Send OTP
curl -X POST "${baseUrl}/api/v1/apps/${activeSlug}/send-otp" \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: YOUR_WA_LIVE_KEY" \\
  -d '{"phone": "919876543210"}'

# Verify OTP
curl -X POST "${baseUrl}/api/v1/apps/${activeSlug}/verify-otp" \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: YOUR_WA_LIVE_KEY" \\
  -d '{"phone": "919876543210", "otp": "123456"}'`,
      js: `// Send OTP
const sendRes = await fetch("${baseUrl}/api/v1/apps/${activeSlug}/send-otp", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "x-api-key": process.env.WA_OTP_KEY,
  },
  body: JSON.stringify({ phone: "919876543210" }),
});
console.log(await sendRes.json());

// Verify OTP
const verifyRes = await fetch("${baseUrl}/api/v1/apps/${activeSlug}/verify-otp", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "x-api-key": process.env.WA_OTP_KEY,
  },
  body: JSON.stringify({ phone: "919876543210", otp: "123456" }),
});
console.log(await verifyRes.json());`,
      node: `const API_BASE = "${baseUrl}/api/v1/apps/${activeSlug}";
const API_KEY = process.env.WA_OTP_KEY;

export async function sendOtp(phone) {
  const res = await fetch(\`\${API_BASE}/send-otp\`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": API_KEY },
    body: JSON.stringify({ phone }),
  });
  return res.json();
}

export async function verifyOtp(phone, otp) {
  const res = await fetch(\`\${API_BASE}/verify-otp\`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": API_KEY },
    body: JSON.stringify({ phone, otp }),
  });
  return res.json();
}`,
      python: `import os, requests

BASE = "${baseUrl}/api/v1/apps/${activeSlug}"
HEADERS = {
    "Content-Type": "application/json",
    "x-api-key": os.environ["WA_OTP_KEY"],
}

send = requests.post(f"{BASE}/send-otp", headers=HEADERS, json={"phone": "919876543210"})
print(send.json())

verify = requests.post(f"{BASE}/verify-otp", headers=HEADERS, json={"phone": "919876543210", "otp": "123456"})
print(verify.json())`,
    }),
    [activeSlug, baseUrl],
  );

  const totals = useMemo(() => {
    const apps = overview?.apps ?? [];
    return apps.reduce(
      (acc, app) => {
        acc.sent += app.stats.sent;
        acc.verified += app.stats.verified;
        acc.failed += app.stats.failed;
        return acc;
      },
      { sent: 0, verified: 0, failed: 0 },
    );
  }, [overview]);

  if (loading && !overview) {
    return (
      <div className="space-y-4">
        <div className="h-24 bg-white border border-[#e2e8f0] rounded-xl animate-pulse" />
        <div className="h-72 bg-white border border-[#e2e8f0] rounded-xl animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Provider status & summary bar */}
      <div className="bg-white border border-[#e2e8f0] rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck
              className={`w-4 h-4 shrink-0 ${
                overview?.provider === 'meta' ? 'text-[#15803d]' : 'text-[#0f172a]'
              }`}
              aria-hidden="true"
            />
            <h2 className="text-sm font-semibold text-[#0f172a]">
              {overview?.provider === 'meta'
                ? `Official Meta Cloud API Active (${overview.templateName})`
                : overview?.provider === 'baileys'
                  ? `Baileys Linked WhatsApp Active (${overview.senders.filter((s) => s.status === 'connected').length} connected)`
                  : 'Sandbox Mode Active — Safe OTP Testing'}
            </h2>
          </div>
          <p className="text-xs text-[#64748b] max-w-2xl">
            {overview?.provider === 'meta'
              ? `Live WhatsApp OTPs deliver through Meta Cloud API (${overview.templateLang}) with ${overview.settings.cooldownSeconds}s cooldown and ${overview.settings.maxAttempts} max verification attempts.`
              : overview?.provider === 'baileys'
                ? 'OTPs deliver directly from your linked WhatsApp number(s) using 8-digit pairing auth with automatic queue pacing.'
                : 'OTPs are simulated safely inside this workspace. Link a WhatsApp sender with an 8-digit code or switch to Meta Cloud API.'}
          </p>
        </div>

        <div className="flex items-center gap-6 shrink-0">
          <div>
            <p className="text-lg font-semibold text-[#0f172a] tabular-nums">{totals.sent}</p>
            <p className="text-[11px] text-[#64748b]">Sent</p>
          </div>
          <div>
            <p className="text-lg font-semibold text-[#15803d] tabular-nums">{totals.verified}</p>
            <p className="text-[11px] text-[#64748b]">Verified</p>
          </div>
          <div>
            <p className="text-lg font-semibold text-[#b91c1c] tabular-nums">{totals.failed}</p>
            <p className="text-[11px] text-[#64748b]">Failed</p>
          </div>
          <button
            type="button"
            onClick={() => void fetchOverview()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#cbd5e1] text-xs font-semibold text-[#0f172a] hover:bg-[#f8fafc] whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-[#fef2f2] border border-[#fecaca] rounded-lg px-4 py-3 text-xs font-medium text-[#b91c1c]">
          {error}
        </div>
      )}
      {notice && (
        <div className="bg-[#f0fdf4] border border-[#bbf7d0] rounded-lg px-4 py-3 text-xs font-medium text-[#15803d]">
          {notice}
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#e2e8f0] pb-3">
        {(
          [
            {
              id: 'senders',
              label: `Pairing & Provider (${overview?.senders.filter((s) => s.status === 'connected').length ?? 0})`,
            },
            { id: 'apps', label: 'Apps & Templates' },
            { id: 'test', label: 'Test Console' },
            { id: 'logs', label: `Activity Logs (${overview?.logs.length ?? 0})` },
            { id: 'docs', label: 'API Docs' },
          ] as Array<{ id: SubTab; label: string }>
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              tab === item.id
                ? 'bg-[#182235] text-white'
                : 'text-[#475569] hover:bg-white hover:text-[#0f172a]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Pairing & Dual Provider */}
      {tab === 'senders' && (
        <div className="space-y-6">
          {/* Dual Provider Switcher */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {(
              [
                {
                  id: 'baileys' as WaProvider,
                  title: 'Baileys (8-Digit Pairing)',
                  desc: 'Link your own WhatsApp number directly with an 8-digit code. No QR scan or Meta approval needed.',
                },
                {
                  id: 'meta' as WaProvider,
                  title: 'Official Meta Cloud API',
                  desc: overview?.metaConfigured
                    ? `Configured via Settings → Secrets (${overview.templateName}). Best for production delivery.`
                    : 'Set WHATSAPP_PHONE_NUMBER_ID & WHATSAPP_ACCESS_TOKEN in Settings → Secrets to enable.',
                },
                {
                  id: 'sandbox' as WaProvider,
                  title: 'Sandbox Simulator',
                  desc: 'Test templates, API keys, cooldowns, and OTP verification locally without sending real messages.',
                },
              ]
            ).map((option) => {
              const isSelected = overview?.provider === option.id;
              const disabledMeta = option.id === 'meta' && !overview?.metaConfigured;
              return (
                <button
                  key={option.id}
                  type="button"
                  disabled={switchingProvider || disabledMeta}
                  onClick={() => void handleSwitchProvider(option.id)}
                  className={`text-left rounded-xl border p-4 transition-colors disabled:opacity-60 ${
                    isSelected
                      ? 'bg-[#182235] border-[#182235] text-white'
                      : 'bg-white border-[#e2e8f0] hover:border-[#cbd5e1] text-[#0f172a]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold">{option.title}</span>
                    <span
                      className={`text-[11px] font-medium ${
                        isSelected ? 'text-emerald-300' : 'text-[#64748b]'
                      }`}
                    >
                      {isSelected ? 'Active' : disabledMeta ? 'Secrets needed' : 'Select'}
                    </span>
                  </div>
                  <p
                    className={`text-xs mt-1.5 leading-relaxed ${
                      isSelected ? 'text-slate-200' : 'text-[#64748b]'
                    }`}
                  >
                    {option.desc}
                  </p>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* 8-Digit Pairing Auth Card */}
            <form
              onSubmit={(e) => void handleStartPairing(e)}
              className="lg:col-span-5 bg-white border border-[#e2e8f0] rounded-xl p-5 space-y-4"
            >
              <div className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-[#0f172a]" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-[#0f172a]">
                  8-Digit Pairing Auth (No QR Scan)
                </h3>
              </div>
              <p className="text-xs text-[#64748b] leading-relaxed">
                Enter your WhatsApp number with country code to generate an 8-digit code and link
                it right from your phone.
              </p>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#334155]" htmlFor="wa-pair-label">
                  Sender label
                </label>
                <input
                  id="wa-pair-label"
                  type="text"
                  value={pairLabel}
                  onChange={(e) => setPairLabel(e.target.value)}
                  placeholder="Primary WhatsApp"
                  className="w-full px-3 py-2 rounded-lg border border-[#cbd5e1] text-sm focus:outline-none focus:border-[#182235]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#334155]" htmlFor="wa-pair-phone">
                  WhatsApp phone number
                </label>
                <input
                  id="wa-pair-phone"
                  type="text"
                  required
                  value={pairPhone}
                  onChange={(e) => setPairPhone(e.target.value)}
                  placeholder="919876543210"
                  className="w-full px-3 py-2 rounded-lg border border-[#cbd5e1] text-sm font-mono tabular-nums focus:outline-none focus:border-[#182235]"
                />
              </div>

              <button
                type="submit"
                disabled={pairingBusy || !pairPhone.trim()}
                className="w-full px-4 py-2.5 rounded-lg bg-[#182235] hover:bg-[#0f172a] disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap"
              >
                {pairingBusy ? 'Requesting 8-digit code...' : 'Generate 8-Digit Pairing Code'}
              </button>

              {activePairingCode && (
                <div className="rounded-xl border border-[#cbd5e1] bg-[#f8fafc] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#0f172a]">
                      Enter this code in WhatsApp
                    </span>
                    <button
                      type="button"
                      onClick={() => void copyText(activePairingCode.replace('-', ''), 'pair-code')}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#0f172a] hover:underline"
                    >
                      {copiedId === 'pair-code' ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#15803d]" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" /> Copy
                        </>
                      )}
                    </button>
                  </div>
                  <div className="text-center font-mono text-3xl font-bold tracking-[0.2em] text-[#0f172a] bg-white border border-[#e2e8f0] rounded-lg py-3 tabular-nums">
                    {activePairingCode}
                  </div>
                  <ol className="text-[11px] text-[#475569] space-y-1 list-decimal list-inside">
                    <li>Open WhatsApp on your phone.</li>
                    <li>Tap Settings → Linked Devices → Link a device.</li>
                    <li>Choose Link with phone number instead and enter the 8-digit code.</li>
                  </ol>
                </div>
              )}

              <p className="text-[11px] text-[#64748b] leading-relaxed">
                Note: On Cloud Run restarts or scale-to-zero, Baileys session files may reset and
                need re-pairing. Use Official Meta Cloud API for permanent production delivery.
              </p>
            </form>

            {/* Linked Senders List */}
            <div className="lg:col-span-7 bg-white border border-[#e2e8f0] rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#0f172a]">Linked WhatsApp Senders</h3>
                <span className="text-xs text-[#64748b] tabular-nums">
                  {overview?.senders.length ?? 0} / 3 slots
                </span>
              </div>

              {overview?.senders.length ? (
                <div className="divide-y divide-[#f1f5f9]">
                  {overview.senders.map((sender) => (
                    <div
                      key={sender.id}
                      className="py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2.5">
                          <span className="text-sm font-semibold text-[#0f172a] truncate">
                            {sender.label}
                          </span>
                          <span
                            className={`text-xs font-semibold capitalize ${
                              sender.status === 'connected'
                                ? 'text-[#15803d]'
                                : sender.status === 'pairing' || sender.status === 'connecting'
                                  ? 'text-[#b45309]'
                                  : 'text-[#b91c1c]'
                            }`}
                          >
                            {sender.status.replaceAll('_', ' ')}
                          </span>
                        </div>
                        <p className="text-xs font-mono text-[#64748b] tabular-nums">
                          +{sender.phone} · {sender.sentCount} OTPs sent
                          {sender.pairingCode ? ` · Code: ${sender.pairingCode}` : ''}
                        </p>
                        {sender.lastError && (
                          <p className="text-[11px] text-[#b91c1c] break-words">{sender.lastError}</p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {sender.status !== 'connected' && (
                          <button
                            type="button"
                            onClick={() => void handleReconnectSender(sender.id)}
                            className="px-3 py-1.5 rounded-lg border border-[#cbd5e1] text-xs font-semibold text-[#0f172a] hover:bg-[#f8fafc] whitespace-nowrap"
                          >
                            Reconnect
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleRemoveSender(sender.id)}
                          className="px-3 py-1.5 rounded-lg border border-[#e2e8f0] text-xs font-semibold text-[#b91c1c] hover:bg-[#fef2f2] whitespace-nowrap"
                        >
                          Unlink
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="py-12 text-center space-y-1.5">
                  <p className="text-sm font-medium text-[#0f172a]">No WhatsApp sender linked yet</p>
                  <p className="text-xs text-[#64748b]">
                    Use the 8-digit pairing form on the left to link your WhatsApp number without a
                    QR scan.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Apps & Templates */}
      {tab === 'apps' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          {/* Left column: apps list + create */}
          <div className="xl:col-span-4 space-y-5">
            <div className="bg-white border border-[#e2e8f0] rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#0f172a]">OTP Apps</h3>
                <span className="text-xs text-[#64748b] tabular-nums">
                  {overview?.apps.length ?? 0} total
                </span>
              </div>

              <div className="space-y-2">
                {overview?.apps.map((app) => {
                  const isSelected = app.id === selectedApp?.id;
                  return (
                    <button
                      key={app.id}
                      type="button"
                      onClick={() => {
                        setSelectedAppId(app.id);
                        setRevealedKey(null);
                      }}
                      className={`w-full text-left px-3.5 py-3 rounded-lg border transition-colors ${
                        isSelected
                          ? 'border-[#182235] bg-[#f8fafc]'
                          : 'border-[#e2e8f0] bg-white hover:bg-[#f8fafc]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[#0f172a] truncate">
                          {app.name}
                        </span>
                        <span className="text-[11px] font-mono text-[#64748b] shrink-0">
                          {app.otpLength} digits
                        </span>
                      </div>
                      <p className="text-xs font-mono text-[#64748b] truncate mt-0.5">
                        /api/v1/apps/{app.slug}
                      </p>
                      <p className="text-[11px] text-[#64748b] mt-1 tabular-nums">
                        {app.stats.sent} sent · {app.stats.verified} verified · {app.apiKeys.length}{' '}
                        keys
                      </p>
                    </button>
                  );
                })}
                {!overview?.apps.length && (
                  <p className="text-xs text-[#64748b] py-4 text-center">
                    Create your first WhatsApp OTP app below.
                  </p>
                )}
              </div>
            </div>

            <form
              onSubmit={(e) => void handleCreateApp(e)}
              className="bg-white border border-[#e2e8f0] rounded-xl p-4 space-y-3"
            >
              <h3 className="text-sm font-semibold text-[#0f172a]">Create OTP App</h3>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#334155]" htmlFor="wa-new-name">
                  App name
                </label>
                <input
                  id="wa-new-name"
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="My Store Login"
                  className="w-full px-3 py-2 rounded-lg border border-[#cbd5e1] text-sm focus:outline-none focus:border-[#182235]"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2 space-y-1.5">
                  <label className="block text-xs font-medium text-[#334155]" htmlFor="wa-new-slug">
                    Slug (optional)
                  </label>
                  <input
                    id="wa-new-slug"
                    type="text"
                    value={newSlug}
                    onChange={(e) => setNewSlug(e.target.value)}
                    placeholder="my-store"
                    className="w-full px-3 py-2 rounded-lg border border-[#cbd5e1] text-sm font-mono focus:outline-none focus:border-[#182235]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#334155]" htmlFor="wa-new-len">
                    Digits
                  </label>
                  <select
                    id="wa-new-len"
                    value={newOtpLength}
                    onChange={(e) => setNewOtpLength(Number(e.target.value) as 4 | 6 | 8)}
                    className="w-full px-2.5 py-2 rounded-lg border border-[#cbd5e1] text-sm bg-white focus:outline-none focus:border-[#182235]"
                  >
                    <option value={4}>4</option>
                    <option value={6}>6</option>
                    <option value={8}>8</option>
                  </select>
                </div>
              </div>
              <button
                type="submit"
                disabled={creating || !newName.trim()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#182235] hover:bg-[#0f172a] disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                {creating ? 'Creating...' : 'Create App & Key'}
              </button>
            </form>
          </div>

          {/* Right column: editor + live WhatsApp preview + keys */}
          <div className="xl:col-span-8 space-y-5">
            {selectedApp ? (
              <>
                <div className="bg-white border border-[#e2e8f0] rounded-xl p-5 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-[#0f172a]">{selectedApp.name}</h3>
                      <p className="text-xs font-mono text-[#64748b]">
                        POST {baseUrl}/api/v1/apps/{selectedApp.slug}/send-otp
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleSaveApp()}
                        disabled={saving}
                        className="px-3.5 py-2 rounded-lg bg-[#182235] hover:bg-[#0f172a] disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap shrink-0"
                      >
                        {saving ? 'Saving...' : 'Save Template'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteApp(selectedApp)}
                        aria-label="Delete app"
                        className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[#e2e8f0] text-[#64748b] hover:text-[#b91c1c] hover:border-[#fecaca] shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    <div className="space-y-3.5">
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-xs font-medium text-[#334155]" htmlFor="wa-edit-name">
                            Display name
                          </label>
                          <input
                            id="wa-edit-name"
                            type="text"
                            value={draftName}
                            onChange={(e) => setDraftName(e.target.value)}
                            className="w-full px-3 py-2 rounded-lg border border-[#cbd5e1] text-sm focus:outline-none focus:border-[#182235]"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-medium text-[#334155]" htmlFor="wa-edit-ttl">
                            Expiry (minutes)
                          </label>
                          <input
                            id="wa-edit-ttl"
                            type="number"
                            min={1}
                            max={30}
                            value={draftTtlMin}
                            onChange={(e) =>
                              setDraftTtlMin(Math.max(1, Math.min(30, Number(e.target.value) || 5)))
                            }
                            className="w-full px-3 py-2 rounded-lg border border-[#cbd5e1] text-sm tabular-nums focus:outline-none focus:border-[#182235]"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-xs font-medium text-[#334155]" htmlFor="wa-edit-len">
                            OTP length
                          </label>
                          <select
                            id="wa-edit-len"
                            value={draftOtpLength}
                            onChange={(e) => setDraftOtpLength(Number(e.target.value) as 4 | 6 | 8)}
                            className="w-full px-3 py-2 rounded-lg border border-[#cbd5e1] text-sm bg-white focus:outline-none focus:border-[#182235]"
                          >
                            <option value={4}>4 digits</option>
                            <option value={6}>6 digits</option>
                            <option value={8}>8 digits</option>
                          </select>
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-medium text-[#334155]" htmlFor="wa-edit-style">
                            Code style
                          </label>
                          <select
                            id="wa-edit-style"
                            value={draftOtpStyle}
                            onChange={(e) => setDraftOtpStyle(e.target.value as WaOtpStyle)}
                            className="w-full px-3 py-2 rounded-lg border border-[#cbd5e1] text-sm bg-white focus:outline-none focus:border-[#182235]"
                          >
                            <option value="spaced_grouped">Grouped (4 8 2  9 1 7)</option>
                            <option value="spaced">Spaced (4 8 2 9 1 7)</option>
                            <option value="plain">Plain (482917)</option>
                          </select>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-5 pt-1">
                        <label className="inline-flex items-center gap-2 text-xs text-[#334155] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={draftBoldOtp}
                            onChange={(e) => setDraftBoldOtp(e.target.checked)}
                            className="rounded border-[#cbd5e1]"
                          />
                          Bold OTP (*code*)
                        </label>
                        <label className="inline-flex items-center gap-2 text-xs text-[#334155] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={draftSpintax}
                            onChange={(e) => setDraftSpintax(e.target.checked)}
                            className="rounded border-[#cbd5e1]"
                          />
                          Subtle wording rotation
                        </label>
                      </div>

                      <div className="space-y-1">
                        <label className="text-xs font-medium text-[#334155]" htmlFor="wa-edit-tpl">
                          Message template
                        </label>
                        <textarea
                          id="wa-edit-tpl"
                          rows={6}
                          value={draftTemplate}
                          onChange={(e) => setDraftTemplate(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg border border-[#cbd5e1] text-xs font-mono leading-relaxed focus:outline-none focus:border-[#182235]"
                        />
                        <p className="text-[11px] text-[#64748b]">
                          Variables: {'{{appName}}'}, {'{{otp}}'}, {'{{expiry}}'}. Supports *bold*,
                          _italic_, ~strike~.
                        </p>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <p className="text-xs font-medium text-[#334155]">Live WhatsApp preview</p>
                      <WhatsAppPreview
                        appName={draftName}
                        template={draftTemplate}
                        otpLength={draftOtpLength}
                        otpStyle={draftOtpStyle}
                        boldOtp={draftBoldOtp}
                        ttlSeconds={draftTtlMin * 60}
                      />
                    </div>
                  </div>
                </div>

                {/* App API Keys */}
                <div className="bg-white border border-[#e2e8f0] rounded-xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <KeyRound className="w-4 h-4 text-[#0f172a]" aria-hidden="true" />
                      <h3 className="text-sm font-semibold text-[#0f172a]">App API Keys</h3>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={newKeyLabel}
                        onChange={(e) => setNewKeyLabel(e.target.value)}
                        placeholder="Key label"
                        className="px-3 py-1.5 rounded-lg border border-[#cbd5e1] text-xs w-40 focus:outline-none focus:border-[#182235]"
                      />
                      <button
                        type="button"
                        onClick={() => void handleCreateKey()}
                        className="px-3 py-1.5 rounded-lg bg-[#182235] hover:bg-[#0f172a] text-white text-xs font-semibold whitespace-nowrap shrink-0"
                      >
                        Generate Key
                      </button>
                    </div>
                  </div>

                  {revealedKey && (
                    <div className="bg-[#f8fafc] border border-[#cbd5e1] rounded-lg p-3.5 space-y-2">
                      <p className="text-xs font-semibold text-[#0f172a]">
                        Copy this API key now — only its SHA-256 hash is stored:
                      </p>
                      <div className="flex items-center gap-2">
                        <code className="flex-1 text-xs font-mono bg-white border border-[#e2e8f0] rounded px-3 py-2 break-all text-[#0f172a]">
                          {revealedKey}
                        </code>
                        <button
                          type="button"
                          onClick={() => void copyText(revealedKey, 'raw-key')}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#cbd5e1] bg-white hover:bg-[#f1f5f9] text-xs font-semibold shrink-0"
                        >
                          {copiedId === 'raw-key' ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-[#15803d]" /> Copied
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" /> Copy
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                  {selectedApp.apiKeys.length > 0 ? (
                    <div className="divide-y divide-[#f1f5f9]">
                      {selectedApp.apiKeys.map((key) => (
                        <div
                          key={key.id}
                          className="py-2.5 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-[#0f172a] truncate">{key.label}</p>
                            <p className="font-mono text-[#64748b] tabular-nums">
                              {key.prefix} ·{' '}
                              {key.lastUsedAt
                                ? `Last used ${new Date(key.lastUsedAt).toLocaleString()}`
                                : 'Never used'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleRevokeKey(key.id)}
                            className="px-2.5 py-1 rounded border border-[#e2e8f0] text-[#b91c1c] hover:bg-[#fef2f2] font-medium whitespace-nowrap shrink-0"
                          >
                            Revoke
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-[#64748b]">
                      No API keys created for this app yet. Generate one to call the REST API.
                    </p>
                  )}
                </div>
              </>
            ) : (
              <div className="bg-white border border-[#e2e8f0] rounded-xl p-8 text-center text-sm text-[#64748b]">
                Select or create a WhatsApp OTP app to configure its template and API keys.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Test Console */}
      {tab === 'test' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-[#e2e8f0] rounded-xl p-5 space-y-5">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-[#0f172a]">Send & Verify Test OTP</h3>
              <p className="text-xs text-[#64748b]">
                Runs the same cooldown, expiry, and SHA-256 verification checks as the public API.
              </p>
            </div>

            <form onSubmit={(e) => void handleTestSend(e)} className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-[#334155]" htmlFor="wa-test-app">
                  App
                </label>
                <select
                  id="wa-test-app"
                  value={selectedApp?.id ?? ''}
                  onChange={(e) => setSelectedAppId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#cbd5e1] text-sm bg-white"
                >
                  {overview?.apps.map((app) => (
                    <option key={app.id} value={app.id}>
                      {app.name} ({app.slug})
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-[#334155]" htmlFor="wa-test-phone">
                  Recipient WhatsApp number
                </label>
                <input
                  id="wa-test-phone"
                  type="text"
                  required
                  value={testPhone}
                  onChange={(e) => setTestPhone(e.target.value)}
                  placeholder="919876543210"
                  className="w-full px-3 py-2 rounded-lg border border-[#cbd5e1] text-sm font-mono tabular-nums"
                />
              </div>
              <button
                type="submit"
                disabled={testSending || !selectedApp}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#182235] hover:bg-[#0f172a] disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                {testSending ? 'Sending...' : 'Send Test OTP'}
              </button>
            </form>

            {sandboxOtp && (
              <div className="bg-[#f8fafc] border border-[#cbd5e1] rounded-lg px-3.5 py-2.5 text-xs text-[#0f172a]">
                Sandbox generated OTP:{' '}
                <strong className="font-mono tracking-widest tabular-nums">{sandboxOtp}</strong>
              </div>
            )}

            <form
              onSubmit={(e) => void handleTestVerify(e)}
              className="pt-4 border-t border-[#f1f5f9] space-y-3"
            >
              <div className="space-y-1">
                <label className="text-xs font-medium text-[#334155]" htmlFor="wa-test-otp">
                  Verify OTP code
                </label>
                <input
                  id="wa-test-otp"
                  type="text"
                  inputMode="numeric"
                  value={testOtpInput}
                  onChange={(e) => setTestOtpInput(e.target.value)}
                  placeholder="Enter OTP digits"
                  className="w-full px-3 py-2 rounded-lg border border-[#cbd5e1] text-sm font-mono tracking-widest tabular-nums"
                />
              </div>
              <button
                type="submit"
                disabled={testVerifying || !testOtpInput.trim() || !selectedApp}
                className="px-4 py-2 rounded-lg border border-[#cbd5e1] bg-white hover:bg-[#f8fafc] disabled:opacity-50 text-[#0f172a] text-xs font-semibold whitespace-nowrap"
              >
                {testVerifying ? 'Verifying...' : 'Verify OTP'}
              </button>
            </form>

            {testResult && (
              <div
                className={`rounded-lg px-3.5 py-2.5 text-xs font-medium border ${
                  testResult.ok
                    ? 'bg-[#f0fdf4] border-[#bbf7d0] text-[#15803d]'
                    : 'bg-[#fef2f2] border-[#fecaca] text-[#b91c1c]'
                }`}
              >
                {testResult.text}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-[#334155]">Message preview</p>
            <WhatsAppPreview
              appName={selectedApp?.name || 'DialBridge OTP'}
              template={selectedApp?.template || ''}
              otpLength={selectedApp?.otpLength || 6}
              otpStyle={selectedApp?.otpStyle || 'spaced_grouped'}
              boldOtp={selectedApp?.boldOtp ?? true}
              ttlSeconds={selectedApp?.ttlSeconds || 300}
              renderedText={testPreviewText || undefined}
            />
          </div>
        </div>
      )}

      {/* Activity Logs */}
      {tab === 'logs' && (
        <div className="bg-white border border-[#e2e8f0] rounded-xl overflow-hidden">
          {overview?.logs.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#f8fafc] border-b border-[#e2e8f0] text-[#64748b]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Time</th>
                    <th className="px-4 py-3 font-semibold">App</th>
                    <th className="px-4 py-3 font-semibold">Phone</th>
                    <th className="px-4 py-3 font-semibold">Event</th>
                    <th className="px-4 py-3 font-semibold">Provider</th>
                    <th className="px-4 py-3 font-semibold">Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f1f5f9]">
                  {overview.logs.map((log) => (
                    <tr key={log.id} className="hover:bg-[#f8fafc]">
                      <td className="px-4 py-3 text-[#64748b] whitespace-nowrap tabular-nums">
                        {new Date(log.timestamp).toLocaleTimeString()}
                      </td>
                      <td className="px-4 py-3 font-medium text-[#0f172a] whitespace-nowrap">
                        {log.appName}
                      </td>
                      <td className="px-4 py-3 font-mono text-[#334155] whitespace-nowrap tabular-nums">
                        {log.phone}
                      </td>
                      <td
                        className={`px-4 py-3 font-semibold whitespace-nowrap ${
                          log.status === 'ok'
                            ? 'text-[#15803d]'
                            : log.status === 'error'
                              ? 'text-[#b91c1c]'
                              : 'text-[#b45309]'
                        }`}
                      >
                        {log.event.replaceAll('_', ' ')}
                      </td>
                      <td className="px-4 py-3 text-[#64748b] capitalize whitespace-nowrap">
                        {log.provider}
                      </td>
                      <td className="px-4 py-3 text-[#475569]">{log.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-10 text-center text-xs text-[#64748b]">
              No WhatsApp OTP activity yet. Send a test OTP in the Test Console to see logs here.
            </div>
          )}
        </div>
      )}

      {/* API Docs */}
      {tab === 'docs' && (
        <div className="bg-white border border-[#e2e8f0] rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[#0f172a]">
                REST API Integration ({activeSlug})
              </h3>
              <p className="text-xs text-[#64748b]">
                Authenticate with your app-scoped <code className="font-mono">wa_live_...</code>{' '}
                key in the <code className="font-mono">x-api-key</code> or{' '}
                <code className="font-mono">Authorization: Bearer</code> header.
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: 'curl', label: 'cURL' },
                  { id: 'js', label: 'JavaScript' },
                  { id: 'node', label: 'Node.js' },
                  { id: 'python', label: 'Python' },
                ] as Array<{ id: CodeLang; label: string }>
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setCodeLang(item.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 ${
                    codeLang === item.id
                      ? 'bg-[#182235] text-white'
                      : 'border border-[#e2e8f0] text-[#475569] hover:bg-[#f8fafc]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="relative rounded-xl bg-[#0f172a] text-slate-100 p-4 overflow-x-auto">
            <button
              type="button"
              onClick={() => void copyText(codeSnippets[codeLang], `doc-${codeLang}`)}
              className="absolute top-3 right-3 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-white/10 hover:bg-white/20 text-[11px] font-medium text-white"
            >
              {copiedId === `doc-${codeLang}` ? (
                <>
                  <Check className="w-3 h-3" /> Copied
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" /> Copy
                </>
              )}
            </button>
            <pre className="text-xs font-mono leading-relaxed pr-20">{codeSnippets[codeLang]}</pre>
          </div>
        </div>
      )}
    </div>
  );
}
