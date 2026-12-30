import type { OltSummary, SyncLogRecord, SyncType } from '@nms-olt/shared';
import { useEffect, useState, type ReactNode } from 'react';
import { apiClient } from '../api/client';
import { Empty, formatDateTime, LoadError, Loading, OltSelect, PageHeader } from '../components/ui';

const TYPE_LABEL: Record<SyncType, string> = {
  full: 'Baca semua data',
  status: 'Cek status ONU',
  wan_ip_batch: 'Baca IP remote',
  single_onu: 'Cek Live',
  onu_restart: 'Restart modem',
  unconfigured_scan: 'Cari modem baru',
  connection_test: 'Uji koneksi'
};

const RESULT: Record<string, { label: string; color: string }> = {
  success: { label: 'Berhasil', color: 'var(--badge-online-fg)' },
  failed: { label: 'Gagal', color: 'var(--badge-crit-fg)' },
  running: { label: 'Berjalan', color: 'var(--badge-warn-fg)' }
};

export function SyncLogsPage({ olts, viewSwitch }: { olts: OltSummary[]; viewSwitch: ReactNode }) {
  const [oltId, setOltId] = useState('');
  const [syncType, setSyncType] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [reload, setReload] = useState(0);
  const [failedOnly, setFailedOnly] = useState(false);
  const [logs, setLogs] = useState<SyncLogRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    let current = true;
    const load = async () => {
      try {
        const status = failedOnly ? 'failed' : '';
        const { items } = await apiClient.listSyncLogs({ oltId, syncType, status, search });
        if (!current) return;
        setLogs(items);
        setError(null);
      } catch (err) {
        if (current) setError((err as Error).message);
      }
    };
    void load();
    const timer = window.setInterval(() => {
      if (!document.hidden) void load();
    }, 15_000);
    return () => {
      current = false;
      window.clearInterval(timer);
    };
  }, [oltId, syncType, failedOnly, search, reload]);

  const filtered = Boolean(oltId || syncType || failedOnly || search);

  return (
    <div className="space-y-4">
      <PageHeader title="Daftar OLT">{viewSwitch}</PageHeader>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5 text-sm">
        <input
          type="search"
          className="field w-full sm:w-72"
          placeholder="Cari command atau keterangan"
          aria-label="Cari command atau keterangan"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
        />
        <OltSelect olts={olts} value={oltId} onChange={setOltId} />
        <select
          className="field w-auto"
          aria-label="Aktivitas"
          value={syncType}
          onChange={(e) => setSyncType(e.target.value)}
        >
          <option value="">Semua aktivitas</option>
          {Object.entries(TYPE_LABEL).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <label className="inline-flex items-center gap-2 min-h-[40px] cursor-pointer">
          <input
            type="checkbox"
            checked={failedOnly}
            onChange={(e) => setFailedOnly(e.target.checked)}
            className="w-4 h-4"
          />
          Hanya yang gagal
        </label>
        {logs && logs.length > 0 && <span className="muted sm:ml-auto">{logs.length} catatan terakhir</span>}
      </div>

      {error && <LoadError what="riwayat sync" error={error} onRetry={() => setReload((n) => n + 1)} />}
      {!logs && !error && <Loading>Memuat riwayat sync...</Loading>}
      {logs && logs.length === 0 && (
        <Empty
          title={filtered ? 'Tidak ada catatan yang cocok' : 'Belum ada riwayat sync'}
        />
      )}

      {logs && logs.length > 0 && (
        <div className="panel overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Waktu</th>
                <th className="hidden md:table-cell">OLT</th>
                <th className="hidden md:table-cell">Aktivitas</th>
                <th>Hasil</th>
                <th className="hidden md:table-cell text-right">ONU</th>
                <th className="hidden md:table-cell text-right">Durasi</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log) => {
                const result = RESULT[log.status] ?? { label: log.status, color: 'inherit' };
                return (
                  <tr key={log.id}>
                    <td className="md:whitespace-nowrap tabular-nums muted">{formatDateTime(log.startedAt)}</td>
                    <td className="hidden md:table-cell font-medium">{log.oltName}</td>
                    <td className="hidden md:table-cell">{TYPE_LABEL[log.syncType] ?? log.syncType}</td>
                    <td>
                      <div className="md:hidden">
                        <span className="font-medium">{log.oltName}</span>, {TYPE_LABEL[log.syncType] ?? log.syncType}
                      </div>
                      <span className="font-medium" style={{ color: result.color }}>
                        {result.label}
                      </span>
                      {log.message && (
                        <div className="text-[13px] break-words max-w-[520px]">{log.message}</div>
                      )}
                      {log.commands.length > 0 && (
                        <details className="mt-1 max-w-[520px]" open={log.syncType === 'onu_restart'}>
                          <summary className="cursor-pointer text-[13px] muted">
                            {log.commands.length} command ke OLT
                          </summary>
                          <pre className="mt-1 max-h-72 overflow-auto text-xs font-mono-telemetry whitespace-pre-wrap break-all">
                            {log.commands.join('\n')}
                          </pre>
                        </details>
                      )}
                    </td>
                    <td className="hidden md:table-cell text-right tabular-nums">
                      {log.onuCount.toLocaleString('id-ID')}
                    </td>
                    <td className="hidden md:table-cell text-right tabular-nums whitespace-nowrap">
                      {log.durationMs !== null ? `${(log.durationMs / 1000).toLocaleString('id-ID', { maximumFractionDigits: 1 })} dtk` : '-'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
