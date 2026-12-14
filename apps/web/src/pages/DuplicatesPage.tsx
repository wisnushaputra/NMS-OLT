import {
  classifyOpticalPower,
  type DuplicateDetectionResponse,
  type DuplicateFieldType,
  type DuplicateGroupRecord,
  type OltSummary
} from '@nms-olt/shared';
import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '../api/client';
import { OpticalBadge } from '../components/OpticalBadge';
import { StatusBadge } from '../components/StatusBadge';

interface DuplicatesPageProps {
  olts: OltSummary[];
  dataRevision: number;
  onInspectOnu: (oltId: number, onuKey: string) => void;
  onGoToOlts: () => void;
  onSeedSimulator: () => Promise<void>;
  seedingSimulator: boolean;
}

const FIELD_META: Record<
  DuplicateFieldType,
  { label: string; shortLabel: string; bg: string; fg: string; border: string }
> = {
  serial_number: {
    label: 'SN Modem Duplikat',
    shortLabel: 'SN Modem',
    bg: 'var(--badge-crit-bg)',
    fg: 'var(--badge-crit-fg)',
    border: 'var(--badge-crit-border)'
  },
  pppoe_username: {
    label: 'Username PPPoE Duplikat',
    shortLabel: 'Username PPPoE',
    bg: 'var(--badge-warn-bg)',
    fg: 'var(--badge-warn-fg)',
    border: 'var(--badge-warn-border)'
  },
  name: {
    label: 'Nama Customer Duplikat',
    shortLabel: 'Nama Customer',
    bg: 'var(--bg-subtle)',
    fg: 'var(--text-primary)',
    border: 'var(--border-strong)'
  }
};

export function DuplicatesPage({
  olts,
  dataRevision,
  onInspectOnu,
  onGoToOlts,
  onSeedSimulator,
  seedingSimulator
}: DuplicatesPageProps) {
  const [typeFilter, setTypeFilter] = useState<DuplicateFieldType | ''>('');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [crossOltOnly, setCrossOltOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const [data, setData] = useState<DuplicateDetectionResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    setPage(1);
  }, [typeFilter, debouncedSearch, crossOltOnly, pageSize]);

  const loadDuplicates = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getDuplicates({
        type: typeFilter || undefined,
        search: debouncedSearch || undefined,
        crossOltOnly: crossOltOnly || undefined,
        page,
        pageSize
      });
      setData(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [typeFilter, debouncedSearch, crossOltOnly, page, pageSize]);

  useEffect(() => {
    void loadDuplicates();
  }, [loadDuplicates, dataRevision]);

  const summary = data?.summary ?? {
    totalGroups: 0,
    totalAffectedOnus: 0,
    crossOltGroups: 0,
    byField: { name: 0, pppoe_username: 0, serial_number: 0 }
  };

  const kpiCards = [
    {
      key: 'all',
      label: 'Total Grup Duplikat',
      value: summary.totalGroups,
      active: typeFilter === '' && !crossOltOnly,
      highlightWarn: false,
      onClick: () => {
        setTypeFilter('');
        setCrossOltOnly(false);
      }
    },
    {
      key: 'cross',
      label: 'Lintas OLT',
      value: summary.crossOltGroups,
      active: crossOltOnly,
      highlightWarn: summary.crossOltGroups > 0,
      onClick: () => setCrossOltOnly((prev) => !prev)
    },
    {
      key: 'sn',
      label: 'SN Modem',
      value: summary.byField.serial_number,
      active: typeFilter === 'serial_number',
      highlightWarn: false,
      onClick: () => setTypeFilter((prev) => (prev === 'serial_number' ? '' : 'serial_number'))
    },
    {
      key: 'pppoe',
      label: 'Username PPPoE',
      value: summary.byField.pppoe_username,
      active: typeFilter === 'pppoe_username',
      highlightWarn: false,
      onClick: () => setTypeFilter((prev) => (prev === 'pppoe_username' ? '' : 'pppoe_username'))
    },
    {
      key: 'name',
      label: 'Nama Customer',
      value: summary.byField.name,
      active: typeFilter === 'name',
      highlightWarn: false,
      onClick: () => setTypeFilter((prev) => (prev === 'name' ? '' : 'name'))
    }
  ];

  const inputStyle = {
    backgroundColor: 'var(--bg-surface)',
    color: 'var(--text-primary)',
    borderColor: 'var(--border-strong)'
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Deteksi Data Duplikat</h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            Mendeteksi Nama Customer, Username PPPoE, dan SN Modem yang tercatat ganda di dalam satu OLT maupun antar seluruh perangkat OLT.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadDuplicates()}
          className="min-h-[44px] px-4 py-2 rounded-md border text-sm font-medium"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)'
          }}
        >
          Muat Ulang Deteksi
        </button>
      </div>

      {/* KPI Strip */}
      <section
        aria-label="Ringkasan duplikasi data ONU"
        className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3"
      >
        {kpiCards.map((card) => (
          <button
            key={card.key}
            type="button"
            onClick={card.onClick}
            aria-pressed={card.active}
            className="text-left rounded-md border p-3.5 min-h-[76px] transition-colors"
            style={{
              backgroundColor: card.highlightWarn ? 'var(--badge-warn-bg)' : 'var(--bg-surface)',
              color: card.highlightWarn ? 'var(--badge-warn-fg)' : 'var(--text-primary)',
              borderColor: card.active
                ? 'var(--accent)'
                : card.highlightWarn
                  ? 'var(--badge-warn-border)'
                  : 'var(--border-subtle)',
              boxShadow: card.active ? 'inset 0 0 0 1px var(--accent)' : undefined
            }}
          >
            <span
              className="text-xs font-medium block"
              style={{ color: card.highlightWarn ? 'var(--badge-warn-fg)' : 'var(--text-secondary)' }}
            >
              {card.label}
            </span>
            <span className="text-2xl font-bold font-mono-telemetry mt-1 block">
              {card.value.toLocaleString('id-ID')}
            </span>
          </button>
        ))}
      </section>

      {/* Filter Bar */}
      <section
        aria-label="Filter data duplikat"
        className="rounded-md border p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)'
        }}
      >
        <div className="md:col-span-5">
          <label htmlFor="dup-search" className="block text-xs font-semibold mb-1">
            Cari Nilai / OLT / ID ONU
          </label>
          <input
            id="dup-search"
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Nama, username@domain, SN modem, nama OLT..."
            className="w-full min-h-[42px] px-3 rounded border text-sm"
            style={inputStyle}
          />
        </div>

        <div className="md:col-span-4">
          <label htmlFor="dup-filter-type" className="block text-xs font-semibold mb-1">
            Jenis Duplikat
          </label>
          <select
            id="dup-filter-type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as DuplicateFieldType | '')}
            className="w-full min-h-[42px] px-3 rounded border text-sm"
            style={inputStyle}
          >
            <option value="">Semua Jenis</option>
            <option value="serial_number">SN Modem</option>
            <option value="pppoe_username">Username PPPoE</option>
            <option value="name">Nama Customer</option>
          </select>
        </div>

        <div className="md:col-span-3 flex items-center justify-between gap-2 min-h-[42px]">
          <label className="flex items-center gap-2 text-sm cursor-pointer select-none">
            <input
              type="checkbox"
              checked={crossOltOnly}
              onChange={(e) => setCrossOltOnly(e.target.checked)}
              className="w-4 h-4 rounded"
            />
            <span>Hanya Lintas OLT</span>
          </label>

          {(typeFilter !== '' || searchInput !== '' || crossOltOnly) && (
            <button
              type="button"
              onClick={() => {
                setTypeFilter('');
                setSearchInput('');
                setDebouncedSearch('');
                setCrossOltOnly(false);
              }}
              className="min-h-[38px] px-3 rounded border text-xs font-medium"
              style={{
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)'
              }}
            >
              Reset
            </button>
          )}
        </div>
      </section>

      {/* Error State */}
      {error && (
        <div
          role="alert"
          className="rounded-md border p-4 text-sm flex flex-wrap items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--badge-crit-bg)',
            color: 'var(--badge-crit-fg)',
            borderColor: 'var(--badge-crit-border)'
          }}
        >
          <span>Gagal memuat deteksi duplikat: {error}</span>
          <button
            type="button"
            onClick={() => void loadDuplicates()}
            className="min-h-[36px] px-3 py-1 rounded border text-xs font-semibold"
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

      {/* Loading State */}
      {loading && (
        <div
          className="rounded-md border p-6 space-y-3"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)'
          }}
        >
          <p className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
            Memeriksa duplikasi data ONU di semua perangkat OLT...
          </p>
          <div className="h-16 rounded animate-pulse" style={{ backgroundColor: 'var(--bg-subtle)' }} />
          <div className="h-16 rounded animate-pulse" style={{ backgroundColor: 'var(--bg-subtle)' }} />
        </div>
      )}

      {/* Empty State: no OLTs registered */}
      {!loading && !error && olts.length === 0 && (
        <div
          className="rounded-md border p-8 text-center space-y-3"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)'
          }}
        >
          <h2 className="text-lg font-semibold">Belum Ada OLT Terdaftar</h2>
          <p className="text-sm max-w-md mx-auto" style={{ color: 'var(--text-secondary)' }}>
            Tambahkan OLT ZTE atau Huawei terlebih dahulu agar sistem dapat mendeteksi data ONU yang duplikat.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={onGoToOlts}
              className="min-h-[44px] px-4 py-2 rounded-md text-sm font-semibold"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text-on)' }}
            >
              Tambah OLT Pertama
            </button>
            <button
              type="button"
              onClick={() => void onSeedSimulator()}
              disabled={seedingSimulator}
              className="min-h-[44px] px-4 py-2 rounded-md text-sm font-medium border disabled:opacity-60"
              style={{
                borderColor: 'var(--border-strong)',
                backgroundColor: 'var(--bg-subtle)',
                color: 'var(--text-primary)'
              }}
            >
              {seedingSimulator ? 'Menyiapkan Simulator...' : 'Isi Data Simulasi (ZTE + Huawei)'}
            </button>
          </div>
        </div>
      )}

      {/* Empty State: clean / no duplicates matching filter */}
      {!loading && !error && olts.length > 0 && (data?.groups.length ?? 0) === 0 && (
        <div
          className="rounded-md border p-8 text-center space-y-2"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)'
          }}
        >
          <h2 className="text-lg font-semibold">
            {summary.totalGroups === 0
              ? 'Tidak Ada Data Duplikat Ditemukan'
              : 'Tidak Ada Duplikat yang Cocok dengan Filter'}
          </h2>
          <p className="text-sm max-w-lg mx-auto" style={{ color: 'var(--text-secondary)' }}>
            {summary.totalGroups === 0
              ? 'Seluruh Nama Customer, Username PPPoE, dan SN Modem di OLT yang tersimpan saat ini unik.'
              : 'Ubah kata kunci pencarian atau reset filter untuk melihat semua grup duplikat.'}
          </p>
        </div>
      )}

      {/* Duplicate Group Cards */}
      {!loading && !error && data && data.groups.length > 0 && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            <span>
              Menampilkan halaman {data.page} dari {data.totalPages} ({data.totalFilteredGroups.toLocaleString('id-ID')} grup duplikat, {summary.totalAffectedOnus.toLocaleString('id-ID')} total ONU terdampak).
            </span>
            <div className="flex items-center gap-2">
              <label htmlFor="dup-page-size" className="text-xs font-medium">
                Per halaman
              </label>
              <select
                id="dup-page-size"
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                className="min-h-[38px] px-2.5 rounded border text-xs"
                style={inputStyle}
              >
                <option value={15}>15</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
              </select>
            </div>
          </div>

          {data.groups.map((group) => (
            <DuplicateGroupCard key={group.id} group={group} onInspectOnu={onInspectOnu} />
          ))}

          {/* Pagination */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-sm">
            <span style={{ color: 'var(--text-secondary)' }}>
              Halaman {data.page} dari {data.totalPages} ({data.totalFilteredGroups.toLocaleString('id-ID')} grup)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={data.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="min-h-[44px] px-4 rounded border font-medium disabled:opacity-45"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-strong)'
                }}
              >
                Sebelumnya
              </button>
              <button
                type="button"
                disabled={data.page >= data.totalPages}
                onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
                className="min-h-[44px] px-4 rounded border font-medium disabled:opacity-45"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-strong)'
                }}
              >
                Berikutnya
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function DuplicateGroupCard({
  group,
  onInspectOnu
}: {
  group: DuplicateGroupRecord;
  onInspectOnu: (oltId: number, onuKey: string) => void;
}) {
  const meta = FIELD_META[group.field];

  return (
    <section
      aria-label={`${meta.label}: ${group.displayValue}`}
      className="rounded-md border overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)'
      }}
    >
      <div
        className="px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2"
        style={{
          backgroundColor: 'var(--bg-subtle)',
          borderColor: 'var(--border-subtle)'
        }}
      >
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span
            className="inline-flex items-center px-2 py-0.5 rounded border text-xs font-semibold"
            style={{
              backgroundColor: meta.bg,
              color: meta.fg,
              borderColor: meta.border
            }}
          >
            {meta.shortLabel}
          </span>

          <span className="font-mono-telemetry font-semibold text-sm break-all">
            {group.displayValue}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            className="inline-flex items-center px-2 py-0.5 rounded border font-medium"
            style={{
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              borderColor: 'var(--border-strong)'
            }}
          >
            {group.count} ONU
          </span>
          {group.crossOlt ? (
            <span
              className="inline-flex items-center px-2 py-0.5 rounded border font-semibold"
              style={{
                backgroundColor: 'var(--badge-warn-bg)',
                color: 'var(--badge-warn-fg)',
                borderColor: 'var(--badge-warn-border)'
              }}
            >
              Lintas {group.oltCount} OLT
            </span>
          ) : (
            <span
              className="inline-flex items-center px-2 py-0.5 rounded border"
              style={{
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-secondary)',
                borderColor: 'var(--border-subtle)'
              }}
            >
              1 OLT
            </span>
          )}
        </div>
      </div>

      {/* Desktop Table */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-sm text-left border-collapse">
          <thead>
            <tr
              className="border-b text-xs uppercase tracking-wider"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)'
              }}
            >
              <th className="py-2.5 px-4 font-semibold">OLT</th>
              <th className="py-2.5 px-4 font-semibold">ID ONU</th>
              <th className="py-2.5 px-4 font-semibold">Nama Customer</th>
              <th className="py-2.5 px-4 font-semibold">Username PPPoE</th>
              <th className="py-2.5 px-4 font-semibold">SN Modem</th>
              <th className="py-2.5 px-4 font-semibold">Status</th>
              <th className="py-2.5 px-4 font-semibold">Redaman</th>
              <th className="py-2.5 px-4 font-semibold">IP Remote</th>
              <th className="py-2.5 px-4 font-semibold text-right">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {group.items.map((item) => (
              <tr
                key={`${group.id}-${item.id}`}
                className="border-b last:border-b-0"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <td className="py-2.5 px-4">
                  <div className="font-medium">{item.oltName}</div>
                  <div className="text-xs uppercase" style={{ color: 'var(--text-secondary)' }}>
                    {item.oltBrand}
                  </div>
                </td>
                <td className="py-2.5 px-4 font-mono-telemetry">{item.onuKey}</td>
                <td className="py-2.5 px-4">{item.name || '-'}</td>
                <td className="py-2.5 px-4 font-mono-telemetry text-xs">
                  {item.pppoeUsername || '-'}
                </td>
                <td className="py-2.5 px-4 font-mono-telemetry text-xs">
                  {item.serialNumber || '-'}
                </td>
                <td className="py-2.5 px-4">
                  <StatusBadge status={item.status} />
                </td>
                <td className="py-2.5 px-4">
                  <OpticalBadge
                    rxPowerDbm={item.rxPowerDbm}
                    health={classifyOpticalPower(item.rxPowerDbm)}
                  />
                </td>
                <td className="py-2.5 px-4 font-mono-telemetry text-xs">
                  {item.remoteIp || '-'}
                </td>
                <td className="py-2.5 px-4 text-right">
                  <button
                    type="button"
                    onClick={() => onInspectOnu(item.oltId, item.onuKey)}
                    className="min-h-[36px] px-3 py-1 rounded border text-xs font-semibold"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--accent)',
                      borderColor: 'var(--border-strong)'
                    }}
                  >
                    Lihat ONU
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile Cards */}
      <div className="md:hidden divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
        {group.items.map((item) => (
          <div key={`${group.id}-m-${item.id}`} className="p-4 space-y-2.5 text-sm">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-semibold">
                  {item.oltName}{' '}
                  <span className="text-xs uppercase" style={{ color: 'var(--text-secondary)' }}>
                    ({item.oltBrand})
                  </span>
                </div>
                <div className="text-xs font-mono-telemetry" style={{ color: 'var(--text-secondary)' }}>
                  ID ONU: {item.onuKey}
                </div>
              </div>
              <StatusBadge status={item.status} />
            </div>

            <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
              <div>
                <dt style={{ color: 'var(--text-secondary)' }}>Nama Customer</dt>
                <dd className="font-medium break-words">{item.name || '-'}</dd>
              </div>
              <div>
                <dt style={{ color: 'var(--text-secondary)' }}>Redaman</dt>
                <dd>
                  <OpticalBadge
                    rxPowerDbm={item.rxPowerDbm}
                    health={classifyOpticalPower(item.rxPowerDbm)}
                  />
                </dd>
              </div>
              <div className="col-span-2">
                <dt style={{ color: 'var(--text-secondary)' }}>Username PPPoE</dt>
                <dd className="font-mono-telemetry break-all">{item.pppoeUsername || '-'}</dd>
              </div>
              <div>
                <dt style={{ color: 'var(--text-secondary)' }}>SN Modem</dt>
                <dd className="font-mono-telemetry break-all">{item.serialNumber || '-'}</dd>
              </div>
              <div>
                <dt style={{ color: 'var(--text-secondary)' }}>IP Remote</dt>
                <dd className="font-mono-telemetry">{item.remoteIp || '-'}</dd>
              </div>
            </dl>

            <button
              type="button"
              onClick={() => onInspectOnu(item.oltId, item.onuKey)}
              className="w-full min-h-[42px] px-3 py-2 rounded border text-xs font-semibold"
              style={{
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--accent)',
                borderColor: 'var(--border-strong)'
              }}
            >
              Lihat ONU
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
