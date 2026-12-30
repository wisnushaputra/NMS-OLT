import type { UnconfiguredOnuResponse } from '@nms-olt/shared';
import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '../api/client';
import { StatusBadge } from '../components/StatusBadge';
import type { ToastInput } from '../components/ToastViewport';
import { CopyButton, Empty, LoadError, Loading, OltSelect, PageHeader, timeAgo } from '../components/ui';

const REFRESH_MS = 30_000;

interface UnconfiguredPageProps {
  onCountChange: (count: number) => void;
  onInspectOnu: (oltId: number, onuKey: string) => void;
  onGoToOlts: () => void;
  onNotify: (toast: ToastInput) => void;
}

export function UnconfiguredPage({
  onCountChange,
  onInspectOnu,
  onGoToOlts,
  onNotify
}: UnconfiguredPageProps) {
  const [data, setData] = useState<UnconfiguredOnuResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [oltId, setOltId] = useState('');

  const apply = useCallback(
    (res: UnconfiguredOnuResponse) => {
      setData(res);
      setError(null);
      onCountChange(res.items.length);
    },
    [onCountChange]
  );

  const load = useCallback(async () => {
    try {
      apply(await apiClient.listUnconfiguredOnus());
    } catch (err) {
      setError((err as Error).message);
    }
  }, [apply]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  const handleScan = async () => {
    setScanning(true);
    try {
      const res = await apiClient.scanUnconfiguredOnus(oltId ? Number(oltId) : undefined);
      apply(res);
      const inScope = res.scans.filter((s) => !oltId || s.oltId === Number(oltId));
      const failed = inScope.filter((s) => s.error).length;
      const count = res.items.filter((i) => !oltId || i.oltId === Number(oltId)).length;
      onNotify({
        tone: failed > 0 ? 'warning' : 'success',
        title: 'Pemindaian selesai',
        detail: `${count} modem belum terkonfigurasi${failed > 0 ? `, ${failed} OLT gagal dipindai` : ''}.`
      });
    } catch (err) {
      onNotify({ tone: 'error', title: 'Pemindaian gagal', detail: (err as Error).message });
    } finally {
      setScanning(false);
    }
  };

  const matches = (id: number) => !oltId || id === Number(oltId);
  const items = data?.items.filter((i) => matches(i.oltId)) ?? [];
  const scans = data?.scans.filter((s) => matches(s.oltId)) ?? [];
  const failedScans = scans.filter((s) => s.error);
  const unsupported = scans.filter((s) => !s.supported);
  const pending = scans.filter((s) => s.supported && !s.scannedAt && !s.error);
  const verified = scans.filter((s) => s.supported && s.scannedAt && !s.error);
  const oldestScan = verified.map((s) => s.scannedAt!).sort()[0];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Modem Baru"
        note={`Terpasang di port PON, tetapi belum didaftarkan di OLT.${oldestScan ? ` Dipindai ${timeAgo(oldestScan)}.` : ''}`}
      >
        {data && data.scans.length > 0 && (
          <>
            <OltSelect
              olts={data.scans.map((s) => ({ id: s.oltId, name: s.oltName }))}
              value={oltId}
              onChange={setOltId}
            />
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void handleScan()}
              disabled={scanning || !scans.some((s) => s.supported)}
            >
              {scanning ? 'Memindai...' : 'Pindai sekarang'}
            </button>
          </>
        )}
      </PageHeader>

      {error && <LoadError what="daftar modem" error={error} onRetry={() => void load()} />}

      {failedScans.length > 0 && (
        <div role="status" className="notice notice-warn">
          <p className="font-semibold">
            {failedScans.length} OLT gagal dipindai, jadi modem barunya mungkin belum terlihat:
          </p>
          <ul className="mt-1.5 space-y-1">
            {failedScans.map((s) => (
              <li key={s.oltId}>
                {s.oltName}: {s.error}
              </li>
            ))}
          </ul>
        </div>
      )}

      {!data && !error && <Loading>Memuat daftar modem...</Loading>}

      {data && data.scans.length === 0 && (
        <Empty title="Belum ada OLT aktif">
          <button type="button" className="btn" onClick={onGoToOlts}>
            Buka Daftar OLT
          </button>
        </Empty>
      )}

      {data && data.scans.length > 0 && items.length === 0 && (
        <Empty title={verified.length > 0 ? 'Tidak ada modem yang menunggu' : 'Belum ada hasil pemindaian'}>
          {verified.length > 0 && <p>{verified.length} OLT sudah dipindai. Tekan Pindai sekarang untuk memeriksa lagi.</p>}
        </Empty>
      )}

      {items.length > 0 && (
        <div className="panel overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>SN modem</th>
                <th>Terdeteksi di</th>
                <th className="hidden md:table-cell">Tipe</th>
                <th className="hidden md:table-cell">Sejak</th>
                <th>Sudah terdaftar di</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td className="whitespace-nowrap">
                    <span className="font-mono-telemetry font-medium">{item.serialNumber}</span>
                    <CopyButton value={item.serialNumber} label="SN modem" />
                  </td>
                  <td>
                    <span className="font-medium">{item.oltName}</span>
                    <div className="text-[13px] muted">
                      PON <span className="font-mono-telemetry">{item.ponKey}</span>
                    </div>
                  </td>
                  <td className="hidden md:table-cell">{item.model ?? <span className="muted">-</span>}</td>
                  <td className="hidden md:table-cell whitespace-nowrap">{timeAgo(item.firstSeenAt)}</td>
                  <td>
                    {item.registeredAt.length === 0 ? (
                      <span className="muted">Tidak ada</span>
                    ) : (
                      <ul className="space-y-1.5">
                        {item.registeredAt.map((r) => (
                          <li key={`${r.oltId}-${r.onuKey}`} className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                            <button
                              type="button"
                              onClick={() => onInspectOnu(r.oltId, r.onuKey)}
                              className="text-left underline underline-offset-2"
                              style={{ color: 'var(--accent-link)' }}
                            >
                              {r.name || r.onuKey}
                            </button>
                            <StatusBadge status={r.status} />
                            <span className="w-full text-[13px] muted">
                              <span className="font-mono-telemetry">{r.onuKey}</span> di {r.oltName}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {(unsupported.length > 0 || pending.length > 0) && (
        <p className="text-[13px] muted">
          {pending.length > 0 && `Belum dipindai: ${pending.map((s) => s.oltName).join(', ')}. `}
          {unsupported.length > 0 &&
            `Tidak bisa dipindai karena tanpa Telnet: ${unsupported.map((s) => s.oltName).join(', ')}.`}
        </p>
      )}
    </div>
  );
}
