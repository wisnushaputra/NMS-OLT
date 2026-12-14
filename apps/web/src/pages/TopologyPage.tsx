import type {
  OltBrand,
  OltPonOverviewResponse,
  OltSummary,
  OnuRecord,
  OnuStatus,
  PonPortHealth,
  PonPortStatusRecord
} from '@nms-olt/shared';
import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '../api/client';
import { OltTopologyTree } from '../components/OltTopologyTree';
import type { ToastInput } from '../components/ToastViewport';

interface TopologyPageProps {
  olts: OltSummary[];
  dataRevision: number;
  onInspectPonOnus: (oltId: number, ponKey: string) => void;
  onInspectOnu: (oltId: number, onuKey: string) => void;
  onGoToOlts: () => void;
  onSeedSimulator: () => Promise<void>;
  seedingSimulator: boolean;
  onSyncedOlt: () => Promise<void>;
  onNotify: (toast: ToastInput) => void;
}

const PON_BADGE_META: Record<PonPortHealth, { label: string; bg: string; fg: string; border: string }> = {
  PON_DOWN: {
    label: 'PON Mati',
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

const ONU_CHIP_META: Record<OnuStatus, { bg: string; fg: string; border: string; label: string }> = {
  ONLINE: {
    bg: 'var(--badge-online-bg)',
    fg: 'var(--badge-online-fg)',
    border: 'var(--badge-online-border)',
    label: 'Online'
  },
  LOS: {
    bg: 'var(--badge-crit-bg)',
    fg: 'var(--badge-crit-fg)',
    border: 'var(--badge-crit-border)',
    label: 'LOS'
  },
  DYING_GASP: {
    bg: 'var(--badge-warn-bg)',
    fg: 'var(--badge-warn-fg)',
    border: 'var(--badge-warn-border)',
    label: 'DyingGasp'
  },
  OFFLINE: {
    bg: 'var(--badge-off-bg)',
    fg: 'var(--badge-off-fg)',
    border: 'var(--badge-off-border)',
    label: 'Offline'
  }
};

export function TopologyPage({
  olts,
  dataRevision,
  onInspectPonOnus,
  onInspectOnu,
  onGoToOlts,
  onSeedSimulator,
  seedingSimulator,
  onSyncedOlt,
  onNotify
}: TopologyPageProps) {
  const [oltIdFilter, setOltIdFilter] = useState('');
  const [brandFilter, setBrandFilter] = useState('');
  const [problemsOnly, setProblemsOnly] = useState(false);
  const [zoom, setZoom] = useState(1);

  const [overview, setOverview] = useState<OltPonOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncingOltId, setSyncingOltId] = useState<number | null>(null);

  const [selectedPon, setSelectedPon] = useState<{
    oltId: number;
    oltName: string;
    pon: PonPortStatusRecord;
  } | null>(null);
  const [ponOnus, setPonOnus] = useState<OnuRecord[]>([]);
  const [ponOnusLoading, setPonOnusLoading] = useState(false);

  const loadTopology = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getOltPonStatus({
        oltId: oltIdFilter ? Number(oltIdFilter) : undefined,
        brand: (brandFilter as OltBrand) || undefined
      });
      setOverview(res);

      // Keep existing selection refreshed or pick first PON_DOWN / first PON automatically
      setSelectedPon((prev) => {
        if (prev) {
          const matchingOlt = res.olts.find((o) => o.oltId === prev.oltId);
          const matchingPon = matchingOlt?.pons.find((p) => p.ponKey === prev.pon.ponKey);
          if (matchingOlt && matchingPon) {
            return { oltId: matchingOlt.oltId, oltName: matchingOlt.oltName, pon: matchingPon };
          }
        }
        for (const o of res.olts) {
          const down = o.pons.find((p) => p.health === 'PON_DOWN');
          if (down) return { oltId: o.oltId, oltName: o.oltName, pon: down };
        }
        for (const o of res.olts) {
          if (o.pons[0]) return { oltId: o.oltId, oltName: o.oltName, pon: o.pons[0] };
        }
        return null;
      });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [oltIdFilter, brandFilter]);

  useEffect(() => {
    void loadTopology();
  }, [loadTopology, dataRevision]);

  useEffect(() => {
    if (!selectedPon) {
      setPonOnus([]);
      return;
    }
    let cancelled = false;
    setPonOnusLoading(true);
    void apiClient
      .listOnus({
        oltId: selectedPon.oltId,
        search: `${selectedPon.pon.ponKey}:`,
        page: 1,
        pageSize: 100
      })
      .then((res) => {
        if (!cancelled) {
          const exact = res.items.filter(
            (item) => `${item.frame}/${item.slot}/${item.port}` === selectedPon.pon.ponKey
          );
          setPonOnus(exact.sort((a, b) => a.onuNumber - b.onuNumber));
        }
      })
      .catch(() => {
        if (!cancelled) setPonOnus([]);
      })
      .finally(() => {
        if (!cancelled) setPonOnusLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedPon]);

  const handleSyncOlt = async (oltId: number, oltName: string) => {
    setSyncingOltId(oltId);
    try {
      const res = await apiClient.syncOltNow(oltId);
      await onSyncedOlt();
      await loadTopology();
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

  const controlStyle = {
    backgroundColor: 'var(--bg-subtle)',
    color: 'var(--text-primary)',
    borderColor: 'var(--border-subtle)'
  };

  const visibleOlts = (overview?.olts ?? [])
    .map((olt) => ({
      ...olt,
      pons: problemsOnly ? olt.pons.filter((p) => p.health !== 'HEALTHY') : olt.pons
    }))
    .filter((olt) => !problemsOnly || olt.pons.length > 0 || olt.oltHealth === 'DOWN');

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1.5">
          <div className="text-xs flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
            <span>Home</span>
            <span aria-hidden="true">/</span>
            <span style={{ color: 'var(--text-primary)' }}>Topologi OLT</span>
          </div>
          <div className="flex items-center gap-3">
            <span
              className="w-11 h-11 rounded-lg flex items-center justify-center shrink-0 border"
              style={{
                backgroundColor: 'var(--accent-soft-bg)',
                color: 'var(--accent-link)',
                borderColor: 'var(--accent-soft-border)'
              }}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <rect x="8.5" y="3" width="7" height="4.5" rx="1" stroke="currentColor" strokeWidth="1.8" />
                <path d="M12 7.5V12M5 12H19M5 12V16M12 12V16M19 12V16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                <rect x="2.5" y="16" width="5" height="4.5" rx="1" stroke="currentColor" strokeWidth="1.6" />
                <rect x="9.5" y="16" width="5" height="4.5" rx="1" stroke="currentColor" strokeWidth="1.6" />
                <rect x="16.5" y="16" width="5" height="4.5" rx="1" stroke="currentColor" strokeWidth="1.6" />
              </svg>
            </span>
            <div>
              <h1 className="text-xl font-bold tracking-tight">Topologi View Tree OLT & PON</h1>
              <p className="text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
                Hierarki OLT ke setiap Slot dan port PON. Klik node PON untuk melihat daftar ONU di bawahnya.
              </p>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadTopology()}
          className="min-h-[40px] px-4 py-2 rounded-md text-xs font-semibold"
          style={{
            backgroundColor: 'var(--accent)',
            color: 'var(--accent-text-on)'
          }}
        >
          Muat Ulang Topologi
        </button>
      </div>

      {/* Filter + Legend Strip */}
      <section
        aria-label="Filter dan legenda topologi"
        className="rounded-lg border p-3.5 space-y-3"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)'
        }}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
          <div className="lg:col-span-4">
            <label htmlFor="topo-filter-olt" className="block text-xs font-semibold mb-1">
              Filter OLT
            </label>
            <select
              id="topo-filter-olt"
              value={oltIdFilter}
              onChange={(e) => setOltIdFilter(e.target.value)}
              className="w-full min-h-[38px] px-3 rounded-md border text-xs sm:text-sm"
              style={controlStyle}
            >
              <option value="">Semua OLT ({olts.length})</option>
              {olts.map((o) => (
                <option key={o.id} value={String(o.id)}>
                  {o.name}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-3">
            <label htmlFor="topo-filter-brand" className="block text-xs font-semibold mb-1">
              Brand
            </label>
            <select
              id="topo-filter-brand"
              value={brandFilter}
              onChange={(e) => setBrandFilter(e.target.value)}
              className="w-full min-h-[38px] px-3 rounded-md border text-xs sm:text-sm"
              style={controlStyle}
            >
              <option value="">Semua Brand</option>
              <option value="zte">ZTE</option>
              <option value="huawei">Huawei</option>
            </select>
          </div>

          <div className="lg:col-span-3 flex items-center min-h-[38px]">
            <label className="flex items-center gap-2 text-xs sm:text-sm cursor-pointer select-none">
              <input
                type="checkbox"
                checked={problemsOnly}
                onChange={(e) => setProblemsOnly(e.target.checked)}
                className="w-4 h-4 rounded"
              />
              <span>Hanya PON Mati / Gangguan</span>
            </label>
          </div>

          <div className="lg:col-span-2 flex items-center justify-start lg:justify-end gap-1">
            {[0.8, 1, 1.2].map((scale) => (
              <button
                key={scale}
                type="button"
                aria-pressed={zoom === scale}
                onClick={() => setZoom(scale)}
                className="min-h-[36px] px-2.5 rounded border text-xs font-mono-telemetry font-semibold"
                style={
                  zoom === scale
                    ? {
                        backgroundColor: 'var(--accent)',
                        borderColor: 'var(--accent)',
                        color: 'var(--accent-text-on)'
                      }
                    : controlStyle
                }
              >
                {Math.round(scale * 100)}%
              </button>
            ))}
          </div>
        </div>

        {/* Color Legend */}
        <div
          className="pt-2.5 border-t flex flex-wrap items-center gap-3 text-xs"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
            Keterangan Warna Node PON:
          </span>
          {(['HEALTHY', 'DEGRADED', 'PON_DOWN'] as PonPortHealth[]).map((h) => {
            const m = PON_BADGE_META[h];
            return (
              <span
                key={h}
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded border font-medium"
                style={{
                  backgroundColor: m.bg,
                  color: m.fg,
                  borderColor: m.border
                }}
              >
                <span
                  className="w-2 h-2 rounded-full inline-block"
                  style={{ backgroundColor: m.fg }}
                  aria-hidden="true"
                />
                <span>{m.label}</span>
              </span>
            );
          })}
        </div>
      </section>

      {/* Loading */}
      {loading && (
        <div
          role="status"
          className="rounded-lg border p-8 text-center text-sm"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)'
          }}
        >
          Memuat topologi OLT dan port PON...
        </div>
      )}

      {/* Error */}
      {!loading && error && (
        <div
          role="alert"
          className="rounded-lg border p-4 flex flex-wrap items-center justify-between gap-3 text-sm"
          style={{
            backgroundColor: 'var(--badge-crit-bg)',
            color: 'var(--badge-crit-fg)',
            borderColor: 'var(--badge-crit-border)'
          }}
        >
          <span>Gagal memuat topologi OLT: {error}</span>
          <button
            type="button"
            onClick={() => void loadTopology()}
            className="min-h-[36px] px-3 rounded border text-xs font-semibold"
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

      {/* Empty: no OLT */}
      {!loading && !error && olts.length === 0 && (
        <div
          className="rounded-lg border p-8 text-center space-y-3"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)'
          }}
        >
          <h2 className="text-base font-bold">Belum Ada OLT Terdaftar</h2>
          <p className="text-sm max-w-md mx-auto" style={{ color: 'var(--text-secondary)' }}>
            Tambahkan OLT ZTE atau Huawei terlebih dahulu untuk menampilkan topologi node OLT dan PON.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={onGoToOlts}
              className="min-h-[42px] px-4 py-2 rounded-md text-sm font-semibold"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text-on)' }}
            >
              Tambah OLT Pertama
            </button>
            <button
              type="button"
              disabled={seedingSimulator}
              onClick={() => void onSeedSimulator()}
              className="min-h-[42px] px-4 py-2 rounded-md border text-sm font-medium disabled:opacity-60"
              style={controlStyle}
            >
              {seedingSimulator ? 'Menyiapkan Simulator...' : 'Muat 3 OLT Simulator'}
            </button>
          </div>
        </div>
      )}

      {/* Empty: filtered */}
      {!loading && !error && olts.length > 0 && visibleOlts.length === 0 && (
        <div
          className="rounded-lg border p-8 text-center space-y-2"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)'
          }}
        >
          <h2 className="text-base font-bold">Tidak Ada PON Bermasalah</h2>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            Seluruh PON port pada OLT yang difilter saat ini berada dalam kondisi Normal.
          </p>
        </div>
      )}

      {/* Tree Per OLT */}
      {!loading && !error && visibleOlts.length > 0 && (
        <div className="space-y-4">
          {visibleOlts.map((olt) => {
            const isSyncing = syncingOltId === olt.oltId;
            return (
              <section
                key={olt.oltId}
                aria-label={`Topologi tree ${olt.oltName}`}
                className="rounded-lg border overflow-hidden"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor:
                    olt.downPons > 0 || olt.oltHealth === 'DOWN'
                      ? 'var(--badge-crit-border)'
                      : 'var(--border-subtle)'
                }}
              >
                <div
                  className="px-4 py-3 border-b flex flex-wrap items-center justify-between gap-3"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    borderColor: 'var(--border-subtle)'
                  }}
                >
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <h2 className="text-sm sm:text-base font-bold">{olt.oltName}</h2>
                    <span
                      className="text-xs px-2 py-0.5 rounded border font-mono-telemetry"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)'
                      }}
                    >
                      {olt.brand.toUpperCase()} | {olt.host}
                    </span>
                    {olt.downPons > 0 && (
                      <span
                        className="text-xs px-2 py-0.5 rounded border font-semibold"
                        style={{
                          backgroundColor: 'var(--badge-crit-bg)',
                          color: 'var(--badge-crit-fg)',
                          borderColor: 'var(--badge-crit-border)'
                        }}
                      >
                        {olt.downPons} PON Mati
                      </span>
                    )}
                    {olt.degradedPons > 0 && (
                      <span
                        className="text-xs px-2 py-0.5 rounded border font-semibold"
                        style={{
                          backgroundColor: 'var(--badge-warn-bg)',
                          color: 'var(--badge-warn-fg)',
                          borderColor: 'var(--badge-warn-border)'
                        }}
                      >
                        {olt.degradedPons} Gangguan
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={isSyncing}
                    onClick={() => void handleSyncOlt(olt.oltId, olt.oltName)}
                    className="min-h-[38px] px-3.5 rounded-md text-xs font-semibold disabled:opacity-60"
                    style={{
                      backgroundColor: 'var(--accent)',
                      color: 'var(--accent-text-on)'
                    }}
                  >
                    {isSyncing ? 'Menyinkronkan...' : 'Sync OLT'}
                  </button>
                </div>

                <div className="p-3">
                  {olt.pons.length === 0 ? (
                    <p className="text-sm p-4 text-center" style={{ color: 'var(--text-secondary)' }}>
                      Belum ada port PON yang tercatat untuk OLT ini.
                    </p>
                  ) : (
                    <OltTopologyTree
                      olt={olt}
                      selectedPonKey={
                        selectedPon?.oltId === olt.oltId ? selectedPon.pon.ponKey : null
                      }
                      onSelectPon={(oltId, pon) =>
                        setSelectedPon({ oltId, oltName: olt.oltName, pon })
                      }
                      zoom={zoom}
                    />
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Selected PON Inspector + ONU Leaf Chips */}
      {!loading && !error && selectedPon && (
        <section
          aria-label={`Detail node PON ${selectedPon.pon.ponKey}`}
          className="rounded-lg border p-4 space-y-3"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)'
          }}
        >
          <div
            className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex flex-wrap items-center gap-2.5">
              <span
                className="text-xs font-semibold px-2.5 py-0.5 rounded border"
                style={{
                  backgroundColor: PON_BADGE_META[selectedPon.pon.health].bg,
                  color: PON_BADGE_META[selectedPon.pon.health].fg,
                  borderColor: PON_BADGE_META[selectedPon.pon.health].border
                }}
              >
                {PON_BADGE_META[selectedPon.pon.health].label}
              </span>
              <h2 className="text-base font-bold font-mono-telemetry">
                {selectedPon.oltName} | PON {selectedPon.pon.ponKey}
              </h2>
            </div>

            <button
              type="button"
              onClick={() => onInspectPonOnus(selectedPon.oltId, selectedPon.pon.ponKey)}
              className="min-h-[38px] px-3.5 rounded-md text-xs font-semibold"
              style={{
                backgroundColor: 'var(--accent)',
                color: 'var(--accent-text-on)'
              }}
            >
              Lihat Semua ONU di PON ini
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
            <div className="rounded border p-2.5" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-subtle)' }}>
              <span className="block" style={{ color: 'var(--text-secondary)' }}>Total ONU</span>
              <span className="text-base font-bold font-mono-telemetry">{selectedPon.pon.totalOnus}</span>
            </div>
            <div className="rounded border p-2.5" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-subtle)' }}>
              <span className="block" style={{ color: 'var(--text-secondary)' }}>Online</span>
              <span className="text-base font-bold font-mono-telemetry" style={{ color: 'var(--badge-online-fg)' }}>
                {selectedPon.pon.onlineCount}
              </span>
            </div>
            <div className="rounded border p-2.5" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-subtle)' }}>
              <span className="block" style={{ color: 'var(--text-secondary)' }}>LOS</span>
              <span className="text-base font-bold font-mono-telemetry" style={{ color: 'var(--badge-crit-fg)' }}>
                {selectedPon.pon.losCount}
              </span>
            </div>
            <div className="rounded border p-2.5" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-subtle)' }}>
              <span className="block" style={{ color: 'var(--text-secondary)' }}>DyingGasp</span>
              <span className="text-base font-bold font-mono-telemetry" style={{ color: 'var(--badge-warn-fg)' }}>
                {selectedPon.pon.dyingGaspCount}
              </span>
            </div>
            <div className="rounded border p-2.5" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-subtle)' }}>
              <span className="block" style={{ color: 'var(--text-secondary)' }}>Offline</span>
              <span className="text-base font-bold font-mono-telemetry">{selectedPon.pon.offlineCount}</span>
            </div>
            <div className="rounded border p-2.5" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-subtle)' }}>
              <span className="block" style={{ color: 'var(--text-secondary)' }}>Rata-rata Rx</span>
              <span className="text-base font-bold font-mono-telemetry">
                {selectedPon.pon.avgRxPowerDbm !== null
                  ? `${selectedPon.pon.avgRxPowerDbm.toFixed(2)} dBm`
                  : '--'}
              </span>
            </div>
          </div>

          {selectedPon.pon.downIndication && (
            <p className="text-xs font-medium" style={{ color: 'var(--badge-warn-fg)' }}>
              Indikasi: {selectedPon.pon.downIndication}
            </p>
          )}

          {/* ONU Leaf Node Chips */}
          <div className="space-y-2 pt-1">
            <h3 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
              Node ONU pada PON {selectedPon.pon.ponKey} ({ponOnus.length})
            </h3>
            {ponOnusLoading ? (
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Memuat daftar ONU...
              </p>
            ) : ponOnus.length === 0 ? (
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Tidak ada ONU tercatat di PON ini.
              </p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-2">
                {ponOnus.map((onu) => {
                  const chip = ONU_CHIP_META[onu.status];
                  return (
                    <button
                      key={onu.id}
                      type="button"
                      onClick={() => onInspectOnu(onu.oltId, onu.onuKey)}
                      title={`${onu.onuKey} | ${onu.name || '--'} | ${chip.label}`}
                      className="text-left rounded-md border p-2 text-xs transition-colors"
                      style={{
                        backgroundColor: chip.bg,
                        borderColor: chip.border,
                        color: 'var(--text-primary)'
                      }}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono-telemetry font-bold">#{onu.onuNumber}</span>
                        <span className="text-[10px] font-semibold" style={{ color: chip.fg }}>
                          {chip.label}
                        </span>
                      </div>
                      <div className="truncate text-[11px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                        {onu.name || onu.onuKey}
                      </div>
                      <div className="font-mono-telemetry text-[10px] mt-0.5" style={{ color: chip.fg }}>
                        {onu.rxPowerDbm !== null ? `${onu.rxPowerDbm.toFixed(1)} dBm` : '--'}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
