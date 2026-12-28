import { Check, Copy, RefreshCw, Smartphone, Unplug, X } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import type { PairedDevice } from '../types/dialbridge';

interface PairPhoneModalProps {
  open: boolean;
  onClose: () => void;
  roomId: string;
  pairingCode: string;
  pairedDevice: PairedDevice | null;
  onRotateCode: () => Promise<void>;
  onPairDevice: (payload: {
    name: string;
    model: string;
    androidVersion: string;
    sim1Carrier: string;
    sim1Number: string;
    sim2Carrier: string;
    sim2Number: string;
  }) => Promise<void>;
  onUnpairDevice: () => Promise<void>;
}

function buildQrGrid(seed: string): boolean[][] {
  const size = 21;
  const grid: boolean[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => false),
  );

  const placeFinder = (r0: number, c0: number) => {
    for (let r = 0; r < 7; r += 1) {
      for (let c = 0; c < 7; c += 1) {
        const border = r === 0 || r === 6 || c === 0 || c === 6;
        const center = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        grid[r0 + r][c0 + c] = border || center;
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      const inTopLeft = r < 8 && c < 8;
      const inTopRight = r < 8 && c >= size - 8;
      const inBottomLeft = r >= size - 8 && c < 8;
      if (inTopLeft || inTopRight || inBottomLeft) continue;
      hash ^= (r * 31 + c * 17) | 0;
      hash = Math.imul(hash, 16777619);
      grid[r][c] = (hash & 3) === 0 || (hash & 5) === 1;
    }
  }

  return grid;
}

export function PairPhoneModal({
  open,
  onClose,
  roomId,
  pairingCode,
  pairedDevice,
  onRotateCode,
  onPairDevice,
  onUnpairDevice,
}: PairPhoneModalProps) {
  const [name, setName] = useState('OnePlus 12R');
  const [sim1Carrier, setSim1Carrier] = useState('Jio True 5G');
  const [sim1Number, setSim1Number] = useState('+919800112233');
  const [sim2Carrier, setSim2Carrier] = useState('Airtel');
  const [sim2Number, setSim2Number] = useState('+919800445566');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const serverUrl =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : 'https://dialbridge.ai.studio';

  const qrMatrix = useMemo(
    () => buildQrGrid(`${roomId}:${pairingCode}`),
    [roomId, pairingCode],
  );

  if (!open) return null;

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(`${roomId} | ${pairingCode}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(serverUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleConnect = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onPairDevice({
        name: name.trim() || 'Android Companion',
        model: 'DialBridge APK v2.4',
        androidVersion: 'Android 14',
        sim1Carrier: sim1Carrier.trim() || 'SIM 1',
        sim1Number: sim1Number.trim() || '+919800112233',
        sim2Carrier: sim2Carrier.trim() || 'SIM 2',
        sim2Number: sim2Number.trim() || '+919800445566',
      });
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    try {
      await onUnpairDevice();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pair-modal-title"
    >
      <div className="bg-white border border-[#e2e8f0] rounded-xl w-full max-w-[680px] overflow-hidden shadow-xl">
        <div className="px-6 py-4 border-b border-[#e2e8f0] flex items-center justify-between">
          <div>
            <h2 id="pair-modal-title" className="text-lg font-semibold text-[#0f172a]">
              Pair Android Companion APK
            </h2>
            <p className="text-xs text-[#64748b]">
              Scan with the DialBridge Android app or connect a test device for this room.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close pairing dialog"
            className="w-9 h-9 inline-flex items-center justify-center rounded-md text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#0f172a]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 grid grid-cols-1 md:grid-cols-12 gap-6">
          <div className="md:col-span-5 flex flex-col items-center justify-center border border-[#e2e8f0] rounded-lg p-5 bg-[#f8fafc]">
            <svg
              viewBox="0 0 21 21"
              className="w-40 h-40 bg-white p-2 rounded border border-[#e2e8f0]"
              role="img"
              aria-label={`Pairing QR code for room ${roomId}`}
            >
              {qrMatrix.map((row, rIdx) =>
                row.map((on, cIdx) =>
                  on ? (
                    <rect
                      key={`${rIdx}-${cIdx}`}
                      x={cIdx}
                      y={rIdx}
                      width={1}
                      height={1}
                      fill="#0f172a"
                    />
                  ) : null,
                ),
              )}
            </svg>
            <div className="mt-4 text-center space-y-1">
              <p className="text-xs text-[#64748b]">Pairing Code</p>
              <p className="font-mono text-xl font-semibold tracking-widest text-[#0f172a] tabular-nums">
                {pairingCode}
              </p>
              <p className="text-xs font-mono text-[#64748b]">Room: {roomId}</p>
            </div>
            <div className="mt-3 w-full rounded-md border border-[#e2e8f0] bg-white px-2.5 py-2 flex items-center justify-between gap-2">
              <div className="min-w-0 text-left">
                <p className="text-[10px] font-medium text-[#64748b]">Server URL (no /v1)</p>
                <p className="font-mono text-[11px] text-[#0f172a] truncate">{serverUrl}</p>
              </div>
              <button
                type="button"
                onClick={handleCopyUrl}
                aria-label="Copy server URL"
                className="p-1.5 rounded border border-[#cbd5e1] text-[#334155] hover:bg-[#f1f5f9] shrink-0"
              >
                {copiedUrl ? <Check className="w-3 h-3 text-[#15803d]" /> : <Copy className="w-3 h-3" />}
              </button>
            </div>
            <div className="mt-4 flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyCode}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#cbd5e1] bg-white text-xs font-medium text-[#0f172a] hover:bg-[#f1f5f9]"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-[#15803d]" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={onRotateCode}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#cbd5e1] bg-white text-xs font-medium text-[#0f172a] hover:bg-[#f1f5f9]"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Rotate
              </button>
            </div>
          </div>

          <div className="md:col-span-7 flex flex-col justify-between">
            {pairedDevice ? (
              <div className="space-y-4">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-lg bg-[#ecfdf5] text-[#15803d] flex items-center justify-center shrink-0">
                    <Smartphone className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-[#0f172a]">{pairedDevice.name}</p>
                    <p className="text-xs text-[#64748b]">
                      Connected · {pairedDevice.androidVersion} · Battery {pairedDevice.battery}%
                    </p>
                  </div>
                </div>
                <div className="border-t border-[#e2e8f0] pt-4 space-y-2.5 text-sm">
                  <div className="flex justify-between gap-4">
                    <span className="text-[#64748b]">SIM 1</span>
                    <span className="font-mono text-[#0f172a] tabular-nums">
                      {pairedDevice.sim1.carrier} · {pairedDevice.sim1.number}
                    </span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-[#64748b]">SIM 2</span>
                    <span className="font-mono text-[#0f172a] tabular-nums">
                      {pairedDevice.sim2.carrier} · {pairedDevice.sim2.number}
                    </span>
                  </div>
                </div>
                <div className="pt-4 flex items-center justify-end gap-3">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleDisconnect}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#fecaca] bg-[#fef2f2] text-[#b91c1c] text-xs font-semibold hover:bg-[#fee2e2] disabled:opacity-60"
                  >
                    <Unplug className="w-4 h-4" />
                    Disconnect Phone
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleConnect} className="space-y-4">
                <div>
                  <label htmlFor="pair-device-name" className="block text-xs font-medium text-[#334155] mb-1">
                    Device name (connect in browser preview)
                  </label>
                  <input
                    id="pair-device-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full h-9 rounded-md border border-[#cbd5e1] px-3 text-sm text-[#0f172a] focus:border-[#182235] focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="pair-sim1-carrier" className="block text-xs font-medium text-[#334155] mb-1">
                      SIM 1 Carrier
                    </label>
                    <input
                      id="pair-sim1-carrier"
                      type="text"
                      value={sim1Carrier}
                      onChange={(e) => setSim1Carrier(e.target.value)}
                      className="w-full h-9 rounded-md border border-[#cbd5e1] px-3 text-sm text-[#0f172a] focus:border-[#182235] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="pair-sim1-num" className="block text-xs font-medium text-[#334155] mb-1">
                      SIM 1 Number
                    </label>
                    <input
                      id="pair-sim1-num"
                      type="text"
                      value={sim1Number}
                      onChange={(e) => setSim1Number(e.target.value)}
                      className="w-full h-9 rounded-md border border-[#cbd5e1] px-3 text-sm font-mono text-[#0f172a] focus:border-[#182235] focus:outline-none"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="pair-sim2-carrier" className="block text-xs font-medium text-[#334155] mb-1">
                      SIM 2 Carrier
                    </label>
                    <input
                      id="pair-sim2-carrier"
                      type="text"
                      value={sim2Carrier}
                      onChange={(e) => setSim2Carrier(e.target.value)}
                      className="w-full h-9 rounded-md border border-[#cbd5e1] px-3 text-sm text-[#0f172a] focus:border-[#182235] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="pair-sim2-num" className="block text-xs font-medium text-[#334155] mb-1">
                      SIM 2 Number
                    </label>
                    <input
                      id="pair-sim2-num"
                      type="text"
                      value={sim2Number}
                      onChange={(e) => setSim2Number(e.target.value)}
                      className="w-full h-9 rounded-md border border-[#cbd5e1] px-3 text-sm font-mono text-[#0f172a] focus:border-[#182235] focus:outline-none"
                    />
                  </div>
                </div>
                <p className="text-xs text-[#64748b]">
                  Pairing links this browser room to your Android companion so Dialer, Call
                  Queue, SMS, and REST API endpoints can operate immediately.
                </p>
                <div className="pt-1 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 rounded-lg border border-[#cbd5e1] text-xs font-medium text-[#334155] hover:bg-[#f1f5f9]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-4 py-2 rounded-lg bg-[#182235] hover:bg-[#0f172a] text-white text-xs font-semibold disabled:opacity-60"
                  >
                    {busy ? 'Connecting...' : 'Connect Phone'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
