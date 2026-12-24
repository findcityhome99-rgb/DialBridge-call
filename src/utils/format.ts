export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatTimeAgo(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function csvCell(value: unknown): string {
  const str = String(value ?? '');
  return `"${str.replace(/"/g, '""')}"`;
}

export function parseRecipientLines(raw: string): Array<{ number: string; name: string }> {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const seen = new Set<string>();
  const results: Array<{ number: string; name: string }> = [];

  for (const line of lines) {
    const parts = line.split(/[,\t;]/).map((p) => p.trim());
    const rawNumber = parts[0] ?? '';
    const hasPlus = rawNumber.startsWith('+');
    const digits = rawNumber.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) continue;
    const normalized = hasPlus ? `+${digits}` : digits;
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    results.push({
      number: normalized,
      name: (parts[1] ?? '').slice(0, 60),
    });
  }

  return results;
}
