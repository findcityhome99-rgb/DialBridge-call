import {
  ArrowRight,
  Check,
  Copy,
  ListOrdered,
  Menu,
  MessageSquare,
  Phone,
  ShieldCheck,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import { useState } from 'react';
import heroDeskImage from '../assets/images/dialbridge_desk_setup_1798115175386.jpg';
import phoneCompanionImage from '../assets/images/dialbridge_phone_companion_1798115173815.jpg';

interface LoginScreenProps {
  onSignIn: () => Promise<void>;
}

const DEFAULT_API_ORIGIN = 'https://dialbridge.ai.studio';

const NAV_LINKS = [
  { href: '#capabilities', label: 'Capabilities' },
  { href: '#how-it-works', label: 'How It Works' },
  { href: '#api', label: 'REST API' },
  { href: '#apk', label: 'Android APK' },
];

const PROOF_ITEMS = [
  { value: 'SIM 1 & 2', label: 'Dual-line cellular routing', detail: 'Dial on your existing phone plan' },
  { value: '100 / batch', label: 'Bulk SMS dispatch limit', detail: 'With {name} personalization & DND skip' },
  { value: '60 req/min', label: 'Rate-limited REST API', detail: 'Per-IP protection on every key' },
  { value: '1 / 2 / 3', label: 'Keypad IVR logging', detail: 'Auto SMS follow-ups & opt-out rules' },
];

function buildApiSamples(origin: string) {
  return [
    {
      id: 'call',
      tab: 'Place Call',
      method: 'POST',
      path: '/api/v1/calls',
      note: 'Trigger an outgoing call on SIM 1 or SIM 2.',
      code: `curl -X POST "${origin}/api/v1/calls" \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"number":"+919876543210","simSlot":1}'`,
    },
    {
      id: 'sms',
      tab: 'Send Bulk SMS',
      method: 'POST',
      path: '/api/v1/sms',
      note: 'Dispatch up to 100 messages in a single request.',
      code: `curl -X POST "${origin}/api/v1/sms" \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"numbers":["+919876543210"],"message":"Callback confirmed.","simSlot":1}'`,
    },
    {
      id: 'end',
      tab: 'End Call',
      method: 'POST',
      path: '/api/v1/calls/end',
      note: 'Hang up the active call or answer incoming calls via /answer.',
      code: `curl -X POST "${origin}/api/v1/calls/end" \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -H "Content-Type: application/json"`,
    },
  ];
}

function HomeImage({
  src,
  alt,
  aspectClass,
  fallbackLabel,
}: {
  src: string;
  alt: string;
  aspectClass: string;
  fallbackLabel: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`w-full ${aspectClass} rounded-xl bg-gradient-to-br from-[#e2e8f0] via-[#edf2f7] to-[#dce4ee] flex items-center justify-center`}
      >
        <div className="text-center space-y-2">
          <Smartphone className="w-8 h-8 text-[#182235]/50 mx-auto" aria-hidden="true" />
          <p className="text-xs font-medium text-[#334155]">{fallbackLabel}</p>
        </div>
      </div>
    );
  }

  return (
    <div className={`w-full ${aspectClass} rounded-xl overflow-hidden bg-[#e2e8f0]`}>
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover"
      />
    </div>
  );
}

export function LoginScreen({ onSignIn }: LoginScreenProps) {
  const origin =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : DEFAULT_API_ORIGIN;
  const apiSamples = buildApiSamples(origin);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeApiTab, setActiveApiTab] = useState(apiSamples[0].id);
  const [copiedCode, setCopiedCode] = useState(false);

  const currentSample = apiSamples.find((s) => s.id === activeApiTab) ?? apiSamples[0];

  const handleGoogleSignIn = async () => {
    setBusy(true);
    setError('');
    try {
      await onSignIn();
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/popup-closed-by-user') {
        setError('Sign-in popup was closed before completing.');
      } else if (code === 'auth/popup-blocked') {
        setError('Browser blocked the sign-in popup. Please allow popups and try again.');
      } else if (code === 'auth/unauthorized-domain') {
        setError('This domain is not yet authorized in Firebase Authentication.');
      } else {
        setError(err instanceof Error ? err.message : 'Unable to sign in with Google.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCopySnippet = async () => {
    try {
      await navigator.clipboard.writeText(currentSample.code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="min-h-screen bg-[#f8fafc] text-[#0f172a] flex flex-col">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-sm border-b border-[#e2e8f0]">
        <div className="max-w-[1200px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="text-lg font-bold tracking-tight text-[#0f172a] whitespace-nowrap shrink-0"
          >
            DialBridge
          </a>

          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-[#475569]"
          >
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="hover:text-[#0f172a] hover:underline underline-offset-4 decoration-[#182235]/30 transition-colors whitespace-nowrap shrink-0"
              >
                {link.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              disabled={busy}
              onClick={handleGoogleSignIn}
              className="hidden sm:inline-flex items-center justify-center px-4 py-2 rounded-lg bg-[#182235] hover:bg-[#0f172a] disabled:opacity-60 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              {busy ? 'Signing in...' : 'Sign In'}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-expanded={mobileMenuOpen}
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              className="md:hidden inline-flex items-center justify-center w-10 h-10 rounded-md text-[#0f172a] hover:bg-[#f1f5f9]"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden border-t border-[#e2e8f0] bg-white">
            <nav className="max-w-[1200px] mx-auto px-6 py-4 flex flex-col gap-1">
              {NAV_LINKS.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="py-2.5 text-sm font-medium text-[#334155] hover:text-[#0f172a]"
                >
                  {link.label}
                </a>
              ))}
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setMobileMenuOpen(false);
                  void handleGoogleSignIn();
                }}
                className="mt-2 h-10 rounded-lg bg-[#182235] text-white text-sm font-semibold"
              >
                {busy ? 'Signing in...' : 'Continue with Google'}
              </button>
            </nav>
          </div>
        )}
      </header>

      <main className="flex-1">
        {/* Hero Split Section */}
        <section id="top" className="bg-white border-b border-[#e2e8f0] py-14 md:py-20">
          <div className="max-w-[1200px] mx-auto px-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-center">
                <p className="text-xs font-medium text-[#64748b] mb-4">
                  Dual-SIM Dialer · Bulk IVR · AI Voice Agent · REST API
                </p>
                <h1
                  className="font-bold tracking-[-0.03em] text-[#0f172a] leading-[1.08]"
                  style={{
                    fontSize: 'clamp(2.25rem, 4.2vw, 3.45rem)',
                    textWrap: 'balance',
                  }}
                >
                  Run bulk SIM calls and AI voice agents from one desk.
                </h1>
                <p className="mt-5 text-base leading-[1.65] text-[#475569] max-w-[52ch]">
                  DialBridge turns your own Android dual-SIM phone into a private calling
                  room—with bulk call queues, 1/2/3 keypad IVR tracking, SMS batches, and
                  authenticated REST APIs. No expensive VoIP trunks required.
                </p>

                <div className="mt-8 flex flex-wrap items-center gap-5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleGoogleSignIn}
                    className="inline-flex items-center justify-center gap-2.5 px-6 h-12 rounded-lg bg-[#182235] hover:bg-[#0f172a] disabled:opacity-60 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#FFFFFF"
                        d="M21.8 12.23c0-.72-.06-1.41-.18-2.08H12v3.94h5.5a4.7 4.7 0 0 1-2.04 3.09v2.56h3.3c1.93-1.78 3.04-4.4 3.04-7.51Z"
                      />
                      <path
                        fill="#FFFFFF"
                        fillOpacity="0.88"
                        d="M12 22c2.76 0 5.07-.91 6.76-2.47l-3.3-2.56c-.91.61-2.08.98-3.46.98-2.66 0-4.91-1.8-5.72-4.21H2.87v2.64A10 10 0 0 0 12 22Z"
                      />
                      <path
                        fill="#FFFFFF"
                        fillOpacity="0.72"
                        d="M6.28 13.74A6 6 0 0 1 5.97 12c0-.61.11-1.2.31-1.74V7.62H2.87A10 10 0 0 0 2 12c0 1.61.39 3.14 1.07 4.38l3.21-2.64Z"
                      />
                      <path
                        fill="#FFFFFF"
                        fillOpacity="0.92"
                        d="M12 6.05c1.5 0 2.85.52 3.91 1.53l2.93-2.93C17.06 2.99 14.75 2 12 2A10 10 0 0 0 2.87 7.62l3.41 2.64C7.09 7.85 9.34 6.05 12 6.05Z"
                      />
                    </svg>
                    {busy ? 'Signing in...' : 'Continue with Google'}
                  </button>
                  <a
                    href="#api"
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-[#334155] hover:text-[#0f172a] underline underline-offset-4 decoration-[#cbd5e1] hover:decoration-[#0f172a] whitespace-nowrap shrink-0"
                  >
                    View REST API
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </a>
                </div>

                {error && (
                  <p
                    role="alert"
                    className="mt-4 text-xs font-medium text-[#b91c1c] bg-[#fef2f2] border border-[#fecaca] rounded-lg px-3.5 py-2.5 max-w-[46ch]"
                  >
                    {error}
                  </p>
                )}
              </div>

              <div className="lg:col-span-6 flex items-stretch">
                <HomeImage
                  src={heroDeskImage}
                  alt="Minimalist desk with a slate laptop and Android smartphone in soft daylight"
                  aspectClass="aspect-[16/10] lg:aspect-auto lg:h-full lg:min-h-[380px]"
                  fallbackLabel="DialBridge Desktop & Android Companion"
                />
              </div>
            </div>

            {/* Full-width 4-column Proof Strip */}
            <div className="mt-14 pt-8 border-t border-[#e2e8f0] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
              {PROOF_ITEMS.map((item) => (
                <div key={item.label} className="space-y-1">
                  <p className="text-2xl font-bold text-[#0f172a] font-mono tabular-nums tracking-tight">
                    {item.value}
                  </p>
                  <p className="text-sm font-semibold text-[#0f172a]">{item.label}</p>
                  <p className="text-xs text-[#64748b]">{item.detail}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Asymmetric Capabilities Bento Grid */}
        <section id="capabilities" className="py-20 border-b border-[#e2e8f0]">
          <div className="max-w-[1200px] mx-auto px-6">
            <div className="max-w-[60ch] mb-12">
              <h2
                className="text-3xl font-bold tracking-tight text-[#0f172a]"
                style={{ textWrap: 'balance' }}
              >
                Everything your calling team needs in one private room.
              </h2>
              <p className="mt-3 text-base text-[#475569] leading-relaxed">
                Manage outreach campaigns, live incoming calls, follow-up SMS, and CRM
                automation without switching between disconnected tools.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Wide Card 1 */}
              <article className="lg:col-span-2 bg-white border border-[#e2e8f0] rounded-xl p-7 flex flex-col justify-between gap-6">
                <div className="space-y-2.5 max-w-[56ch]">
                  <p className="text-xs font-mono text-[#64748b] tabular-nums">01. Bulk Call Queue & IVR</p>
                  <h3 className="text-xl font-semibold text-[#0f172a]">
                    Upload a CSV, play your voice prompt, and log every keypad press.
                  </h3>
                  <p className="text-sm leading-relaxed text-[#475569]">
                    Paste numbers or import a CSV/TXT file, choose SIM 1 or SIM 2, and map
                    DTMF keys automatically—press 1 for callback, 2 for instant SMS details,
                    or 3 to add directly to your DND suppression list.
                  </p>
                </div>
                <div className="overflow-x-auto border-t border-[#f1f5f9] pt-4">
                  <table className="w-full text-xs">
                    <thead className="text-left text-[#64748b]">
                      <tr>
                        <th className="pb-2 font-medium">Number</th>
                        <th className="pb-2 font-medium">SIM</th>
                        <th className="pb-2 font-medium">Keypad</th>
                        <th className="pb-2 font-medium">Automated Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f1f5f9] text-[#334155]">
                      <tr>
                        <td className="py-2 font-mono tabular-nums">+91 98765 43210</td>
                        <td className="py-2 font-mono">SIM 1</td>
                        <td className="py-2 font-mono font-semibold text-[#0f172a]">1</td>
                        <td className="py-2">Callback requested</td>
                      </tr>
                      <tr>
                        <td className="py-2 font-mono tabular-nums">+91 98111 22233</td>
                        <td className="py-2 font-mono">SIM 1</td>
                        <td className="py-2 font-mono font-semibold text-[#0f172a]">2</td>
                        <td className="py-2">Details sent via SMS</td>
                      </tr>
                      <tr>
                        <td className="py-2 font-mono tabular-nums">+91 98204 45511</td>
                        <td className="py-2 font-mono">SIM 2</td>
                        <td className="py-2 font-mono font-semibold text-[#0f172a]">3</td>
                        <td className="py-2">Added to DND list</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </article>

              {/* Card 2 */}
              <article className="bg-white border border-[#e2e8f0] rounded-xl p-7 flex flex-col justify-between gap-6">
                <div className="space-y-2.5">
                  <div className="w-9 h-9 rounded-lg bg-[#f1f5f9] text-[#182235] flex items-center justify-center">
                    <Phone className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <p className="text-xs font-mono text-[#64748b] tabular-nums">02. Direct Dialpad</p>
                  <h3 className="text-xl font-semibold text-[#0f172a]">
                    Control live SIM calls from your browser.
                  </h3>
                  <p className="text-sm leading-relaxed text-[#475569]">
                    Switch between SIM 1 and SIM 2, answer or reject incoming rings, toggle
                    mute and speaker, and review call durations in real time.
                  </p>
                </div>
                <p className="text-xs font-medium text-[#334155]">
                  Live call timer · Mute · Speaker · Incoming pop-up
                </p>
              </article>

              {/* Card 3 */}
              <article className="bg-white border border-[#e2e8f0] rounded-xl p-7 flex flex-col justify-between gap-6">
                <div className="space-y-2.5">
                  <div className="w-9 h-9 rounded-lg bg-[#f1f5f9] text-[#182235] flex items-center justify-center">
                    <Sparkles className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <p className="text-xs font-mono text-[#64748b] tabular-nums">03. AI Voice Agent</p>
                  <h3 className="text-xl font-semibold text-[#0f172a]">
                    Test English, Hindi, or Hinglish call scripts.
                  </h3>
                  <p className="text-sm leading-relaxed text-[#475569]">
                    Simulate real caller dialogues with server-side Gemini AI, detect intent
                    automatically, and save concise summaries straight into your call log.
                  </p>
                </div>
                <p className="text-xs font-medium text-[#334155]">
                  Custom rules · Intent tagging · Optional speech playback
                </p>
              </article>

              {/* Wide Card 4 */}
              <article className="lg:col-span-2 bg-white border border-[#e2e8f0] rounded-xl p-7 flex flex-col justify-between gap-6">
                <div className="space-y-2.5 max-w-[56ch]">
                  <div className="w-9 h-9 rounded-lg bg-[#f1f5f9] text-[#182235] flex items-center justify-center">
                    <MessageSquare className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <p className="text-xs font-mono text-[#64748b] tabular-nums">04. SMS Gateway</p>
                  <h3 className="text-xl font-semibold text-[#0f172a]">
                    Send single follow-ups or bulk SMS batches up to 100 numbers.
                  </h3>
                  <p className="text-sm leading-relaxed text-[#475569]">
                    Use reusable templates with <code className="font-mono text-xs">{'{name}'}</code>{' '}
                    variables, live character and SMS segment counts, automatic DND skipping,
                    and two-way incoming reply logs.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-6 text-xs text-[#475569] border-t border-[#f1f5f9] pt-4">
                  <span className="inline-flex items-center gap-1.5">
                    <ListOrdered className="w-3.5 h-3.5 text-[#182235]" aria-hidden="true" />
                    CSV-ready logs
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#182235]" aria-hidden="true" />
                    Automatic DND suppression
                  </span>
                  <span>Per-SIM routing</span>
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section id="how-it-works" className="bg-white py-20 border-b border-[#e2e8f0]">
          <div className="max-w-[1200px] mx-auto px-6 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-5">
              <HomeImage
                src={phoneCompanionImage}
                alt="Android smartphone angled beside a brushed steel pen and clean notebook on a white desk"
                aspectClass="aspect-[4/3]"
                fallbackLabel="Dual-SIM Android Companion"
              />
            </div>

            <div className="lg:col-span-7 space-y-8">
              <div>
                <h2
                  className="text-3xl font-bold tracking-tight text-[#0f172a]"
                  style={{ textWrap: 'balance' }}
                >
                  Live in three simple steps.
                </h2>
                <p className="mt-2.5 text-base text-[#475569]">
                  Every account receives an isolated phone room protected by Google Sign-In.
                </p>
              </div>

              <div className="divide-y divide-[#e2e8f0] border-t border-b border-[#e2e8f0]">
                {[
                  {
                    num: '01.',
                    title: 'Sign in to unlock your private room',
                    body: 'Authenticate with Google to initialize your workspace, Firestore settings, and isolated API keys.',
                  },
                  {
                    num: '02.',
                    title: 'Pair your dual-SIM Android phone',
                    body: 'Download the included Kotlin Android Companion project, build your APK via GitHub Actions or Android Studio, and scan the pairing QR code.',
                  },
                  {
                    num: '03.',
                    title: 'Dial, queue, or automate via REST API',
                    body: 'Run bulk IVR campaigns from the dashboard or connect your CRM using Bearer or X-API-Key authentication.',
                  },
                ].map((step) => (
                  <div key={step.num} className="py-5 grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <span className="sm:col-span-2 font-mono text-sm font-semibold text-[#64748b] tabular-nums">
                      {step.num}
                    </span>
                    <div className="sm:col-span-10 space-y-1">
                      <h3 className="text-base font-semibold text-[#0f172a]">{step.title}</h3>
                      <p className="text-sm text-[#475569] leading-relaxed">{step.body}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Interactive REST API Showcase */}
        <section id="api" className="py-20 border-b border-[#e2e8f0]">
          <div className="max-w-[1200px] mx-auto px-6 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            <div className="lg:col-span-5 space-y-5">
              <h2
                className="text-3xl font-bold tracking-tight text-[#0f172a]"
                style={{ textWrap: 'balance' }}
              >
                Trigger SIM calls & SMS from any CRM.
              </h2>
              <p className="text-sm leading-relaxed text-[#475569]">
                Generate scoped room API keys inside the dashboard and connect your website,
                Google Sheets, Zapier, or backend service over standard HTTPS JSON requests.
              </p>
              <ul className="space-y-2.5 text-sm text-[#334155] pt-2">
                <li>· SHA-256 hashed API keys with constant-time verification</li>
                <li>· 60 requests/minute per-IP rate limiting (configurable)</li>
                <li>· Outgoing webhooks with localhost & private IP blocking</li>
                <li>· Automatic DND suppression on every API call</li>
              </ul>
            </div>

            <div className="lg:col-span-7 bg-white border border-[#e2e8f0] rounded-xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1 p-1 bg-[#f1f5f9] rounded-lg">
                  {apiSamples.map((sample) => (
                    <button
                      key={sample.id}
                      type="button"
                      onClick={() => setActiveApiTab(sample.id)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        activeApiTab === sample.id
                          ? 'bg-white text-[#0f172a] shadow-sm'
                          : 'text-[#64748b] hover:text-[#0f172a]'
                      }`}
                    >
                      {sample.tab}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleCopySnippet}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#cbd5e1] bg-white hover:bg-[#f8fafc] text-xs font-medium text-[#0f172a]"
                >
                  {copiedCode ? <Check className="w-3.5 h-3.5 text-[#15803d]" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedCode ? 'Copied' : 'Copy'}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-mono font-semibold px-1.5 py-0.5 rounded bg-[#dcfce7] text-[#166534]">
                  {currentSample.method}
                </span>
                <span className="font-mono font-semibold text-[#0f172a]">
                  {currentSample.path}
                </span>
                <span className="text-[#64748b]">· {currentSample.note}</span>
              </div>

              <pre className="rounded-lg bg-[#0f172a] text-[#e2e8f0] p-5 font-mono text-xs overflow-x-auto leading-relaxed">
                <code>{currentSample.code}</code>
              </pre>
            </div>
          </div>
        </section>

        {/* Android APK Section */}
        <section id="apk" className="bg-white py-20 border-b border-[#e2e8f0]">
          <div className="max-w-[1200px] mx-auto px-6 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-7 space-y-3">
              <h2
                className="text-3xl font-bold tracking-tight text-[#0f172a]"
                style={{ textWrap: 'balance' }}
              >
                Ready-to-build Android Companion & GitHub Actions APK pipeline.
              </h2>
              <p className="text-sm leading-relaxed text-[#475569] max-w-[60ch]">
                Inside your workspace, open <strong>Android APK</strong> to preview or download
                the full 16-file Kotlin/Gradle project pre-configured with your room ID,
                pairing code, and server URL—plus a GitHub Actions workflow that builds{' '}
                <code className="font-mono text-xs">app-debug.apk</code> automatically in the
                cloud.
              </p>
            </div>
            <div className="lg:col-span-5 flex lg:justify-end">
              <button
                type="button"
                disabled={busy}
                onClick={handleGoogleSignIn}
                className="inline-flex items-center gap-2 px-6 h-12 rounded-lg border border-[#182235] text-[#182235] hover:bg-[#182235] hover:text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                Sign In to Download Project
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>

        {/* Final CTA Band */}
        <section className="py-16 md:py-20">
          <div className="max-w-[1200px] mx-auto px-6">
            <div className="rounded-2xl bg-[#182235] px-8 py-12 md:px-14 md:py-14 flex flex-col lg:flex-row lg:items-center justify-between gap-8">
              <div className="space-y-2.5 max-w-[56ch]">
                <h2
                  className="text-2xl md:text-3xl font-bold tracking-tight text-white"
                  style={{ textWrap: 'balance' }}
                >
                  Open your private DialBridge room in seconds.
                </h2>
                <p className="text-sm text-slate-300 leading-relaxed">
                  Your settings, DND suppression list, and call logs sync securely under your
                  own Google account.
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={handleGoogleSignIn}
                className="inline-flex items-center justify-center gap-2.5 px-6 h-12 rounded-lg bg-white hover:bg-slate-100 disabled:opacity-60 text-[#0f172a] text-sm font-semibold transition-colors whitespace-nowrap shrink-0 self-start lg:self-auto"
              >
                {busy ? 'Signing in...' : 'Continue with Google'}
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="bg-white border-t border-[#e2e8f0] py-10">
        <div className="max-w-[1200px] mx-auto px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
          <div className="space-y-1">
            <p className="text-base font-bold tracking-tight text-[#0f172a]">DialBridge</p>
            <p className="text-xs text-[#64748b]">
              Private SIM dialing, bulk IVR queues, AI voice agents, and REST APIs.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-xs text-[#475569]">
            {NAV_LINKS.map((link) => (
              <a key={link.href} href={link.href} className="hover:text-[#0f172a]">
                {link.label}
              </a>
            ))}
          </div>
          <p className="text-xs text-[#64748b]">© {new Date().getFullYear()} DialBridge</p>
        </div>
      </footer>
    </div>
  );
}
