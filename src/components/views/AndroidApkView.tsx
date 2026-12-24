import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileCode2,
  QrCode,
  Smartphone,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { PairedDevice } from '../../types/dialbridge';

interface AndroidApkViewProps {
  roomId: string;
  pairingCode: string;
  pairedDevice: PairedDevice | null;
  authFetch: (input: string, init?: RequestInit) => Promise<Response>;
  onOpenPairModal: () => void;
}

interface CompanionFile {
  path: string;
  content: string;
}

const PERMISSIONS = [
  { name: 'CALL_PHONE', purpose: 'Place outgoing SIM calls directly from queue or API' },
  { name: 'ANSWER_PHONE_CALLS', purpose: 'Answer or reject incoming SIM calls from the desk' },
  { name: 'READ_PHONE_STATE', purpose: 'Report dual-SIM readiness and call lifecycle events' },
  { name: 'SEND_SMS', purpose: 'Dispatch single and bulk SMS batches (up to 100 per call)' },
  { name: 'RECEIVE_SMS', purpose: 'Forward incoming SMS replies to the room and webhooks' },
];

export function AndroidApkView({
  roomId,
  pairingCode,
  pairedDevice,
  authFetch,
  onOpenPairModal,
}: AndroidApkViewProps) {
  const [files, setFiles] = useState<CompanionFile[]>([]);
  const [selectedPath, setSelectedPath] = useState<string>('README.md');
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const [copied, setCopied] = useState(false);
  const [loadingFiles, setLoadingFiles] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoadingFiles(true);
      try {
        const res = await authFetch('/api/apk/files');
        const data = await res.json();
        if (active && res.ok && Array.isArray(data.files)) {
          setFiles(data.files);
          if (data.files.length > 0) {
            setSelectedPath(data.files[0].path);
          }
        }
      } catch {
        // Ignore transient preview errors
      } finally {
        if (active) setLoadingFiles(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [authFetch, roomId, pairingCode]);

  const activeFile = files.find((f) => f.path === selectedPath) ?? files[0];

  const handleDownloadZip = async () => {
    setDownloading(true);
    setDownloadError('');
    try {
      const res = await authFetch('/api/apk/project.zip');
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setDownloadError(err?.error || 'Could not generate Android project archive.');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'dialbridge-android-companion.zip';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch {
      setDownloadError('Download failed. Please try again.');
    } finally {
      setDownloading(false);
    }
  };

  const handleCopyFile = async () => {
    if (!activeFile) return;
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="space-y-6 max-w-[1080px]">
      {/* Download & Build Card */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-7 bg-white border border-[#e2e8f0] rounded-xl p-6 space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#f1f5f9] text-[#182235] flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[#0f172a]">
                DialBridge Android Companion Source (.zip)
              </h2>
              <p className="text-xs text-[#64748b] mt-1 leading-relaxed">
                This web workspace cannot compile a signed binary <code className="font-mono">.apk</code>{' '}
                directly because the Android SDK/Gradle toolchain is not installed here.
                Download the complete, pre-configured Kotlin Android Studio project below
                and build your real <code className="font-mono">app-debug.apk</code> in
                minutes via GitHub Actions or Android Studio.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={handleDownloadZip}
              disabled={downloading}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#182235] hover:bg-[#0f172a] disabled:opacity-60 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4" />
              {downloading ? 'Preparing ZIP...' : 'Download Android Project (.zip)'}
            </button>
            <button
              type="button"
              onClick={onOpenPairModal}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#cbd5e1] bg-white hover:bg-[#f8fafc] text-[#0f172a] text-sm font-medium transition-colors whitespace-nowrap shrink-0"
            >
              <QrCode className="w-4 h-4" />
              {pairedDevice ? 'Manage Paired Phone' : 'Pair Test Phone'}
            </button>
          </div>

          {downloadError && (
            <p role="alert" className="text-xs font-medium text-[#b91c1c]">
              {downloadError}
            </p>
          )}

          <div className="pt-4 border-t border-[#f1f5f9] grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs text-[#475569]">
            <div className="space-y-1">
              <p className="font-semibold text-[#0f172a]">Option 1 · Cloud APK (No Setup)</p>
              <p className="leading-relaxed">
                Upload the extracted folder to a GitHub repo. The included{' '}
                <code className="font-mono">.github/workflows/build-apk.yml</code> builds and
                uploads <code className="font-mono">app-debug.apk</code> automatically.
              </p>
            </div>
            <div className="space-y-1">
              <p className="font-semibold text-[#0f172a]">Option 2 · Android Studio</p>
              <p className="leading-relaxed">
                Open the folder in Android Studio, let Gradle sync, then choose{' '}
                <strong className="text-[#0f172a]">Build → Build APK(s)</strong> to install
                directly on your dual-SIM handset.
              </p>
            </div>
          </div>
        </section>

        <section className="xl:col-span-5 bg-white border border-[#e2e8f0] rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#0f172a]">Required permissions</h3>
            <span className="text-xs font-mono text-[#64748b] tabular-nums">Room: {roomId}</span>
          </div>
          <ul className="divide-y divide-[#f1f5f9]">
            {PERMISSIONS.map((perm) => (
              <li key={perm.name} className="py-2.5 flex items-start gap-2.5">
                <CheckCircle2
                  className={`w-4 h-4 mt-0.5 shrink-0 ${
                    pairedDevice ? 'text-[#15803d]' : 'text-[#94a3b8]'
                  }`}
                />
                <div>
                  <p className="font-mono text-xs font-semibold text-[#0f172a]">{perm.name}</p>
                  <p className="text-xs text-[#64748b] mt-0.5">{perm.purpose}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {/* Included Project Files Viewer */}
      <section className="bg-white border border-[#e2e8f0] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#e2e8f0] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FileCode2 className="w-4 h-4 text-[#182235]" />
            <h3 className="text-sm font-semibold text-[#0f172a]">
              Included Kotlin & Gradle Source Files
            </h3>
          </div>
          <button
            type="button"
            onClick={handleCopyFile}
            disabled={!activeFile}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#cbd5e1] bg-white hover:bg-[#f8fafc] disabled:opacity-40 text-xs font-medium text-[#0f172a]"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#15803d]" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy File'}
          </button>
        </div>

        {loadingFiles ? (
          <div className="p-8 text-sm text-[#64748b]">Loading companion project files...</div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[380px]">
            <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-[#e2e8f0] bg-[#f8fafc] max-h-[420px] overflow-y-auto p-2 space-y-0.5">
              {files.map((file) => {
                const isSelected = activeFile?.path === file.path;
                return (
                  <button
                    key={file.path}
                    type="button"
                    onClick={() => setSelectedPath(file.path)}
                    className={`w-full text-left px-3 py-2 rounded-md font-mono text-[11px] truncate transition-colors ${
                      isSelected
                        ? 'bg-[#182235] text-white font-medium'
                        : 'text-[#334155] hover:bg-[#eef2f6]'
                    }`}
                  >
                    {file.path}
                  </button>
                );
              })}
            </div>
            <div className="lg:col-span-8 bg-[#0f172a] overflow-x-auto max-h-[420px] overflow-y-auto">
              <pre className="p-5 font-mono text-xs text-[#e2e8f0] leading-relaxed">
                <code>{activeFile?.content ?? ''}</code>
              </pre>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
