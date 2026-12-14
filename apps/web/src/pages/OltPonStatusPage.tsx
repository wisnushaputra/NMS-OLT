import type {
  OltBrand,
  OltHealthStatus,
  OltPonOverviewResponse,
  OltSummary,
  PonPortHealth
} from '@nms-olt/shared';
import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '../api/client';
import type { ToastInput } from '../components/ToastViewport';

interface OltPonStatusPageProps {
  olts: OltSummary[];
  dataRevision: number;
  onInspectPonOnus: (oltId: number, ponKey: string) => void;
  onGoToOlts: () => void;
  onSeedSimulator: () => Promise<void>;
  seedingSimulator: boolean;
  onSyncedOlt: () => Promise<void>;
  onNotify: (toast: ToastInput) => void;
}

const OLT_HEALTH_META: Record<
  OltHealthStatus,
  { label: string; bg: string; fg: string; border: string }
> = {
  HEALTHY: {
    label: 'Normal',
    bg: 'var(--badge-online-bg)',
    fg: 'var(--badge-online-fg)',
    border: 'var(--badge-online-border)'
  },
  DEGRADED: {
    label: 'Ada PON Bermasalah',
    bg: 'var(--badge-warn-bg)',
    fg: 'var(--badge-warn-fg)',
    border: 'var(--badge-warn-border)'
  },
  DOWN: {
    label: 'Gagal Sync / Down',
    bg: 'var(--badge-crit-bg)',
    fg: 'var(--badge-crit-fg)',
    border: 'var(--badge-crit-border)'
  },
  UNKNOWN: {
    label: 'Belum Sync',
    bg: 'var(--badge-off-bg)',
    fg: 'var(--badge-off-fg)',
    border: 'var(--badge-off-border)'
  }
};

const PON_HEALTH_META: Record<
  PonPortHealth,
  { label: string; bg: string; fg: string; border: string }
> = {
  PON_DOWN: {
    label: 'PON MATI',
    bg: 'var(--badge-crit-bg)',
    fg: 'var(--badge-crit-fg)',
    border: 'var(--badge-crit-border)'
  },
  DEGRADED: {
    label: 'Gangguan',
    bg: 'var(--badge-warn-bg)',
    fg: 'var(--badge-warn-fg)',
    border: 'var(--badge-warn-border)'
  },
  HEALTHY: {
    label: 'Normal',
    bg: 'var(--badge-online-bg)',
    fg: 'var(--badge-online-fg)',
    border: 'var(--badge-online-border)'
  }
};

export function OltPonStatusPage({
  olts,
  dataRevision,
  onInspectPonOnus,
  onGoToOlts,
  onSeedSimulator,
  seedingSimulator,
  onSyncedOlt,
  onNotify
}: OltPonStatusPageProps) {
  const [oltIdFilter, setOltIdFilter] = useState('');
  const [brandFilter, setBrandFilter] = useState('');
  const [ponHealthFilter, setPonHealthFilter] = useState<PonPortHealth | ''>('');

  const [overview, setOverview] = useState<OltPonOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncingOltId, setSyncingOltId] = useState<number | null>(null);

  const loadPonStatus = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getOltPonStatus({
        oltId: oltIdFilter ? Number(oltIdFilter) : undefined,
        brand: (brandFilter as OltBrand) || undefined,
        ponHealth: ponHealthFilter || undefined
      });
      setOverview(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [oltIdFilter, brandFilter, ponHealthFilter]);

  useEffect(() => {
    void loadPonStatus();
  }, [loadPonStatus, dataRevision]);

  const handleSyncOlt = async (oltId: number, oltName: string) => {
    setSyncingOltId(oltId);
    try {
      const res = await apiClient.syncOltNow(oltId);
      await onSyncedOlt();
      await loadPonStatus();

      if (res.ok && res.protocolUsed === 'skipped') {
        onNotify({
          tone: 'warning',
          title: `Sync ${oltName} sedang berjalan`,
          detail: res.message
        });
      } else if (res.ok) {
        onNotify({
          tone: 'success',
          title: `Sync OLT ${oltName} selesai`,
          detail: `${res.onuCount.toLocaleString('id-ID')} ONU tersinkronisasi (${(res.durationMs / 1000).toFixed(1)} dtk)`
        });
      } else {
        onNotify({
          tone: 'error',
          title: `Sync OLT ${oltName} gagal`,
          detail: res.message
        });
      }
    } catch (err) {
      onNotify({
        tone: 'error',
        title: `Sync OLT ${oltName} gagal`,
        detail: (err as Error).message
      });
    } finally {
      setSyncingOltId(null);
    }
  };

  const resetFilters = () => {
    setOltIdFilter('');
    setBrandFilter('');
    setPonHealthFilter('');
  };

  const summary = overview?.summary ?? {
    totalOlts: 0,
    oltDownCount: 0,
    oltDegradedCount: 0,
    totalPons: 0,
    downPons: 0,
    degradedPons: 0,
    healthyPons: 0
  };

  const kpiItems: Array<{
    key: string;
    label: string;
    value: number;
    active: boolean;
    clickable: boolean;
    onClick?: () => void;
    highlightCrit?: boolean;
  }> = [
    {
      key: 'totalOlts',
      label: 'Total OLT',
      value: summary.totalOlts,
      active: false,
      clickable: false
    },
    {
      key: 'oltDown',
      label: 'OLT Gagal Sync',
      value: summary.oltDownCount,
      active: false,
      clickable: false,
      highlightCrit: summary.oltDownCount > 0
    },
    {
      key: 'totalPons',
      label: 'Total PON Port',
      value: summary.totalPons,
      active: ponHealthFilter === '',
      clickable: true,
      onClick: () => setPonHealthFilter('')
    },
    {
      key: 'downPons',
      label: 'PON Mati',
      value: summary.downPons,
      active: ponHealthFilter === 'PON_DOWN',
      clickable: true,
      onClick: () =>
        setPonHealthFilter((prev) => (prev === 'PON_DOWN' ? '' : 'PON_DOWN')),
      highlightCrit: summary.downPons > 0
    },
    {
      key: 'degradedPons',
      label: 'PON Gangguan',
      value: summary.degradedPons,
      active: ponHealthFilter === 'DEGRADED',
      clickable: true,
      onClick: () =>
        setPonHealthFilter((prev) => (prev === 'DEGRADED' ? '' : 'DEGRADED'))
    },
    {
      key: 'healthyPons',
      label: 'PON Normal',
      value: summary.healthyPons,
      active: ponHealthFilter === 'HEALTHY',
      clickable: true,
      onClick: () =>
        setPonHealthFilter((prev) => (prev === 'HEALTHY' ? '' : 'HEALTHY'))
    }
  ];

  const selectStyle = {
    backgroundColor: 'var(--bg-surface)',
    color: 'var(--text-primary)',
    borderColor: 'var(--border-strong)'
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Status OLT & PON Port</h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            Pantau kesehatan setiap OLT dan port GPON untuk mendeteksi jika ada 1 PON yang mati atau gangguan massal.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadPonStatus()}
          className="min-h-[44px] px-4 py-2 rounded-md border text-sm font-medium"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)'
          }}
        >
          Muat Ulang Status
        </button>
      </div>

      {/* Summary Strip */}
      <section
        aria-label="Ringkasan kesehatan OLT dan PON"
        className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3"
      >
        {kpiItems.map((card) => {
          const baseStyle = {
            backgroundColor: card.highlightCrit ? 'var(--badge-crit-bg)' : 'var(--bg-surface)',
            color: card.highlightCrit ? 'var(--badge-crit-fg)' : 'var(--text-primary)',
            borderColor: card.active
              ? 'var(--accent)'
              : card.highlightCrit
                ? 'var(--badge-crit-border)'
                : 'var(--border-subtle)',
            boxShadow: card.active ? 'inset 0 0 0 1px var(--accent)' : undefined
          };

          if (!card.clickable) {
            return (
              <div key={card.key} className="rounded-md border p-3.5 min-h-[76px]" style={baseStyle}>
                <span
                  className="text-xs font-medium block"
                  style={{ color: card.highlightCrit ? 'var(--badge-crit-fg)' : 'var(--text-secondary)' }}
                >
                  {card.label}
                </span>
                <span className="text-2xl font-bold font-mono-telemetry mt-1 block">
                  {card.value.toLocaleString('id-ID')}
                </span>
              </div>
            );
          }

          return (
            <button
              key={card.key}
              type="button"
              onClick={card.onClick}
              aria-pressed={card.active}
              className="text-left rounded-md border p-3.5 min-h-[76px] transition-colors"
              style={baseStyle}
            >
              <span
                className="text-xs font-medium block"
                style={{ color: card.highlightCrit ? 'var(--badge-crit-fg)' : 'var(--text-secondary)' }}
              >
                {card.label}
              </span>
              <span className="text-2xl font-bold font-mono-telemetry mt-1 block">
                {card.value.toLocaleString('id-ID')}
              </span>
            </button>
          );
        })}
      </section>

      {/* Filter Bar */}
      <section
        aria-label="Filter status OLT dan PON"
        className="rounded-md border p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)'
        }}
      >
        <div className="md:col-span-5">
          <label htmlFor="pon-filter-olt" className="block text-xs font-semibold mb-1">
            Filter OLT
          </label>
          <select
            id="pon-filter-olt"
            value={oltIdFilter}
            onChange={(e) => setOltIdFilter(e.target.value)}
            className="w-full min-h-[42px] px-3 rounded border text-sm"
            style={selectStyle}
          >
            <option value="">Semua OLT ({olts.length})</option>
            {olts.map((o) => (
              <option key={o.id} value={String(o.id)}>
                {o.name}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-3">
          <label htmlFor="pon-filter-brand" className="block text-xs font-semibold mb-1">
            Brand
          </label>
          <select
            id="pon-filter-brand"
            value={brandFilter}
            onChange={(e) => setBrandFilter(e.target.value)}
            className="w-full min-h-[42px] px-3 rounded border text-sm"
            style={selectStyle}
          >
            <option value="">Semua Brand</option>
            <option value="zte">ZTE</option>
            <option value="huawei">Huawei</option>
          </select>
        </div>

        <div className="md:col-span-3">
          <label htmlFor="pon-filter-health" className="block text-xs font-semibold mb-1">
            Status PON Port
          </label>
          <select
            id="pon-filter-health"
            value={ponHealthFilter}
            onChange={(e) => setPonHealthFilter(e.target.value as PonPortHealth | '')}
            className="w-full min-h-[42px] px-3 rounded border text-sm"
            style={selectStyle}
          >
            <option value="">Semua Status PON</option>
            <option value="PON_DOWN">PON Mati (0 Online)</option>
            <option value="DEGRADED">PON Gangguan</option>
            <option value="HEALTHY">PON Normal</option>
          </select>
        </div>

        <div className="md:col-span-1">
          <button
            type="button"
            onClick={resetFilters}
            className="w-full min-h-[42px] px-3 rounded border text-sm font-medium"
            style={{
              backgroundColor: 'var(--bg-page)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)'
            }}
          >
            Reset
          </button>
        </div>
      </section>

      {/* States */}
      {loading && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-md border p-8 text-center text-sm"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)'
          }}
        >
          Memuat status OLT dan port PON...
        </div>
      )}

      {!loading && error && (
        <div
          role="alert"
          className="rounded-md border p-5 flex flex-wrap items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--badge-crit-bg)',
            color: 'var(--badge-crit-fg)',
            borderColor: 'var(--badge-crit-border)'
          }}
        >
          <span className="text-sm font-medium">Gagal memuat status PON: {error}</span>
          <button
            type="button"
            onClick={() => void loadPonStatus()}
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

      {!loading && !error && overview && overview.olts.length === 0 && (
        <div
          className="rounded-md border p-8 text-center space-y-3"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)'
          }}
        >
          <h2 className="text-base font-bold">
            {olts.length === 0
              ? 'Belum ada OLT yang terdaftar'
              : 'Tidak ada PON port yang cocok dengan filter'}
          </h2>
          <p className="text-sm max-w-lg mx-auto" style={{ color: 'var(--text-secondary)' }}>
            {olts.length === 0
              ? 'Tambahkan OLT ZTE atau Huawei Anda atau muat data simulator untuk memantau status OLT dan port PON.'
              : 'Ubah filter status PON atau tekan Reset untuk melihat semua OLT dan port PON.'}
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-1">
            {olts.length === 0 ? (
              <>
                <button
                  type="button"
                  onClick={onGoToOlts}
                  className="min-h-[44px] px-4 py-2 rounded-md text-sm font-semibold"
                  style={{
                    backgroundColor: 'var(--accent)',
                    color: 'var(--accent-text-on)'
                  }}
                >
                  Tambah OLT Produksi
                </button>
                <button
                  type="button"
                  disabled={seedingSimulator}
                  onClick={() => void onSeedSimulator()}
                  className="min-h-[44px] px-4 py-2 rounded-md border text-sm font-medium disabled:opacity-60"
                  style={{
                    backgroundColor: 'var(--bg-page)',
                    borderColor: 'var(--border-strong)'
                  }}
                >
                  {seedingSimulator ? 'Memuat Simulator...' : 'Muat 3 OLT Simulator'}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={resetFilters}
                className="min-h-[44px] px-4 py-2 rounded-md border text-sm font-medium"
                style={{
                  backgroundColor: 'var(--bg-page)',
                  borderColor: 'var(--border-strong)'
                }}
              >
                Reset Filter
              </button>
            )}
          </div>
        </div>
      )}

      {/* OLT + PON Grid */}
      {!loading && !error && overview && overview.olts.length > 0 && (
        <div className="space-y-5">
          {overview.olts.map((olt) => {
            const oltMeta = OLT_HEALTH_META[olt.oltHealth];
            const isSyncing = syncingOltId === olt.oltId;

            return (
              <section
                key={olt.oltId}
                aria-label={`Status PON ${olt.oltName}`}
                className="rounded-md border overflow-hidden"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor:
                    olt.downPons > 0 || olt.oltHealth === 'DOWN'
                      ? 'var(--badge-crit-border)'
                      : 'var(--border-subtle)'
                }}
              >
                <div
                  className="p-4 border-b flex flex-wrap items-center justify-between gap-3"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    borderColor: 'var(--border-subtle)'
                  }}
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className="text-xs font-semibold px-2 py-0.5 rounded border uppercase"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-secondary)'
                        }}
                      >
                        {olt.brand} / {olt.modelProfile}
                      </span>
                      <span
                        className="text-xs font-semibold px-2 py-0.5 rounded border"
                        style={{
                          backgroundColor: oltMeta.bg,
                          color: oltMeta.fg,
                          borderColor: oltMeta.border
                        }}
                      >
                        {oltMeta.label}
                      </span>
                      {olt.syncMode === 'mock' && (
                        <span
                          className="text-xs font-semibold px-2 py-0.5 rounded border"
                          style={{
                            backgroundColor: 'var(--badge-warn-bg)',
                            color: 'var(--badge-warn-fg)',
                            borderColor: 'var(--badge-warn-border)'
                          }}
                        >
                          SIMULATOR
                        </span>
                      )}
                    </div>

                    <h2 className="text-base font-bold">{olt.oltName}</h2>
                    <div className="text-xs font-mono-telemetry" style={{ color: 'var(--text-secondary)' }}>
                      Host: {olt.host} | ONU Online: {olt.onlineCount}/{olt.totalOnus} | PON:{' '}
                      {olt.downPons} Mati, {olt.degradedPons} Gangguan, {olt.healthyPons} Normal
                    </div>
                    {olt.lastSyncError && (
                      <div className="text-xs" style={{ color: 'var(--badge-crit-fg)' }}>
                        Error Sync: {olt.lastSyncError}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={isSyncing}
                    onClick={() => void handleSyncOlt(olt.oltId, olt.oltName)}
                    className="min-h-[42px] px-4 rounded-md text-xs font-semibold disabled:opacity-60"
                    style={{
                      backgroundColor: 'var(--accent)',
                      color: 'var(--accent-text-on)'
                    }}
                  >
                    {isSyncing ? 'Menyinkronkan...' : 'Sync OLT'}
                  </button>
                </div>

                {olt.pons.length === 0 ? (
                  <div className="p-5 text-sm" style={{ color: 'var(--text-secondary)' }}>
                    Belum ada data PON port untuk OLT ini. Jalankan Sync OLT terlebih dahulu.
                  </div>
                ) : (
                  <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                    {olt.pons.map((pon) => {
                      const ponMeta = PON_HEALTH_META[pon.health];
                      return (
                        <article
                          key={`${pon.oltId}-${pon.ponKey}`}
                          className="rounded-md border p-3.5 flex flex-col justify-between gap-2.5"
                          style={{
                            backgroundColor: 'var(--bg-page)',
                            borderColor:
                              pon.health === 'PON_DOWN'
                                ? 'var(--badge-crit-border)'
                                : pon.health === 'DEGRADED'
                                  ? 'var(--badge-warn-border)'
                                  : 'var(--border-subtle)'
                          }}
                        >
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono-telemetry text-sm font-bold">
                                PON {pon.ponKey}
                              </span>
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-xs font-semibold"
                                style={{
                                  backgroundColor: ponMeta.bg,
                                  color: ponMeta.fg,
                                  borderColor: ponMeta.border
                                }}
                              >
                                {ponMeta.label}
                              </span>
                            </div>

                            <div className="flex items-baseline justify-between text-xs">
                              <span style={{ color: 'var(--text-secondary)' }}>ONU Online</span>
                              <span className="font-mono-telemetry text-sm font-bold">
                                {pon.onlineCount} / {pon.totalOnus}
                              </span>
                            </div>

                            <div
                              className="grid grid-cols-3 gap-1.5 text-center rounded border p-1.5 text-xs"
                              style={{
                                backgroundColor: 'var(--bg-surface)',
                                borderColor: 'var(--border-subtle)'
                              }}
                            >
                              <div>
                                <span className="block" style={{ color: 'var(--text-secondary)' }}>
                                  LOS
                                </span>
                                <span className="font-mono-telemetry font-semibold">
                                  {pon.losCount}
                                </span>
                              </div>
                              <div>
                                <span className="block" style={{ color: 'var(--text-secondary)' }}>
                                  DyingGasp
                                </span>
                                <span className="font-mono-telemetry font-semibold">
                                  {pon.dyingGaspCount}
                                </span>
                              </div>
                              <div>
                                <span className="block" style={{ color: 'var(--text-secondary)' }}>
                                  Offline
                                </span>
                                <span className="font-mono-telemetry font-semibold">
                                  {pon.offlineCount}
                                </span>
                              </div>
                            </div>

                            <div
                              className="flex justify-between text-xs"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              <span>Rata-rata redaman</span>
                              <span className="font-mono-telemetry font-medium">
                                {pon.avgRxPowerDbm !== null
                                  ? `${pon.avgRxPowerDbm.toFixed(2)} dBm`
                                  : '--'}
                              </span>
                            </div>

                            {pon.downIndication && (
                              <p
                                className="text-xs font-medium rounded px-2 py-1 border"
                                style={{
                                  backgroundColor: ponMeta.bg,
                                  color: ponMeta.fg,
                                  borderColor: ponMeta.border
                                }}
                              >
                                {pon.downIndication}
                              </p>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => onInspectPonOnus(olt.oltId, pon.ponKey)}
                            className="w-full min-h-[40px] px-3 rounded border text-xs font-semibold"
                            style={{
                              backgroundColor: 'var(--bg-surface)',
                              borderColor: 'var(--border-strong)',
                              color: 'var(--text-primary)'
                            }}
                          >
                            Lihat ONU ({pon.totalOnus})
                          </button>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
