import type { OltPonOverviewResponse, OltSummary, PonPortHealth, PonPortStatusRecord } from '@nms-olt/shared';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { apiClient } from '../api/client';
import type { ToastInput } from '../components/ToastViewport';
import {
  Empty,
  FilterTabs,
  LoadError,
  Loading,
  NoOlts,
  OltSelect,
  OnlineBar,
  PageHeader,
  rowClick,
  type NoOltActions
} from '../components/ui';
import { useSyncOlt } from '../utils/useSyncOlt';

interface OltPonStatusPageProps extends NoOltActions {
  olts: OltSummary[];
  dataRevision: number;
  viewSwitch: ReactNode;
  onInspectPonOnus: (oltId: number, ponKey: string) => void;
  onSyncedOlt: () => Promise<void>;
  onNotify: (toast: ToastInput) => void;
}

type Filter = 'ALL' | PonPortHealth;

const HEALTH: Record<PonPortHealth, { label: string; glyph: string; color: string }> = {
  PON_DOWN: { label: 'Mati', glyph: '\u2715', color: 'var(--badge-crit-fg)' },
  DEGRADED: { label: 'Gangguan', glyph: '\u25B2', color: 'var(--badge-warn-fg)' },
  HEALTHY: { label: 'Normal', glyph: '\u25CF', color: 'var(--badge-online-fg)' }
};

function Count({ value, tone }: { value: number; tone?: 'crit' | 'warn' }) {
  if (value === 0) return <span className="muted">0</span>;
  return <span style={tone && { color: `var(--badge-${tone}-fg)` }}>{value}</span>;
}

export function OltPonStatusPage({
  olts,
  dataRevision,
  viewSwitch,
  onInspectPonOnus,
  onSyncedOlt,
  onNotify,
  ...noOltActions
}: OltPonStatusPageProps) {
  const [oltId, setOltId] = useState('');
  const [filter, setFilter] = useState<Filter>('ALL');
  const [overview, setOverview] = useState<OltPonOverviewResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setOverview(await apiClient.getOltPonStatus());
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      if (!document.hidden) void load();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [load, dataRevision]);

  const { syncingId, sync } = useSyncOlt(onNotify, async () => {
    await Promise.all([onSyncedOlt(), load()]);
  });

  const inScope = (overview?.olts ?? []).filter((o) => !oltId || o.oltId === Number(oltId));
  const pons = inScope.flatMap((o) => o.pons);
  const countOf = (health: PonPortHealth) => pons.filter((p) => p.health === health).length;
  const visible = inScope
    .map((olt) => ({ olt, pons: olt.pons.filter((p) => filter === 'ALL' || p.health === filter) }))
    .filter((entry) => filter === 'ALL' || entry.pons.length > 0);

  return (
    <div className="space-y-4">
      <PageHeader title="Status PON">{viewSwitch}</PageHeader>

      {error && <LoadError what="status PON" error={error} onRetry={() => void load()} />}
      {!overview && !error && <Loading>Memuat status PON...</Loading>}
      {overview && overview.olts.length === 0 && <NoOlts {...noOltActions} />}

      {overview && overview.olts.length > 0 && (
        <>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <FilterTabs<Filter>
              label="Kondisi port PON"
              value={filter}
              onChange={setFilter}
              items={[
                { id: 'ALL', label: 'Semua', count: pons.length },
                { id: 'PON_DOWN', label: 'Mati', count: countOf('PON_DOWN'), tone: 'crit', title: 'Tidak ada ONU yang online' },
                { id: 'DEGRADED', label: 'Gangguan', count: countOf('DEGRADED'), tone: 'warn' },
                { id: 'HEALTHY', label: 'Normal', count: countOf('HEALTHY') }
              ]}
            />
            <OltSelect olts={olts} value={oltId} onChange={setOltId} />
          </div>

          {visible.length === 0 && (
            <Empty
              title={
                filter === 'PON_DOWN'
                  ? 'Tidak ada port PON yang mati'
                  : filter === 'DEGRADED'
                    ? 'Tidak ada port PON yang gangguan'
                    : 'Tidak ada port PON di kondisi ini'
              }
            />
          )}

          {visible.map(({ olt, pons: rows }) => (
            <section key={olt.oltId} aria-label={olt.oltName} className="panel overflow-hidden">
              <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-semibold">{olt.oltName}</h2>
                  <p className="text-[13px] muted tabular-nums">
                    {olt.onlineCount.toLocaleString('id-ID')} dari {olt.totalOnus.toLocaleString('id-ID')} ONU online
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={syncingId !== null}
                  onClick={() => void sync(olt.oltId, olt.oltName)}
                >
                  {syncingId === olt.oltId ? 'Menyinkronkan...' : 'Sync'}
                </button>
              </div>
              {olt.lastSyncError && (
                <div className="notice notice-crit mx-4 mb-3">Sync terakhir gagal: {olt.lastSyncError}</div>
              )}
              {olt.pons.length === 0 ? (
                <p className="px-4 pb-4 text-sm muted">Belum ada data. Tekan Sync untuk membaca port PON.</p>
              ) : (
                <PonTable pons={rows} onOpen={(ponKey) => onInspectPonOnus(olt.oltId, ponKey)} />
              )}
            </section>
          ))}
        </>
      )}
    </div>
  );
}

function PonTable({ pons, onOpen }: { pons: PonPortStatusRecord[]; onOpen: (ponKey: string) => void }) {
  return (
    <div className="overflow-x-auto border-t" style={{ borderColor: 'var(--border-subtle)' }}>
      <table className="data-table">
        <thead>
          <tr>
            <th>Port PON</th>
            <th>Kondisi</th>
            <th className="lg:w-[34%]">Online / total</th>
            <th className="hidden md:table-cell text-right">LOS</th>
            <th className="hidden md:table-cell text-right">DyingGasp</th>
            <th className="hidden md:table-cell text-right">Offline</th>
            <th className="hidden md:table-cell text-right">Redaman kritis</th>
            <th className="hidden md:table-cell text-right">Rata-rata redaman</th>
          </tr>
        </thead>
        <tbody>
          {pons.map((pon) => {
            const health = HEALTH[pon.health];
            return (
              <tr key={pon.ponKey} data-clickable onClick={rowClick(() => onOpen(pon.ponKey))}>
                <td>
                  <button
                    type="button"
                    className="font-mono-telemetry font-medium min-h-[28px]"
                    title={`Lihat ${pon.totalOnus} ONU di port ini`}
                    onClick={() => onOpen(pon.ponKey)}
                  >
                    {pon.ponKey}
                  </button>
                </td>
                <td className="whitespace-nowrap text-[13px] font-medium" style={{ color: health.color }}>
                  <span aria-hidden="true" className="inline-block w-4 text-[10px]">
                    {health.glyph}
                  </span>
                  <span title={pon.downIndication ?? undefined}>{health.label}</span>
                </td>
                <td>
                  <OnlineBar
                    online={pon.onlineCount}
                    los={pon.losCount}
                    dyingGasp={pon.dyingGaspCount}
                    offline={pon.offlineCount}
                    total={pon.totalOnus}
                  />
                </td>
                <td className="hidden md:table-cell text-right tabular-nums">
                  <Count value={pon.losCount} tone="crit" />
                </td>
                <td className="hidden md:table-cell text-right tabular-nums">
                  <Count value={pon.dyingGaspCount} tone="warn" />
                </td>
                <td className="hidden md:table-cell text-right tabular-nums">
                  <Count value={pon.offlineCount} />
                </td>
                <td className="hidden md:table-cell text-right tabular-nums">
                  <Count value={pon.criticalOpticalCount} tone="crit" />
                </td>
                <td className="hidden md:table-cell text-right tabular-nums whitespace-nowrap">
                  {pon.avgRxPowerDbm !== null ? `${pon.avgRxPowerDbm.toFixed(2)} dBm` : <span className="muted">-</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
