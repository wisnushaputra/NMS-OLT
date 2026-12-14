import type { OltSummary, SyncLogRecord } from '@nms-olt/shared';
import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '../api/client';

export function SyncLogsPage({ olts }: { olts: OltSummary[] }) {
  const [oltIdFilter, setOltIdFilter] = useState('');
  const [logs, setLogs] = useState<SyncLogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.listSyncLogs(oltIdFilter ? Number(oltIdFilter) : undefined);
      setLogs(res.items);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [oltIdFilter]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Log Sinkronisasi</h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            Riwayat polling SNMP, Telnet, dan Cek Live ONU per perangkat OLT.
          </p>
        </div>

        <div className="flex items-end gap-2.5 flex-wrap">
          <div>
            <label htmlFor="log-olt-filter" className="block text-xs font-semibold mb-1">
              Filter OLT
            </label>
            <select
              id="log-olt-filter"
              value={oltIdFilter}
              onChange={(e) => setOltIdFilter(e.target.value)}
              className="min-h-[42px] px-3 rounded border text-sm"
              style={{
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                borderColor: 'var(--border-strong)'
              }}
            >
              <option value="">Semua OLT</option>
              {olts.map((o) => (
                <option key={o.id} value={String(o.id)}>
                  {o.name}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => void loadLogs()}
            className="min-h-[42px] px-4 rounded border text-sm font-medium"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)'
            }}
          >
            Muat Ulang
          </button>
        </div>
      </div>

      {loading && (
        <div
          role="status"
          className="rounded-md border p-8 text-center text-sm"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)'
          }}
        >
          Memuat riwayat sinkronisasi...
        </div>
      )}

      {!loading && error && (
        <div
          role="alert"
          className="rounded-md border p-5 flex items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--badge-crit-bg)',
            color: 'var(--badge-crit-fg)',
            borderColor: 'var(--badge-crit-border)'
          }}
        >
          <span className="text-sm font-medium">Gagal memuat log: {error}</span>
          <button
            type="button"
            onClick={() => void loadLogs()}
            className="min-h-[40px] px-4 rounded border text-sm font-semibold"
            style={{
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              borderColor: 'var(--border-strong)'
            }}
          >
            Coba Lagi
          </button>
        </div>
      )}

      {!loading && !error && logs.length === 0 && (
        <div
          className="rounded-md border p-8 text-center text-sm"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)'
          }}
        >
          Belum ada riwayat sinkronisasi tercatat.
        </div>
      )}

      {!loading && !error && logs.length > 0 && (
        <div
          className="rounded-md border overflow-x-auto"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)'
          }}
        >
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr
                className="border-b text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)'
                }}
              >
                <th className="py-3 px-3">Waktu</th>
                <th className="py-3 px-3">OLT</th>
                <th className="py-3 px-3">Jenis</th>
                <th className="py-3 px-3">Protokol</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-3">ONU</th>
                <th className="py-3 px-3">Durasi</th>
                <th className="py-3 px-3">Keterangan</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {logs.map((log) => (
                <tr key={log.id}>
                  <td className="py-2.5 px-3 whitespace-nowrap font-mono-telemetry text-xs">
                    {new Date(log.startedAt).toLocaleString('id-ID')}
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap font-medium">{log.oltName}</td>
                  <td className="py-2.5 px-3 whitespace-nowrap text-xs">{log.syncType}</td>
                  <td className="py-2.5 px-3 whitespace-nowrap font-mono-telemetry text-xs">
                    {log.protocolUsed}
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <span
                      className="inline-block px-2 py-0.5 rounded border text-xs font-semibold"
                      style={
                        log.status === 'success'
                          ? {
                              backgroundColor: 'var(--badge-online-bg)',
                              color: 'var(--badge-online-fg)',
                              borderColor: 'var(--badge-online-border)'
                            }
                          : log.status === 'failed'
                            ? {
                                backgroundColor: 'var(--badge-crit-bg)',
                                color: 'var(--badge-crit-fg)',
                                borderColor: 'var(--badge-crit-border)'
                              }
                            : {
                                backgroundColor: 'var(--badge-warn-bg)',
                                color: 'var(--badge-warn-fg)',
                                borderColor: 'var(--badge-warn-border)'
                              }
                      }
                    >
                      {log.status}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap font-mono-telemetry">
                    {log.onuCount}
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap font-mono-telemetry text-xs">
                    {log.durationMs !== null ? `${log.durationMs} ms` : '--'}
                  </td>
                  <td className="py-2.5 px-3 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {log.message || '--'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
