import type { OltSummary, OnuListResponse, OnuRecord, OnuStatus } from '@nms-olt/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiClient } from '../api/client';
import { OnuDetailDrawer } from '../components/OnuDetailDrawer';
import { canRestart, RestartOnuDialog, restartHint } from '../components/RestartOnuDialog';
import { OpticalBadge } from '../components/OpticalBadge';
import { StatusBadge } from '../components/StatusBadge';
import type { ToastInput } from '../components/ToastViewport';
import {
  CopyButton,
  Empty,
  FilterTabs,
  LoadError,
  Loading,
  NoOlts,
  OltSelect,
  PageHeader,
  rowClick,
  STATUS_HINT,
  type NoOltActions
} from '../components/ui';
import { buildOntWebUrl } from '../utils/clipboard';

const PAGE_SIZE = 50;
const REFRESH_MS = 30_000;

type Condition = 'ALL' | OnuStatus | 'CRITICAL_RX';

export interface OnuPresetFilter {
  oltId?: number;
  search?: string;
  /** Opens this ONU's details as soon as it is found. */
  openOnuKey?: string;
  nonce: number;
}

interface OnuDashboardPageProps extends NoOltActions {
  olts: OltSummary[];
  dataRevision: number;
  presetFilter: OnuPresetFilter | null;
  onNotify: (toast: ToastInput) => void;
}

export function OnuDashboardPage({
  olts,
  dataRevision,
  presetFilter,
  onNotify,
  ...noOltActions
}: OnuDashboardPageProps) {
  const [searchInput, setSearchInput] = useState(presetFilter?.search ?? '');
  const [search, setSearch] = useState(presetFilter?.search ?? '');
  const [oltId, setOltId] = useState(presetFilter?.oltId ? String(presetFilter.oltId) : '');
  const [condition, setCondition] = useState<Condition>('ALL');
  const [page, setPage] = useState(1);

  const [data, setData] = useState<OnuListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<OnuRecord | null>(null);
  const [restarting, setRestarting] = useState<OnuRecord | null>(null);
  const [refreshingId, setRefreshingId] = useState<number | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const requestRef = useRef(0);
  const pendingOpenRef = useRef(presetFilter?.openOnuKey ?? null);

  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput.trim()), 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    setPage(1);
  }, [search, oltId, condition]);

  const fetchOnus = useCallback(async () => {
    const request = ++requestRef.current;
    try {
      const res = await apiClient.listOnus({
        search: search || undefined,
        oltId: oltId ? Number(oltId) : undefined,
        status: condition === 'ALL' || condition === 'CRITICAL_RX' ? undefined : condition,
        opticalHealth: condition === 'CRITICAL_RX' ? 'critical' : undefined,
        page,
        pageSize: PAGE_SIZE
      });
      if (request !== requestRef.current) return;
      setData(res);
      setSelected((prev) => (prev ? (res.items.find((i) => i.id === prev.id) ?? prev) : prev));
      setError(null);
      if (pendingOpenRef.current) {
        const match = res.items.find((item) => item.onuKey === pendingOpenRef.current);
        pendingOpenRef.current = null;
        if (match) setSelected(match);
      }
    } catch (err) {
      if (request === requestRef.current) setError((err as Error).message);
    }
  }, [search, oltId, condition, page]);

  useEffect(() => {
    void fetchOnus();
    const timer = window.setInterval(() => {
      if (!document.hidden) void fetchOnus();
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [fetchOnus, dataRevision]);

  const openDetail = (item: OnuRecord) => {
    setRefreshError(null);
    setSelected(item);
  };

  const checkLive = async (onuId: number) => {
    setRefreshingId(onuId);
    setRefreshError(null);
    try {
      const { item } = await apiClient.refreshSingleOnu(onuId);
      setData((prev) =>
        prev ? { ...prev, items: prev.items.map((i) => (i.id === onuId ? item : i)) } : prev
      );
      setSelected((prev) => (prev?.id === onuId ? item : prev));
      onNotify({
        tone: 'success',
        title: `Cek Live ${item.name || item.onuKey} selesai`,
        detail: [
          item.status,
          item.rxPowerDbm !== null ? `${item.rxPowerDbm.toFixed(2)} dBm` : null,
          item.remoteIp
        ]
          .filter(Boolean)
          .join(', ')
      });
    } catch (err) {
      const message = (err as Error).message;
      setRefreshError(message);
      onNotify({ tone: 'error', title: 'Cek Live gagal', detail: message });
    } finally {
      setRefreshingId(null);
    }
  };

  const resetFilters = () => {
    setSearchInput('');
    setSearch('');
    setOltId('');
    setCondition('ALL');
  };

  const counts = data?.counts;
  const hasFilter = Boolean(searchInput || oltId || condition !== 'ALL');

  if (data && olts.length === 0 && counts?.total === 0 && !hasFilter) {
    return (
      <div className="space-y-5">
        <PageHeader title="Data ONU" />
        <NoOlts {...noOltActions} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Data ONU" />

      <div className="flex flex-wrap gap-2.5">
        <input
          type="search"
          aria-label="Cari ONU"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder="Cari nama, SN, ID ONU, atau IP"
          className="field"
          style={{ flex: '1 1 260px', width: 'auto' }}
        />
        <OltSelect olts={olts} value={oltId} onChange={setOltId} />
        {hasFilter && (
          <button type="button" className="btn" onClick={resetFilters}>
            Hapus filter
          </button>
        )}
      </div>

      <FilterTabs<Condition>
        label="Kondisi ONU"
        value={condition}
        onChange={setCondition}
        items={[
          { id: 'ALL', label: 'Semua', count: counts?.total },
          { id: 'ONLINE', label: 'Online', count: counts?.online, title: STATUS_HINT.ONLINE },
          { id: 'LOS', label: 'LOS', count: counts?.los, tone: 'crit', title: STATUS_HINT.LOS },
          {
            id: 'DYING_GASP',
            label: 'DyingGasp',
            count: counts?.dyingGasp,
            tone: 'warn',
            title: STATUS_HINT.DYING_GASP
          },
          { id: 'OFFLINE', label: 'Offline', count: counts?.offline, title: STATUS_HINT.OFFLINE },
          {
            id: 'CRITICAL_RX',
            label: 'Redaman kritis',
            count: counts?.criticalOptical,
            tone: 'crit',
            title: 'Sinyal diterima modem -28 dBm atau lebih lemah'
          }
        ]}
      />

      {error && <LoadError what="data ONU" error={error} onRetry={() => void fetchOnus()} />}
      {!data && !error && <Loading>Memuat data ONU...</Loading>}

      {data && data.items.length === 0 && (
        <Empty title="Tidak ada ONU yang cocok">
          <button type="button" className="btn" onClick={resetFilters}>
            Hapus filter
          </button>
        </Empty>
      )}

      {data && data.items.length > 0 && (
        <>
          <div className="panel hidden lg:block overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Status</th>
                  <th>Nama</th>
                  <th>ID ONU</th>
                  <th>SN modem</th>
                  <th>Redaman</th>
                  <th>IP remote</th>
                  <th>
                    <span className="sr-only">Aksi</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((item) => {
                  const webUrl = buildOntWebUrl(item.remoteIp);
                  return (
                    <tr key={item.id} data-clickable onClick={rowClick(() => openDetail(item))}>
                      <td>
                        <StatusBadge status={item.status} />
                      </td>
                      <td className="max-w-[230px]">
                        <button
                          type="button"
                          className="block max-w-full truncate font-medium text-left"
                          title={`Buka detail ${item.name || item.onuKey}`}
                          onClick={() => openDetail(item)}
                        >
                          {item.name || item.onuKey}
                        </button>
                        {item.description && item.description !== item.name && (
                          <div className="text-xs truncate muted" title={item.description}>
                            {item.description}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap">
                        <span className="font-mono-telemetry text-[13px]">{item.onuKey}</span>
                        <CopyButton value={item.onuKey} label="ID ONU" />
                        <div className="text-xs truncate max-w-[130px] muted" title={item.oltName}>
                          {item.oltName}
                        </div>
                      </td>
                      <td className="whitespace-nowrap">
                        <span className="font-mono-telemetry text-[13px]">{item.serialNumber || '-'}</span>
                        {item.serialNumber && <CopyButton value={item.serialNumber} label="SN modem" />}
                      </td>
                      <td>
                        <OpticalBadge rxPowerDbm={item.rxPowerDbm} health={item.opticalHealth} />
                      </td>
                      <td className="whitespace-nowrap font-mono-telemetry text-[13px]">
                        {item.remoteIp ? (
                          <>
                            {webUrl ? (
                              <a
                                href={webUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Buka halaman web modem di tab baru"
                                className="hover:underline underline-offset-2"
                                style={{ color: 'var(--accent-link)' }}
                              >
                                {item.remoteIp}
                              </a>
                            ) : (
                              item.remoteIp
                            )}
                            <CopyButton value={item.remoteIp} label="IP remote" />
                          </>
                        ) : (
                          <span className="muted">-</span>
                        )}
                      </td>
                      <td className="text-right whitespace-nowrap">
                        <button
                          type="button"
                          className="btn btn-sm"
                          title="Ambil data terbaru langsung dari OLT"
                          disabled={refreshingId !== null}
                          onClick={() => void checkLive(item.id)}
                        >
                          {refreshingId === item.id ? 'Mengecek...' : 'Cek Live'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm ml-2"
                          title={restartHint(item)}
                          aria-label={`Restart modem ${item.name || item.onuKey}`}
                          disabled={!canRestart(item)}
                          onClick={() => setRestarting(item)}
                        >
                          Restart
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <ul className="panel lg:hidden divide-y">
            {data.items.map((item) => (
              <li key={item.id}>
                <button type="button" className="w-full text-left p-4 space-y-1" onClick={() => openDetail(item)}>
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="font-medium truncate">{item.name || item.onuKey}</span>
                    <StatusBadge status={item.status} />
                  </span>
                  <span className="flex items-baseline justify-between gap-3 text-[13px] muted">
                    <span className="truncate">
                      <span className="font-mono-telemetry">{item.onuKey}</span> di {item.oltName}
                    </span>
                    {item.rxPowerDbm !== null && (
                      <OpticalBadge rxPowerDbm={item.rxPowerDbm} health={item.opticalHealth} />
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>

          <Pager
            page={data.page}
            totalPages={data.totalPages}
            label={`${((data.page - 1) * data.pageSize + 1).toLocaleString('id-ID')}-${(
              (data.page - 1) * data.pageSize +
              data.items.length
            ).toLocaleString('id-ID')} dari ${data.total.toLocaleString('id-ID')} ONU`}
            onChange={setPage}
          />
        </>
      )}

      {selected && (
        <OnuDetailDrawer
          key={selected.id}
          onu={selected}
          onClose={() => setSelected(null)}
          onRefreshLive={checkLive}
          onRestart={setRestarting}
          refreshing={refreshingId === selected.id}
          refreshError={refreshError}
        />
      )}
      {restarting && (
        <RestartOnuDialog onu={restarting} onClose={() => setRestarting(null)} onNotify={onNotify} />
      )}
    </div>
  );
}

export function Pager({
  page,
  totalPages,
  label,
  onChange
}: {
  page: number;
  totalPages: number;
  label: string;
  onChange: (page: number) => void;
}) {
  const go = (next: number) => {
    onChange(next);
    window.scrollTo({ top: 0 });
  };
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm muted">
      <span className="tabular-nums">{label}</span>
      {totalPages > 1 && (
        <div className="flex items-center gap-2">
          <button type="button" className="btn btn-sm" disabled={page <= 1} onClick={() => go(page - 1)}>
            Sebelumnya
          </button>
          <label className="flex items-center gap-2 tabular-nums">
            <span className="sr-only">Pindah ke halaman</span>
            <select
              className="field"
              style={{ width: 'auto', minHeight: 34 }}
              value={page}
              onChange={(e) => go(Number(e.target.value))}
            >
              {Array.from({ length: totalPages }, (_, i) => (
                <option key={i} value={i + 1}>
                  {i + 1}
                </option>
              ))}
            </select>
            dari {totalPages}
          </label>
          <button type="button" className="btn btn-sm" disabled={page >= totalPages} onClick={() => go(page + 1)}>
            Berikutnya
          </button>
        </div>
      )}
    </div>
  );
}
