import type { DuplicateDetectionResponse, DuplicateFieldType, OltSummary } from '@nms-olt/shared';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { apiClient } from '../api/client';
import { StatusBadge } from '../components/StatusBadge';
import {
  Empty,
  FilterTabs,
  LoadError,
  Loading,
  NoOlts,
  PageHeader,
  rowClick,
  type NoOltActions
} from '../components/ui';
import { Pager } from './OnuDashboardPage';

const PAGE_SIZE = 25;

const FIELDS: Record<DuplicateFieldType, { label: string; hint: string }> = {
  serial_number: { label: 'SN modem', hint: 'SN yang sama terdaftar lebih dari sekali, biasanya sisa data modem yang dipindah.' },
  pppoe_username: { label: 'Username PPPoE', hint: 'Satu akun PPPoE dipakai di lebih dari satu ONU.' },
  name: { label: 'Nama', hint: 'Nama yang sama bisa jadi memang pelanggan berbeda.' }
};

interface DuplicatesPageProps extends NoOltActions {
  olts: OltSummary[];
  dataRevision: number;
  onInspectOnu: (oltId: number, onuKey: string) => void;
}

export function DuplicatesPage({ olts, dataRevision, onInspectOnu, ...noOltActions }: DuplicatesPageProps) {
  const [type, setType] = useState<DuplicateFieldType>('serial_number');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [crossOltOnly, setCrossOltOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<DuplicateDetectionResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput.trim()), 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    setPage(1);
  }, [type, search, crossOltOnly]);

  const load = useCallback(async () => {
    const request = ++requestRef.current;
    try {
      const res = await apiClient.getDuplicates({
        type,
        search: search || undefined,
        crossOltOnly: crossOltOnly || undefined,
        page,
        pageSize: PAGE_SIZE
      });
      if (request !== requestRef.current) return;
      setData(res);
      setError(null);
    } catch (err) {
      if (request === requestRef.current) setError((err as Error).message);
    }
  }, [type, search, crossOltOnly, page]);

  useEffect(() => {
    void load();
  }, [load, dataRevision]);

  const summary = data?.summary;

  return (
    <div className="space-y-4">
      <PageHeader title="Duplikat" note={FIELDS[type].hint} />

      {error && <LoadError what="data duplikat" error={error} onRetry={() => void load()} />}
      {!data && !error && <Loading>Mencari data duplikat...</Loading>}
      {data && olts.length === 0 && data.summary.totalGroups === 0 && <NoOlts {...noOltActions} />}

      {data && (olts.length > 0 || data.summary.totalGroups > 0) && (
        <>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
            <input
              type="search"
              aria-label="Cari data duplikat"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Cari nama, username, SN, atau OLT"
              className="field"
              style={{ flex: '1 1 260px', width: 'auto' }}
            />
            {(crossOltOnly || (summary?.crossOltGroups ?? 0) > 0) && (
              <label className="inline-flex items-center gap-2 text-sm min-h-[40px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={crossOltOnly}
                  onChange={(e) => setCrossOltOnly(e.target.checked)}
                  className="w-4 h-4"
                />
                Hanya yang beda OLT ({summary?.crossOltGroups ?? 0})
              </label>
            )}
          </div>

          <FilterTabs<DuplicateFieldType>
            label="Jenis duplikat"
            value={type}
            onChange={setType}
            items={(Object.keys(FIELDS) as DuplicateFieldType[]).map((id) => ({
              id,
              label: FIELDS[id].label,
              count: summary?.byField[id]
            }))}
          />

          {data.groups.length === 0 ? (
            <Empty
              title={
                search || crossOltOnly
                  ? 'Tidak ada duplikat yang cocok'
                  : `Tidak ada ${FIELDS[type].label} yang duplikat`
              }
            />
          ) : (
            <>
              <div className="panel overflow-x-auto">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Nama</th>
                      <th>ID ONU</th>
                      <th className="hidden md:table-cell">Username PPPoE</th>
                      <th className="hidden md:table-cell">SN modem</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.groups.map((group) => (
                      <Fragment key={group.id}>
                        <tr style={{ backgroundColor: 'var(--bg-subtle)' }}>
                          <th
                            colSpan={5}
                            scope="rowgroup"
                            style={{ color: 'var(--text-primary)', fontSize: '0.8125rem', whiteSpace: 'normal' }}
                          >
                            <span className="font-semibold break-all">{group.displayValue}</span>
                            <span className="muted ml-3 font-normal">
                              {group.count} ONU{group.crossOlt && ` di ${group.oltCount} OLT`}
                            </span>
                          </th>
                        </tr>
                        {group.items.map((item) => (
                          <tr
                            key={`${group.id}-${item.id}`}
                            data-clickable
                            onClick={rowClick(() => onInspectOnu(item.oltId, item.onuKey))}
                          >
                            <td className="max-w-[118px] md:max-w-[260px]">
                              <button
                                type="button"
                                className="block max-w-full truncate font-medium text-left min-h-[28px]"
                                title={`Buka detail ${item.name || item.onuKey}`}
                                onClick={() => onInspectOnu(item.oltId, item.onuKey)}
                              >
                                {item.name || item.onuKey}
                              </button>
                            </td>
                            <td className="whitespace-nowrap">
                              <span className="font-mono-telemetry text-[13px]">{item.onuKey}</span>
                              <div className="text-xs muted">{item.oltName}</div>
                            </td>
                            <td className="hidden md:table-cell font-mono-telemetry text-[13px]">
                              {item.pppoeUsername || '-'}
                            </td>
                            <td className="hidden md:table-cell font-mono-telemetry text-[13px]">
                              {item.serialNumber || '-'}
                            </td>
                            <td>
                              <StatusBadge status={item.status} />
                            </td>
                          </tr>
                        ))}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pager
                page={data.page}
                totalPages={data.totalPages}
                label={`${data.totalFilteredGroups.toLocaleString('id-ID')} duplikat`}
                onChange={setPage}
              />
            </>
          )}
        </>
      )}
    </div>
  );
}
