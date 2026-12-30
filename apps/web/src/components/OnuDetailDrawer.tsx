import { extractEffectivePppoeUsername, type OnuRecord } from '@nms-olt/shared';
import { useState, type ReactNode } from 'react';
import { buildOntWebUrl, buildOnuSummaryText, copyTextToClipboard } from '../utils/clipboard';
import { OnuHistorySection } from './OnuHistorySection';
import { canRestart, restartHint } from './RestartOnuDialog';
import { OpticalBadge } from './OpticalBadge';
import { StatusBadge } from './StatusBadge';
import { CopyButton, Drawer, formatDateTime, STATUS_HINT, timeAgo } from './ui';

interface OnuDetailDrawerProps {
  onu: OnuRecord;
  onClose: () => void;
  onRefreshLive: (onuId: number) => Promise<void>;
  onRestart: (onu: OnuRecord) => void;
  refreshing: boolean;
  refreshError: string | null;
}

function Row({ label, copy, children }: { label: string; copy?: string | null; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3 min-h-[42px] py-1.5">
      <dt className="w-[132px] shrink-0 text-[13px] muted">{label}</dt>
      <dd className="flex-1 min-w-0 text-sm break-words">{children}</dd>
      {copy && <CopyButton value={copy} label={label} />}
    </div>
  );
}

const dbm = (value: number | null) => (value !== null ? `${value.toFixed(2)} dBm` : '-');
const time = (iso: string | null) => (iso ? formatDateTime(iso) : 'Belum tercatat');

export function OnuDetailDrawer({
  onu,
  onClose,
  onRefreshLive,
  onRestart,
  refreshing,
  refreshError
}: OnuDetailDrawerProps) {
  const [showPassword, setShowPassword] = useState(false);
  const [summaryState, setSummaryState] = useState('Salin ringkasan');

  const primaryWan =
    onu.wanInterfaces.find((w) => w.mode.toLowerCase().includes('pppoe') || Boolean(w.username)) ??
    onu.wanInterfaces[0];
  const username = extractEffectivePppoeUsername(onu.wanInterfaces, onu.description);
  const password = primaryWan?.password ?? null;
  const webUrl = buildOntWebUrl(onu.remoteIp);

  const copySummary = async () => {
    const ok = await copyTextToClipboard(buildOnuSummaryText(onu, username));
    setSummaryState(ok ? 'Ringkasan tersalin' : 'Gagal menyalin');
    window.setTimeout(() => setSummaryState('Salin ringkasan'), 1500);
  };

  return (
    <Drawer
      title={onu.name || onu.onuKey}
      onClose={onClose}
      header={
        <p className="text-sm muted">
          <span className="font-mono-telemetry">{onu.onuKey}</span> di {onu.oltName}
          {onu.oltSyncMode === 'mock' && ' (simulator)'}
        </p>
      }
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <StatusBadge status={onu.status} />
          {onu.rxPowerDbm !== null && <OpticalBadge rxPowerDbm={onu.rxPowerDbm} health={onu.opticalHealth} />}
        </div>
        {onu.status !== 'ONLINE' && (
          <p className="text-sm muted">
            {STATUS_HINT[onu.status]}.
            {onu.lastSeenAt && ` Terakhir online ${timeAgo(onu.lastSeenAt)}.`}
          </p>
        )}
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            className="btn btn-primary"
            disabled={refreshing}
            onClick={() => void onRefreshLive(onu.id)}
          >
            {refreshing ? 'Mengecek ke OLT...' : 'Cek Live'}
          </button>
          <button
            type="button"
            className="btn"
            disabled={!canRestart(onu)}
            title={restartHint(onu)}
            onClick={() => onRestart(onu)}
          >
            Restart modem
          </button>
          {webUrl && (
            <a href={webUrl} target="_blank" rel="noopener noreferrer" className="btn">
              Buka web modem
            </a>
          )}
          <button type="button" className="btn" onClick={() => void copySummary()}>
            {summaryState}
          </button>
        </div>
        {refreshError && (
          <div role="alert" className="notice notice-crit">
            Cek Live gagal: {refreshError}
          </div>
        )}
        <p className="text-[13px] muted">Data diperbarui {timeAgo(onu.updatedAt)}.</p>
      </div>

      <dl className="divide-y">
        <Row label="ID ONU" copy={onu.onuKey}>
          <span className="font-mono-telemetry">{onu.onuKey}</span>
        </Row>
        <Row label="SN modem" copy={onu.serialNumber}>
          <span className="font-mono-telemetry">{onu.serialNumber || '-'}</span>
        </Row>
        <Row label="IP remote" copy={onu.remoteIp}>
          <span className="font-mono-telemetry">{onu.remoteIp || '-'}</span>
        </Row>
        <Row label="Username PPPoE" copy={username}>
          <span className="font-mono-telemetry break-all">{username || '-'}</span>
        </Row>
        {password && (
          <div className="flex items-center gap-3 min-h-[42px] py-1.5">
            <dt className="w-[132px] shrink-0 text-[13px] muted">Password PPPoE</dt>
            <dd className="flex-1 min-w-0 text-sm font-mono-telemetry break-all">
              {showPassword ? password : '\u2022'.repeat(8)}
            </dd>
            <button
              type="button"
              className="text-[13px] font-medium min-h-[32px]"
              style={{ color: 'var(--accent-link)' }}
              aria-pressed={showPassword}
              onClick={() => setShowPassword((v) => !v)}
            >
              {showPassword ? 'Sembunyikan' : 'Tampilkan'}
            </button>
            <SecretCopy value={password} />
          </div>
        )}
        {onu.description && onu.description !== onu.name && <Row label="Deskripsi">{onu.description}</Row>}
      </dl>

      <OnuHistorySection onuId={onu.id} refreshKey={onu.updatedAt} />

      <details>
        <summary className="text-sm font-medium min-h-[36px]">Detail teknis</summary>
        <dl className="divide-y mt-1">
          <Row label="Rx modem">{dbm(onu.rxPowerDbm)}</Row>
          <Row label="Tx modem">{dbm(onu.txPowerDbm)}</Row>
          <Row label="Rx di OLT">{dbm(onu.oltRxPowerDbm)}</Row>
          <Row label="Status di OLT">{onu.rawStatus || '-'}</Row>
          <Row label="Penyebab down">{onu.lastDownCause || '-'}</Row>
          {onu.rawSnHex && (
            <Row label="SN (hex)">
              <span className="font-mono-telemetry break-all">{onu.rawSnHex}</span>
            </Row>
          )}
          {onu.wanInterfaces.map((wan) => (
            <Row key={wan.wanIndex} label={`WAN ${wan.wanIndex} (${wan.mode})`}>
              {wan.status}, IP {wan.currentIp || '-'}, gateway {wan.currentGateway || '-'}, VLAN {wan.cvlan ?? '-'}
              {wan.username && `, user ${wan.username}`}
            </Row>
          ))}
          <Row label="Terakhir online">{time(onu.lastSeenAt)}</Row>
          <Row label="Data diperbarui">{time(onu.updatedAt)}</Row>
          <Row label="IP diperbarui">{time(onu.wanIpUpdatedAt)}</Row>
        </dl>
      </details>
    </Drawer>
  );
}

/** Like CopyButton, but never puts the password in a label or tooltip. */
function SecretCopy({ value }: { value: string }) {
  const [label, setLabel] = useState('Salin');
  return (
    <button
      type="button"
      className="text-[13px] font-medium min-h-[32px]"
      style={{ color: 'var(--accent-link)' }}
      aria-label={`${label} password PPPoE`}
      onClick={async () => {
        setLabel((await copyTextToClipboard(value)) ? 'Tersalin' : 'Gagal');
        window.setTimeout(() => setLabel('Salin'), 1500);
      }}
    >
      {label}
    </button>
  );
}
