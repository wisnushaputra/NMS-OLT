import type { OltPonHealthRecord, OltSummary, OnuRecord, PonPortStatusRecord } from '@nms-olt/shared';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { apiClient } from '../api/client';
import { OltTopologyTree } from '../components/OltTopologyTree';
import { OpticalBadge } from '../components/OpticalBadge';
import { StatusBadge } from '../components/StatusBadge';
import {
  Drawer,
  Empty,
  LoadError,
  Loading,
  NoOlts,
  OltSelect,
  OnlineBar,
  PageHeader,
  type NoOltActions
} from '../components/ui';

interface TopologyPageProps extends NoOltActions {
  olts: OltSummary[];
  oltsLoading: boolean;
  dataRevision: number;
  viewSwitch: ReactNode;
  onInspectPonOnus: (oltId: number, ponKey: string) => void;
  onInspectOnu: (oltId: number, onuKey: string) => void;
}

const LEGEND = [
  { label: 'Normal', color: 'var(--badge-online-fg)' },
  { label: 'Gangguan', color: 'var(--badge-warn-fg)' },
  { label: 'Mati', color: 'var(--badge-crit-fg)' }
];

export function TopologyPage({
  olts,
  oltsLoading,
  dataRevision,
  viewSwitch,
  onInspectPonOnus,
  onInspectOnu,
  ...noOltActions
}: TopologyPageProps) {
  const [chosenId, setChosenId] = useState('');
  const [problemsOnly, setProblemsOnly] = useState(false);
  const [olt, setOlt] = useState<OltPonHealthRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedPon, setSelectedPon] = useState<PonPortStatusRecord | null>(null);

  const oltId = chosenId || (olts[0] ? String(olts[0].id) : '');

  const load = useCallback(async () => {
    if (!oltId) return;
    try {
      const res = await apiClient.getOltPonStatus({ oltId: Number(oltId) });
      setOlt(res.olts[0] ?? null);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [oltId]);

  useEffect(() => {
    void load();
  }, [load, dataRevision]);

  const shown = olt && String(olt.oltId) === oltId ? olt : null;
  const pons = shown?.pons.filter((p) => !problemsOnly || p.health !== 'HEALTHY') ?? [];

  return (
    <div className="space-y-4">
      <PageHeader title="Status PON">{viewSwitch}</PageHeader>

      {!oltsLoading && olts.length === 0 && <NoOlts {...noOltActions} />}

      {olts.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 text-sm">
          <OltSelect olts={olts} value={oltId} onChange={setChosenId} allLabel={null} />
          <label className="inline-flex items-center gap-2 min-h-[40px] cursor-pointer">
            <input
              type="checkbox"
              checked={problemsOnly}
              onChange={(e) => setProblemsOnly(e.target.checked)}
              className="w-4 h-4"
            />
            Hanya yang bermasalah
          </label>
          <span className="flex items-center gap-4 muted sm:ml-auto">
            {LEGEND.map((l) => (
              <span key={l.label} className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: l.color }} aria-hidden="true" />
                {l.label}
              </span>
            ))}
          </span>
        </div>
      )}

      {error && <LoadError what="topologi" error={error} onRetry={() => void load()} />}
      {!shown && !error && (oltsLoading || olts.length > 0) && <Loading>Memuat topologi...</Loading>}

      {shown && shown.pons.length === 0 && (
        <Empty title="Belum ada port PON">
          <p>Jalankan Sync untuk {shown.oltName} terlebih dahulu.</p>
        </Empty>
      )}
      {shown && shown.pons.length > 0 && pons.length === 0 && (
        <Empty title={`Semua port PON di ${shown.oltName} normal`} />
      )}
      {shown && pons.length > 0 && (
        <OltTopologyTree
          olt={{ ...shown, pons }}
          selectedPonKey={selectedPon?.ponKey ?? null}
          onSelectPon={(_oltId, pon) => setSelectedPon(pon)}
        />
      )}

      {shown && selectedPon && (
        <PonDrawer
          oltName={shown.oltName}
          pon={selectedPon}
          onClose={() => setSelectedPon(null)}
          onShowAll={() => onInspectPonOnus(selectedPon.oltId, selectedPon.ponKey)}
          onInspectOnu={onInspectOnu}
        />
      )}
    </div>
  );
}

function PonDrawer({
  oltName,
  pon,
  onClose,
  onShowAll,
  onInspectOnu
}: {
  oltName: string;
  pon: PonPortStatusRecord;
  onClose: () => void;
  onShowAll: () => void;
  onInspectOnu: (oltId: number, onuKey: string) => void;
}) {
  const [onus, setOnus] = useState<OnuRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await apiClient.listOnus({
        oltId: pon.oltId,
        search: `${pon.ponKey}:`,
        page: 1,
        pageSize: 200
      });
      setOnus(res.items.filter((o) => `${o.frame}/${o.slot}/${o.port}` === pon.ponKey));
    } catch (err) {
      setError((err as Error).message);
    }
  }, [pon.oltId, pon.ponKey]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Drawer
      title={`PON ${pon.ponKey}`}
      onClose={onClose}
      header={<p className="text-sm muted">{oltName}</p>}
    >
      <div className="space-y-3 text-sm">
        <OnlineBar
          online={pon.onlineCount}
          los={pon.losCount}
          dyingGasp={pon.dyingGaspCount}
          offline={pon.offlineCount}
          total={pon.totalOnus}
        />
        <p className="muted">
          {pon.losCount} LOS, {pon.dyingGaspCount} DyingGasp, {pon.offlineCount} offline
          {pon.avgRxPowerDbm !== null && `. Rata-rata redaman ${pon.avgRxPowerDbm.toFixed(2)} dBm`}.
        </p>
        {pon.downIndication && <p>{pon.downIndication}</p>}
        <button type="button" className="btn" onClick={onShowAll}>
          Buka di Data ONU
        </button>
      </div>

      {error && <LoadError what="daftar ONU" error={error} onRetry={() => void load()} />}
      {!onus && !error && <p className="text-sm muted">Memuat daftar ONU...</p>}
      {onus && (
        <ul className="divide-y">
          {onus.map((onu) => (
            <li key={onu.id}>
              <button
                type="button"
                className="w-full min-h-[48px] py-2 flex items-center gap-3 text-left text-sm hover:underline underline-offset-2"
                onClick={() => onInspectOnu(onu.oltId, onu.onuKey)}
              >
                <span className="font-mono-telemetry w-8 shrink-0 muted">{onu.onuNumber}</span>
                <span className="flex-1 min-w-0 truncate">{onu.name || onu.onuKey}</span>
                {onu.status === 'ONLINE' ? (
                  <OpticalBadge rxPowerDbm={onu.rxPowerDbm} health={onu.opticalHealth} />
                ) : (
                  <StatusBadge status={onu.status} />
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Drawer>
  );
}
