import { ListOrdered, Phone, Sparkles, Webhook } from 'lucide-react';
import { useState } from 'react';

interface LoginScreenProps {
  onSignIn: () => Promise<void>;
}

const CAPABILITIES = [
  {
    icon: Phone,
    title: 'Dual-SIM Dialer',
    detail: 'Place and answer cellular calls from your desk through a paired Android handset.',
  },
  {
    icon: ListOrdered,
    title: 'Bulk Queue & IVR',
    detail: 'Import CSV/TXT lists, broadcast audio prompts, and log 1 / 2 / 3 keypad presses.',
  },
  {
    icon: Sparkles,
    title: 'AI Voice Agent',
    detail: 'Test conversational scripts with live intent detection and call summaries.',
  },
  {
    icon: Webhook,
    title: 'REST API & Webhooks',
    detail: 'Trigger calls and SMS from external CRMs using scoped private API keys.',
  },
];

export function LoginScreen({ onSignIn }: LoginScreenProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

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
        setError('Browser blocked the sign-in popup. Please allow popups for this site.');
      } else if (code === 'auth/unauthorized-domain') {
        setError('This domain is not yet authorized in Firebase Authentication.');
      } else {
        setError(err instanceof Error ? err.message : 'Unable to sign in with Google.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f4f6f9] flex items-center justify-center p-6">
      <div className="w-full max-w-[920px] bg-white border border-[#e2e8f0] rounded-2xl overflow-hidden grid grid-cols-1 md:grid-cols-12">
        {/* Left brand & capabilities panel */}
        <div className="md:col-span-7 p-8 md:p-10 bg-[#f8fafc] border-b md:border-b-0 md:border-r border-[#e2e8f0] space-y-8">
          <div>
            <p className="text-xl font-bold tracking-tight text-[#0f172a]">DialBridge</p>
            <h1 className="mt-4 text-2xl md:text-3xl font-semibold tracking-tight text-[#0f172a] leading-tight">
              Your private SIM calling & SMS control room.
            </h1>
            <p className="mt-3 text-sm text-[#64748b] leading-relaxed max-w-[44ch]">
              Sign in to access your isolated phone room, paired Android APK settings,
              bulk call queues, and API keys.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-2">
            {CAPABILITIES.map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="space-y-1.5">
                  <div className="w-8 h-8 rounded-lg bg-white border border-[#e2e8f0] flex items-center justify-center text-[#182235]">
                    <Icon className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <p className="text-sm font-semibold text-[#0f172a]">{item.title}</p>
                  <p className="text-xs text-[#64748b] leading-relaxed">{item.detail}</p>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right sign-in panel */}
        <div className="md:col-span-5 p-8 md:p-10 flex flex-col justify-center space-y-6">
          <div className="space-y-1.5">
            <h2 className="text-lg font-semibold text-[#0f172a]">Sign in to DialBridge</h2>
            <p className="text-xs text-[#64748b] leading-relaxed">
              Use your Google account to unlock your private workspace and sync settings.
            </p>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={handleGoogleSignIn}
            className="w-full h-11 inline-flex items-center justify-center gap-3 rounded-lg bg-[#182235] hover:bg-[#0f172a] disabled:opacity-60 text-white text-sm font-semibold transition-colors"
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

          {error && (
            <p
              role="alert"
              className="text-xs font-medium text-[#b91c1c] bg-[#fef2f2] border border-[#fecaca] rounded-lg px-3 py-2"
            >
              {error}
            </p>
          )}

          <p className="text-[11px] text-[#64748b] leading-relaxed">
            Each Google account gets an isolated private phone room, separate API keys,
            and protected Firestore data scoped exclusively to your UID.
          </p>
        </div>
      </div>
    </div>
  );
}
