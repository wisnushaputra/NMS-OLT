import type {
  OltBrand,
  OltSummary,
  OnuListResponse,
  OnuRecord,
  OnuStatus,
  OpticalHealth
} from '@nms-olt/shared';
import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '../api/client';
import { OnuDetailDrawer } from '../components/OnuDetailDrawer';
import { OpticalBadge } from '../components/OpticalBadge';
import { StatusBadge } from '../components/StatusBadge';
import type { ToastInput } from '../components/ToastViewport';
import { buildOntWebUrl, copyTextToClipboard } from '../utils/clipboard';

function CopyIconButton({
  label,
  onClick,
  compact = true
}: {
  label: string;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`${compact ? 'min-w-[26px] min-h-[26px]' : 'min-w-[32px] min-h-[32px]'} inline-flex items-center justify-center rounded border shrink-0 transition-colors`}
      style={{
        borderColor: 'var(--border-subtle)',
        backgroundColor: 'var(--bg-subtle)',
        color: 'var(--text-secondary)'
      }}
    >
      <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <rect x="5" y="5" width="9" height="9" rx="1.2" stroke="currentColor" strokeWidth="1.4" />
        <path
          d="M11 3.2V2.6C11 2 10.5 1.5 9.9 1.5H2.6C2 1.5 1.5 2 1.5 2.6V9.9C1.5 10.5 2 11 2.6 11H3.2"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>
    </button>
  );
}

function buildPageNumbers(current: number, total: number): Array<number | 'ellipsis'> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: Array<number | 'ellipsis'> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);

  if (start > 2) pages.push('ellipsis');
  for (let i = start; i <= end; i += 1) {
    pages.push(i);
  }
  if (end < total - 1) pages.push('ellipsis');
  pages.push(total);
  return pages;
}

function formatPct(part: number, total: number): string {
  if (total <= 0) return '0.0%';
  return `${((part / total) * 100).toFixed(1)}%`;
}

export interface OnuPresetFilter {
  oltId?: number;
  search?: string;
  nonce: number;
}

interface OnuDashboardPageProps {
  olts: OltSummary[];
  dataRevision: number;
  presetFilter: OnuPresetFilter | null;
  onGoToOlts: () => void;
  onSeedSimulator: () => Promise<void>;
  seedingSimulator: boolean;
  onNotify: (toast: ToastInput) => void;
}

export function OnuDashboardPage({
  olts,
  dataRevision,
  presetFilter,
  onGoToOlts,
  onSeedSimulator,
  seedingSimulator,
  onNotify
}: OnuDashboardPageProps) {
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [oltIdFilter, setOltIdFilter] = useState<string>('');
  const [brandFilter, setBrandFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<OnuStatus | ''>('');
  const [opticalFilter, setOpticalFilter] = useState<OpticalHealth | ''>('');
  const [page, setPage] = useState(1);

  const [data, setData] = useState<OnuListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedOnu, setSelectedOnu] = useState<OnuRecord | null>(null);
  const [refreshingId, setRefreshingId] = useState<number | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  useEffect(() => {
    if (!presetFilter) return;
    const nextSearch = presetFilter.search ?? '';
    setSearchInput(nextSearch);
    setDebouncedSearch(nextSearch);
    setOltIdFilter(presetFilter.oltId ? String(presetFilter.oltId) : '');
    setBrandFilter('');
    setStatusFilter('');
    setOpticalFilter('');
    setPage(1);
  }, [presetFilter]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  const fetchOnus = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.listOnus({
        search: debouncedSearch || undefined,
        oltId: oltIdFilter ? Number(oltIdFilter) : undefined,
        brand: (brandFilter as OltBrand) || undefined,
        status: statusFilter || undefined,
        opticalHealth: opticalFilter || undefined,
        page,
        pageSize: 50
      });
      setData(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, oltIdFilter, brandFilter, statusFilter, opticalFilter, page]);

  useEffect(() => {
    void fetchOnus();
  }, [fetchOnus, dataRevision]);

  const handleRefreshLive = async (onuId: number) => {
    setRefreshingId(onuId);
    setRefreshError(null);
    try {
      const res = await apiClient.refreshSingleOnu(onuId);
      setData((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((item) => (item.id === onuId ? res.item : item))
            }
          : prev
      );
      if (selectedOnu?.id === onuId) {
        setSelectedOnu(res.item);
      }
      const rxLabel =
        res.item.rxPowerDbm !== null ? `${res.item.rxPowerDbm.toFixed(2)} dBm` : 'N/A';
      const ipLabel = res.item.remoteIp || '-';
      onNotify({
        tone: 'success',
        title: `Cek Live ${res.item.onuKey} selesai`,
        detail: `${res.item.name || res.item.onuKey} | ${res.item.status} | ${rxLabel} | IP ${ipLabel}`
      });
    } catch (err) {
      const msg = (err as Error).message;
      setRefreshError(msg);
      onNotify({
        tone: 'error',
        title: 'Cek Live ONU gagal',
        detail: msg
      });
    } finally {
      setRefreshingId(null);
    }
  };

  const handleCopyField = async (label: string, value: string | null) => {
    if (!value) return;
    const ok = await copyTextToClipboard(value);
    if (ok) {
      onNotify({
        tone: 'success',
        title: `${label} disalin`,
        detail: value
      });
    } else {
      onNotify({
        tone: 'error',
        title: `Gagal menyalin ${label}`,
        detail: 'Browser memblokir akses clipboard'
      });
    }
  };

  const resetFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setOltIdFilter('');
    setBrandFilter('');
    setStatusFilter('');
    setOpticalFilter('');
    setPage(1);
  };

  const counts = data?.counts ?? {
    total: 0,
    online: 0,
    los: 0,
    dyingGasp: 0,
    offline: 0,
    criticalOptical: 0
  };

  const primaryKpis: Array<{
    key: string;
    label: string;
    value: number;
    subtext?: string;
    active: boolean;
    onClick: () => void;
    tone: 'accent' | 'online' | 'crit' | 'warn';
  }> = [
    {
      key: 'all',
      label: 'Total ONU',
      value: counts.total,
      active: !statusFilter && !opticalFilter,
      onClick: () => {
        setStatusFilter('');
        setOpticalFilter('');
        setPage(1);
      },
      tone: 'accent'
    },
    {
      key: 'ONLINE',
      label: 'Online',
      value: counts.online,
      subtext: `(${formatPct(counts.online, counts.total)})`,
      active: statusFilter === 'ONLINE',
      onClick: () => {
        setStatusFilter((prev) => (prev === 'ONLINE' ? '' : 'ONLINE'));
        setOpticalFilter('');
        setPage(1);
      },
      tone: 'online'
    },
    {
      key: 'LOS',
      label: 'LOS',
      value: counts.los,
      subtext: `(${formatPct(counts.los, counts.total)})`,
      active: statusFilter === 'LOS',
      onClick: () => {
        setStatusFilter((prev) => (prev === 'LOS' ? '' : 'LOS'));
        setOpticalFilter('');
        setPage(1);
      },
      tone: 'crit'
    },
    {
      key: 'DYING_GASP',
      label: 'DyingGasp',
      value: counts.dyingGasp,
      subtext: `(${formatPct(counts.dyingGasp, counts.total)})`,
      active: statusFilter === 'DYING_GASP',
      onClick: () => {
        setStatusFilter((prev) => (prev === 'DYING_GASP' ? '' : 'DYING_GASP'));
        setOpticalFilter('');
        setPage(1);
      },
      tone: 'warn'
    }
  ];

  const toneBoxStyle = (tone: 'accent' | 'online' | 'crit' | 'warn') => {
    if (tone === 'online') {
      return {
        bg: 'var(--badge-online-bg)',
        fg: 'var(--badge-online-fg)',
        border: 'var(--badge-online-border)'
      };
    }
    if (tone === 'crit') {
      return {
        bg: 'var(--badge-crit-bg)',
        fg: 'var(--badge-crit-fg)',
        border: 'var(--badge-crit-border)'
      };
    }
    if (tone === 'warn') {
      return {
        bg: 'var(--badge-warn-bg)',
        fg: 'var(--badge-warn-fg)',
        border: 'var(--badge-warn-border)'
      };
    }
    return {
      bg: 'var(--accent-soft-bg)',
      fg: 'var(--accent-link)',
      border: 'var(--accent-soft-border)'
    };
  };

  const controlStyle = {
    backgroundColor: 'var(--bg-subtle)',
    color: 'var(--text-primary)',
    borderColor: 'var(--border-subtle)'
  };

  const startIndex = data && data.total > 0 ? (data.page - 1) * data.pageSize + 1 : 0;
  const endIndex = data && data.total > 0 ? startIndex + data.items.length - 1 : 0;
  const hasAnyFilter =
    Boolean(searchInput) ||
    Boolean(oltIdFilter) ||
    Boolean(brandFilter) ||
    Boolean(statusFilter) ||
    Boolean(opticalFilter);

  return (
    <div className="space-y-4">
      {/* Page Title + 4-Card KPI Header */}
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
        <div className="space-y-1.5">
          <div className="text-xs flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
            <span>Home</span>
            <span aria-hidden="true">/</span>
            <span style={{ color: 'var(--text-primary)' }}>ONU Management</span>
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
                <rect x="3" y="8" width="18" height="9" rx="2" stroke="currentColor" strokeWidth="1.8" />
                <line x1="7" y1="8" x2="7" y2="4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                <line x1="17" y1="8" x2="17" y2="4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                <circle cx="8" cy="12.5" r="1.2" fill="currentColor" />
                <circle cx="12" cy="12.5" r="1.2" fill="currentColor" />
                <line x1="15.5" y1="12.5" x2="18" y2="12.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            </span>
            <div>
              <h1 className="text-xl font-bold tracking-tight">ONU Management</h1>
              <p className="text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
                Monitoring dan manajemen perangkat ONU pada jaringan OLT ZTE & Huawei.
              </p>
            </div>
          </div>
        </div>

        {/* 4 Icon-Paired KPI Cards */}
        <section
          aria-label="Ringkasan status ONU"
          className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 xl:min-w-[580px]"
        >
          {primaryKpis.map((card) => {
            const tone = toneBoxStyle(card.tone);
            return (
              <button
                key={card.key}
                type="button"
                onClick={card.onClick}
                aria-pressed={card.active}
                className="text-left rounded-lg border p-3 flex items-center gap-3 transition-colors"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: card.active ? 'var(--accent)' : 'var(--border-subtle)',
                  boxShadow: card.active ? 'inset 0 0 0 1px var(--accent)' : undefined
                }}
              >
                <span
                  className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0 border"
                  style={{
                    backgroundColor: tone.bg,
                    color: tone.fg,
                    borderColor: tone.border
                  }}
                >
                  {card.tone === 'accent' && (
                    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                      <rect x="2.5" y="5" width="15" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.6" />
                      <circle cx="6.5" cy="10" r="1.2" fill="currentColor" />
                      <line x1="9.5" y1="10" x2="14.5" y2="10" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                    </svg>
                  )}
                  {card.tone === 'online' && (
                    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                      <circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.6" />
                      <path d="M6.8 10.2L9 12.4L13.5 7.8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                  {card.tone === 'crit' && (
                    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                      <path d="M10 3.2L17 16H3L10 3.2Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
                      <line x1="10" y1="8" x2="10" y2="11.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                      <circle cx="10" cy="13.8" r="0.9" fill="currentColor" />
                    </svg>
                  )}
                  {card.tone === 'warn' && (
                    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                      <circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.6" />
                      <line x1="10" y1="6.5" x2="10" y2="10.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                      <circle cx="10" cy="13.5" r="0.9" fill="currentColor" />
                    </svg>
                  )}
                </span>

                <div className="min-w-0">
                  <span className="text-[11px] font-medium block truncate" style={{ color: 'var(--text-secondary)' }}>
                    {card.label}
                  </span>
                  <div className="flex items-baseline gap-1.5 mt-0.5 flex-wrap">
                    <span className="text-lg font-bold font-mono-telemetry leading-none">
                      {card.value.toLocaleString('id-ID')}
                    </span>
                    {card.subtext && (
                      <span
                        className="text-[11px] font-medium font-mono-telemetry"
                        style={{ color: tone.fg }}
                      >
                        {card.subtext}
                      </span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </section>
      </div>

      {/* Unified Filter + Table + Pagination Panel */}
      <section
        aria-label="Daftar dan filter ONU"
        className="rounded-lg border overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)'
        }}
      >
        {/* Filter Toolbar */}
        <div
          className="p-3.5 border-b flex flex-col gap-2.5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-end">
            <div className="lg:col-span-4">
              <label htmlFor="onu-search" className="sr-only">
                Cari Nama, Deskripsi, SN, ID ONU, atau IP Remote
              </label>
              <div className="relative">
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 18 18"
                  fill="none"
                  aria-hidden="true"
                  className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <circle cx="8" cy="8" r="5.5" stroke="currentColor" strokeWidth="1.6" />
                  <line x1="12.2" y1="12.2" x2="15.8" y2="15.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
                <input
                  id="onu-search"
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Cari nama, SN, ID ONU, atau IP..."
                  className="w-full min-h-[38px] pl-9 pr-3 rounded-md border text-sm"
                  style={controlStyle}
                />
              </div>
            </div>

            <div className="lg:col-span-2">
              <label htmlFor="filter-olt" className="sr-only">
                Filter OLT
              </label>
              <select
                id="filter-olt"
                value={oltIdFilter}
                onChange={(e) => {
                  setOltIdFilter(e.target.value);
                  setPage(1);
                }}
                className="w-full min-h-[38px] px-2.5 rounded-md border text-xs sm:text-sm"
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

            <div className="lg:col-span-2">
              <label htmlFor="filter-brand" className="sr-only">
                Brand
              </label>
              <select
                id="filter-brand"
                value={brandFilter}
                onChange={(e) => {
                  setBrandFilter(e.target.value);
                  setPage(1);
                }}
                className="w-full min-h-[38px] px-2.5 rounded-md border text-xs sm:text-sm"
                style={controlStyle}
              >
                <option value="">Semua Brand</option>
                <option value="zte">ZTE</option>
                <option value="huawei">Huawei</option>
              </select>
            </div>

            <div className="lg:col-span-2">
              <label htmlFor="filter-status" className="sr-only">
                Status ONU
              </label>
              <select
                id="filter-status"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as OnuStatus | '');
                  setPage(1);
                }}
                className="w-full min-h-[38px] px-2.5 rounded-md border text-xs sm:text-sm"
                style={controlStyle}
              >
                <option value="">Semua Status</option>
                <option value="ONLINE">Online</option>
                <option value="LOS">LOS</option>
                <option value="DYING_GASP">DyingGasp</option>
                <option value="OFFLINE">Offline</option>
              </select>
            </div>

            <div className="lg:col-span-2 flex items-center justify-end gap-2">
              {hasAnyFilter && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="min-h-[38px] px-3 rounded-md border text-xs font-medium"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)'
                  }}
                >
                  Reset
                </button>
              )}
              <button
                type="button"
                onClick={() => void fetchOnus()}
                className="min-h-[38px] px-3.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-text-on)'
                }}
              >
                <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path
                    d="M13.5 8A5.5 5.5 0 1 1 12 4.2M13.5 2.5V5.2H10.8"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <span>Muat Ulang</span>
              </button>
            </div>
          </div>

          {/* Secondary Quick Filter Chips */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span style={{ color: 'var(--text-secondary)' }}>Filter cepat:</span>
            <button
              type="button"
              aria-pressed={statusFilter === 'OFFLINE'}
              onClick={() => {
                setStatusFilter((prev) => (prev === 'OFFLINE' ? '' : 'OFFLINE'));
                setOpticalFilter('');
                setPage(1);
              }}
              className="px-2.5 py-1 rounded border font-medium transition-colors"
              style={
                statusFilter === 'OFFLINE'
                  ? {
                      backgroundColor: 'var(--accent-soft-bg)',
                      borderColor: 'var(--accent-soft-border)',
                      color: 'var(--text-primary)'
                    }
                  : {
                      backgroundColor: 'var(--bg-subtle)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)'
                    }
              }
            >
              Offline ({counts.offline.toLocaleString('id-ID')})
            </button>
            <button
              type="button"
              aria-pressed={opticalFilter === 'critical'}
              onClick={() => {
                setOpticalFilter((prev) => (prev === 'critical' ? '' : 'critical'));
                setStatusFilter('');
                setPage(1);
              }}
              className="px-2.5 py-1 rounded border font-medium transition-colors"
              style={
                opticalFilter === 'critical'
                  ? {
                      backgroundColor: 'var(--badge-crit-bg)',
                      borderColor: 'var(--badge-crit-border)',
                      color: 'var(--badge-crit-fg)'
                    }
                  : {
                      backgroundColor: 'var(--bg-subtle)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)'
                    }
              }
            >
              Redaman Kritis ({counts.criticalOptical.toLocaleString('id-ID')})
            </button>
          </div>
        </div>

        {/* Loading State */}
        {loading && (
          <div role="status" className="p-8 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
            Memuat data ONU dari database...
          </div>
        )}

        {/* Error State */}
        {!loading && error && (
          <div
            role="alert"
            className="m-4 rounded-md border p-5 flex items-center justify-between gap-3"
            style={{
              backgroundColor: 'var(--badge-crit-bg)',
              color: 'var(--badge-crit-fg)',
              borderColor: 'var(--badge-crit-border)'
            }}
          >
            <span className="text-sm font-medium">Gagal memuat data ONU: {error}</span>
            <button
              type="button"
              onClick={() => void fetchOnus()}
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

        {/* Empty State */}
        {!loading && !error && data && data.items.length === 0 && (
          <div className="p-8 text-center space-y-3">
            <h2 className="text-base font-bold">
              {olts.length === 0 ? 'Belum ada OLT yang ditambahkan' : 'Tidak ada ONU yang cocok dengan filter'}
            </h2>
            <p className="text-sm max-w-lg mx-auto" style={{ color: 'var(--text-secondary)' }}>
              {olts.length === 0
                ? 'Tambahkan OLT ZTE atau Huawei dengan IP lokal dan akun Telnet/SNMP RO Anda, atau muat data simulator untuk mencoba dashboard.'
                : 'Ubah kata kunci pencarian atau tekan Reset untuk menampilkan seluruh ONU.'}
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
                      backgroundColor: 'var(--bg-subtle)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)'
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
                    backgroundColor: 'var(--bg-subtle)',
                    borderColor: 'var(--border-strong)'
                  }}
                >
                  Reset Semua Filter
                </button>
              )}
            </div>
          </div>
        )}

        {/* Desktop Table */}
        {!loading && !error && data && data.items.length > 0 && (
          <>
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr
                    className="border-b text-xs font-semibold"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)'
                    }}
                  >
                    <th className="py-2.5 px-3">Nama ONU</th>
                    <th className="py-2.5 px-3">ID ONU</th>
                    <th className="py-2.5 px-3">SN Modem</th>
                    <th className="py-2.5 px-3">OLT</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Redaman</th>
                    <th className="py-2.5 px-3">IP Remote</th>
                    <th className="py-2.5 px-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                  {data.items.map((item) => {
                    const ontUrl = buildOntWebUrl(item.remoteIp);
                    return (
                      <tr key={item.id}>
                        <td className="py-2.5 px-3 max-w-[200px]">
                          <div className="font-medium truncate" title={item.name}>
                            {item.name || '--'}
                          </div>
                          {item.description && item.description !== item.name && (
                            <div
                              className="text-[11px] truncate"
                              style={{ color: 'var(--text-secondary)' }}
                              title={item.description}
                            >
                              {item.description}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono-telemetry whitespace-nowrap font-medium">
                          <div className="inline-flex items-center gap-1.5">
                            <span>{item.onuKey}</span>
                            <CopyIconButton
                              label={`Salin ID ONU ${item.onuKey}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleCopyField('ID ONU', item.onuKey);
                              }}
                            />
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono-telemetry whitespace-nowrap text-xs">
                          {item.serialNumber ? (
                            <div className="inline-flex items-center gap-1.5">
                              <span>{item.serialNumber}</span>
                              <CopyIconButton
                                label={`Salin SN Modem ${item.serialNumber}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleCopyField('SN Modem', item.serialNumber);
                                }}
                              />
                            </div>
                          ) : (
                            '--'
                          )}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="font-medium text-xs">{item.oltName}</div>
                          <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                            {item.oltBrand.toUpperCase()}
                            {item.oltSyncMode === 'mock' ? ' (SIM)' : ''}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <StatusBadge status={item.status} />
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <OpticalBadge rxPowerDbm={item.rxPowerDbm} health={item.opticalHealth} />
                        </td>
                        <td className="py-2.5 px-3 font-mono-telemetry whitespace-nowrap text-xs">
                          {!item.remoteIp ? (
                            '--'
                          ) : (
                            <div className="inline-flex items-center gap-1.5">
                              {ontUrl ? (
                                <a
                                  href={ontUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  title="Buka Web ONT (tab baru)"
                                  className="inline-flex items-center gap-1 hover:underline underline-offset-2"
                                  style={{ color: 'var(--accent-link)' }}
                                >
                                  <span>{item.remoteIp}</span>
                                  <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                                    <path
                                      d="M7 1.5H10.5V5M10.2 1.8L5.2 6.8M9.5 7.5V10.2C9.5 10.4 9.3 10.5 9.1 10.5H1.9C1.7 10.5 1.5 10.3 1.5 10.1V2.9C1.5 2.7 1.7 2.5 1.9 2.5H4.5"
                                      stroke="currentColor"
                                      strokeWidth="1.3"
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                    />
                                  </svg>
                                </a>
                              ) : (
                                <span>{item.remoteIp}</span>
                              )}
                              <CopyIconButton
                                label={`Salin IP Remote ${item.remoteIp}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleCopyField('IP Remote', item.remoteIp);
                                }}
                              />
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              aria-label="Detail"
                              title="Buka panel detail ONU"
                              onClick={(e) => {
                                e.stopPropagation();
                                setRefreshError(null);
                                setSelectedOnu(item);
                              }}
                              className="min-w-[32px] min-h-[32px] inline-flex items-center justify-center rounded-md border transition-colors"
                              style={{
                                backgroundColor: 'var(--accent-soft-bg)',
                                color: 'var(--accent-link)',
                                borderColor: 'var(--accent-soft-border)'
                              }}
                            >
                              <svg width="15" height="15" viewBox="0 0 18 18" fill="none" aria-hidden="true">
                                <path
                                  d="M1.8 9C3.3 5.8 6 4 9 4C12 4 14.7 5.8 16.2 9C14.7 12.2 12 14 9 14C6 14 3.3 12.2 1.8 9Z"
                                  stroke="currentColor"
                                  strokeWidth="1.5"
                                />
                                <circle cx="9" cy="9" r="2.2" stroke="currentColor" strokeWidth="1.5" />
                              </svg>
                            </button>
                            <button
                              type="button"
                              aria-label="Live"
                              title="Cek live langsung ke OLT"
                              disabled={refreshingId === item.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleRefreshLive(item.id);
                              }}
                              className="min-w-[32px] min-h-[32px] inline-flex items-center justify-center rounded-md transition-colors disabled:opacity-60"
                              style={{
                                backgroundColor: 'var(--accent)',
                                color: 'var(--accent-text-on)'
                              }}
                            >
                              <svg
                                width="14"
                                height="14"
                                viewBox="0 0 16 16"
                                fill="none"
                                aria-hidden="true"
                                className={refreshingId === item.id ? 'animate-spin' : ''}
                              >
                                <path
                                  d="M13.5 8A5.5 5.5 0 1 1 12 4.2M13.5 2.5V5.2H10.8"
                                  stroke="currentColor"
                                  strokeWidth="1.6"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                />
                              </svg>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List (No horizontal overflow) */}
            <div className="lg:hidden divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {data.items.map((item) => {
                const ontUrl = buildOntWebUrl(item.remoteIp);
                return (
                  <article key={item.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-medium truncate" style={{ color: 'var(--text-secondary)' }}>
                          {item.oltName} ({item.oltBrand.toUpperCase()})
                        </div>
                        <h2 className="font-bold text-sm truncate">{item.name || item.onuKey}</h2>
                      </div>
                      <StatusBadge status={item.status} />
                    </div>

                    <div className="text-xs truncate" style={{ color: 'var(--text-secondary)' }}>
                      {item.description || '--'}
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                      <div>
                        <span style={{ color: 'var(--text-secondary)' }} className="block">
                          ID ONU
                        </span>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="font-mono-telemetry font-semibold">{item.onuKey}</span>
                          <CopyIconButton
                            compact={false}
                            label={`Salin ID ONU ${item.onuKey}`}
                            onClick={() => void handleCopyField('ID ONU', item.onuKey)}
                          />
                        </div>
                      </div>
                      <div>
                        <span style={{ color: 'var(--text-secondary)' }} className="block">
                          SN Modem
                        </span>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="font-mono-telemetry font-semibold break-all">
                            {item.serialNumber || '--'}
                          </span>
                          {item.serialNumber && (
                            <CopyIconButton
                              compact={false}
                              label={`Salin SN Modem ${item.serialNumber}`}
                              onClick={() => void handleCopyField('SN Modem', item.serialNumber)}
                            />
                          )}
                        </div>
                      </div>
                      <div>
                        <span style={{ color: 'var(--text-secondary)' }} className="block">
                          IP Remote
                        </span>
                        {!item.remoteIp ? (
                          <span className="font-mono-telemetry font-semibold">--</span>
                        ) : (
                          <div className="flex items-center gap-1.5 mt-0.5">
                            {ontUrl ? (
                              <a
                                href={ontUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-mono-telemetry font-semibold hover:underline underline-offset-2 break-all"
                                style={{ color: 'var(--accent-link)' }}
                              >
                                {item.remoteIp}
                              </a>
                            ) : (
                              <span className="font-mono-telemetry font-semibold break-all">
                                {item.remoteIp}
                              </span>
                            )}
                            <CopyIconButton
                              compact={false}
                              label={`Salin IP Remote ${item.remoteIp}`}
                              onClick={() => void handleCopyField('IP Remote', item.remoteIp)}
                            />
                          </div>
                        )}
                      </div>
                      <div>
                        <span style={{ color: 'var(--text-secondary)' }} className="block">
                          Redaman
                        </span>
                        <OpticalBadge rxPowerDbm={item.rxPowerDbm} health={item.opticalHealth} />
                      </div>
                    </div>

                    <div className="flex gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => {
                          setRefreshError(null);
                          setSelectedOnu(item);
                        }}
                        className="flex-1 min-h-[44px] px-3 rounded-md border text-sm font-medium"
                        style={{ borderColor: 'var(--border-strong)' }}
                      >
                        Detail
                      </button>
                      <button
                        type="button"
                        disabled={refreshingId === item.id}
                        onClick={() => void handleRefreshLive(item.id)}
                        className="flex-1 min-h-[44px] px-3 rounded-md text-sm font-semibold disabled:opacity-60"
                        style={{
                          backgroundColor: 'var(--accent)',
                          color: 'var(--accent-text-on)'
                        }}
                      >
                        {refreshingId === item.id ? 'Cek...' : 'Cek Live'}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Numbered Pagination Footer */}
            <div
              className="px-4 py-3 border-t flex flex-wrap items-center justify-between gap-3 text-xs"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)'
              }}
            >
              <span>
                Menampilkan {startIndex.toLocaleString('id-ID')} - {endIndex.toLocaleString('id-ID')} dari{' '}
                {data.total.toLocaleString('id-ID')} data
              </span>

              <div className="flex items-center gap-1 flex-wrap">
                <button
                  type="button"
                  aria-label="Halaman sebelumnya"
                  disabled={data.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="min-w-[34px] min-h-[34px] px-2 rounded border font-medium disabled:opacity-40"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)'
                  }}
                >
                  &lt;
                </button>

                {buildPageNumbers(data.page, data.totalPages).map((entry, idx) =>
                  entry === 'ellipsis' ? (
                    <span key={`e-${idx}`} className="px-1.5">
                      ...
                    </span>
                  ) : (
                    <button
                      key={entry}
                      type="button"
                      aria-current={entry === data.page ? 'page' : undefined}
                      onClick={() => setPage(entry)}
                      className="min-w-[34px] min-h-[34px] px-2.5 rounded border font-mono-telemetry font-semibold transition-colors"
                      style={
                        entry === data.page
                          ? {
                              backgroundColor: 'var(--accent)',
                              borderColor: 'var(--accent)',
                              color: 'var(--accent-text-on)'
                            }
                          : {
                              backgroundColor: 'var(--bg-subtle)',
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-primary)'
                            }
                      }
                    >
                      {entry}
                    </button>
                  )
                )}

                <button
                  type="button"
                  aria-label="Halaman berikutnya"
                  disabled={data.page >= data.totalPages}
                  onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
                  className="min-w-[34px] min-h-[34px] px-2 rounded border font-medium disabled:opacity-40"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)'
                  }}
                >
                  &gt;
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      <OnuDetailDrawer
        onu={selectedOnu}
        onClose={() => setSelectedOnu(null)}
        onRefreshLive={handleRefreshLive}
        refreshing={selectedOnu !== null && refreshingId === selectedOnu.id}
        refreshError={refreshError}
        onNotify={onNotify}
      />
    </div>
  );
}
