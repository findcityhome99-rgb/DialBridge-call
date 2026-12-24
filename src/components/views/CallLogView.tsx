import { Download, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { CallLogRecord } from '../../types/dialbridge';
import { csvCell, formatDateTime, formatDuration } from '../../utils/format';

interface CallLogViewProps {
  callsLog: CallLogRecord[];
}

type LogFilter = 'all' | 'outgoing' | 'incoming' | 'queue' | 'ai-agent' | 'api';

const FILTERS: Array<{ id: LogFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'outgoing', label: 'Outgoing' },
  { id: 'incoming', label: 'Incoming' },
  { id: 'queue', label: 'Call Queue' },
  { id: 'ai-agent', label: 'AI Agent' },
  { id: 'api', label: 'REST API' },
];

export function CallLogView({ callsLog }: CallLogViewProps) {
  const [filter, setFilter] = useState<LogFilter>('all');
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return callsLog.filter((item) => {
      if (filter === 'outgoing' && item.direction !== 'outgoing') return false;
      if (filter === 'incoming' && item.direction !== 'incoming') return false;
      if ((filter === 'queue' || filter === 'ai-agent' || filter === 'api') && item.source !== filter) {
        return false;
      }
      if (!q) return true;
      return (
        item.number.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        (item.dtmfAction ?? '').toLowerCase().includes(q) ||
        (item.aiIntent ?? '').toLowerCase().includes(q)
      );
    });
  }, [callsLog, filter, query]);

  const handleExportCsv = () => {
    const header = ['Timestamp', 'Name', 'Number', 'Direction', 'SIM', 'Source', 'Status', 'DurationSec', 'DTMF', 'Notes'];
    const rows = filtered.map((c) => [
      csvCell(c.timestamp),
      csvCell(c.name),
      csvCell(c.number),
      csvCell(c.direction),
      csvCell(`SIM ${c.simSlot}`),
      csvCell(c.source),
      csvCell(c.status),
      csvCell(c.durationSec),
      csvCell(c.dtmfKey ?? ''),
      csvCell(c.aiIntent || c.dtmfAction || c.transcriptSummary || ''),
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `dialbridge-call-log-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="bg-white border border-[#e2e8f0] rounded-xl overflow-hidden">
      <div className="p-5 border-b border-[#e2e8f0] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#f1f5f9] rounded-lg">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                filter === f.id
                  ? 'bg-white text-[#0f172a] shadow-sm'
                  : 'text-[#64748b] hover:text-[#0f172a]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 text-[#94a3b8] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, number, note..."
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-[#cbd5e1] text-xs text-[#0f172a] focus:border-[#182235] focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-lg border border-[#cbd5e1] bg-white hover:bg-[#f8fafc] disabled:opacity-40 text-xs font-medium text-[#0f172a] whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="px-6 py-12 text-center text-sm text-[#64748b]">
          No call records match the current filter.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#f8fafc] text-left text-xs font-medium text-[#64748b] border-b border-[#e2e8f0]">
              <tr>
                <th className="px-5 py-3">Contact</th>
                <th className="px-4 py-3">Direction</th>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">SIM</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">IVR / AI Note</th>
                <th className="px-4 py-3 text-right">Duration</th>
                <th className="px-5 py-3 text-right">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f1f5f9]">
              {filtered.map((call) => (
                <tr key={call.id} className="hover:bg-[#f8fafc]">
                  <td className="px-5 py-3">
                    <p className="font-medium text-[#0f172a] whitespace-nowrap">{call.name}</p>
                    <p className="text-xs font-mono text-[#64748b] tabular-nums">{call.number}</p>
                  </td>
                  <td className="px-4 py-3 text-xs text-[#334155] capitalize whitespace-nowrap">
                    {call.direction}
                  </td>
                  <td className="px-4 py-3 text-xs text-[#475569] whitespace-nowrap">
                    {call.source}
                  </td>
                  <td className="px-4 py-3 text-xs font-mono text-[#475569] tabular-nums whitespace-nowrap">
                    SIM {call.simSlot}
                  </td>
                  <td className="px-4 py-3 text-xs font-medium text-[#0f172a] capitalize whitespace-nowrap">
                    {call.status}
                  </td>
                  <td className="px-4 py-3 text-xs text-[#475569] max-w-[260px]">
                    {call.dtmfKey
                      ? `Pressed ${call.dtmfKey} · ${call.dtmfAction ?? ''}`
                      : call.aiIntent
                        ? `${call.aiIntent}${call.transcriptSummary ? ` — ${call.transcriptSummary}` : ''}`
                        : '—'}
                  </td>
                  <td className="px-4 py-3 text-xs font-mono text-right text-[#334155] tabular-nums whitespace-nowrap">
                    {formatDuration(call.durationSec)}
                  </td>
                  <td className="px-5 py-3 text-xs text-right text-[#64748b] tabular-nums whitespace-nowrap">
                    {formatDateTime(call.timestamp)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
