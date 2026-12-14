import { extractEffectivePppoeUsername, type OnuRecord } from '@nms-olt/shared';
import { useEffect, useState } from 'react';
import { buildOntWebUrl, buildOnuSummaryText, copyTextToClipboard } from '../utils/clipboard';
import { OnuHistorySection } from './OnuHistorySection';
import { OpticalBadge } from './OpticalBadge';
import { StatusBadge } from './StatusBadge';
import type { ToastInput } from './ToastViewport';

interface OnuDetailDrawerProps {
  onu: OnuRecord | null;
  onClose: () => void;
  onRefreshLive: (onuId: number) => Promise<void>;
  refreshing: boolean;
  refreshError: string | null;
  onNotify: (toast: ToastInput) => void;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return 'Belum tercatat';
  return new Date(iso).toLocaleString('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'medium'
  });
}

export function OnuDetailDrawer({
  onu,
  onClose,
  onRefreshLive,
  refreshing,
  refreshError,
  onNotify
}: OnuDetailDrawerProps) {
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [showPppoePassword, setShowPppoePassword] = useState(false);

  useEffect(() => {
    setShowPppoePassword(false);
  }, [onu?.id]);

  useEffect(() => {
    if (!onu) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onu, onClose]);

  if (!onu) return null;

  const primaryWan =
    onu.wanInterfaces.find((w) => w.mode.toLowerCase().includes('pppoe') || Boolean(w.username)) ??
    onu.wanInterfaces[0];
  const pppoeUsername = extractEffectivePppoeUsername(onu.wanInterfaces, onu.description);
  const pppoePassword = primaryWan?.password ?? null;
  const ontWebUrl = buildOntWebUrl(onu.remoteIp);

  const copyValue = async (
    field: string,
    label: string,
    value: string | null,
    sensitive = false
  ) => {
    if (!value) return;
    const ok = await copyTextToClipboard(value);
    if (ok) {
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 1500);
      onNotify({
        tone: 'success',
        title: `${label} disalin`,
        detail: sensitive ? 'Tersalin ke clipboard' : value
      });
    } else {
      onNotify({
        tone: 'error',
        title: `Gagal menyalin ${label}`,
        detail: 'Browser memblokir akses clipboard'
      });
    }
  };

  const handleCopySummary = async () => {
    const ok = await copyTextToClipboard(buildOnuSummaryText(onu, pppoeUsername));
    if (ok) {
      setCopiedField('summary');
      window.setTimeout(() => setCopiedField(null), 1500);
      onNotify({
        tone: 'success',
        title: 'Ringkasan ONU disalin',
        detail: `${onu.onuKey} | ${onu.name || onu.oltName}`
      });
    } else {
      onNotify({
        tone: 'error',
        title: 'Gagal menyalin ringkasan ONU',
        detail: 'Browser memblokir akses clipboard'
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      style={{ backgroundColor: 'rgba(15, 23, 42, 0.55)' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="onu-drawer-title"
        className="w-full max-w-xl h-full overflow-y-auto border-l shadow-xl flex flex-col"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-primary)'
        }}
      >
        <div
          className="px-5 py-4 border-b flex items-start justify-between gap-4 sticky top-0 z-10"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)'
          }}
        >
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className="text-xs font-semibold px-2 py-0.5 rounded border uppercase"
                style={{
                  borderColor: 'var(--border-subtle)',
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--text-secondary)'
                }}
              >
                {onu.oltBrand.toUpperCase()}
              </span>
              <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                {onu.oltName}
              </span>
              {onu.oltSyncMode === 'mock' && (
                <span
                  className="text-xs font-semibold px-1.5 py-0.5 rounded border"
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
            <h2 id="onu-drawer-title" className="text-lg font-bold mt-1">
              {onu.name || onu.onuKey}
            </h2>
            <p className="text-xs font-mono-telemetry mt-0.5" style={{ color: 'var(--text-secondary)' }}>
              ID ONU: {onu.onuKey}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panel detail ONU"
            className="min-h-[44px] min-w-[44px] px-3 rounded-md border text-sm font-medium"
            style={{
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
              backgroundColor: 'var(--bg-page)'
            }}
          >
            Tutup
          </button>
        </div>

        <div className="p-5 space-y-5 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <StatusBadge status={onu.status} />
              <OpticalBadge rxPowerDbm={onu.rxPowerDbm} health={onu.opticalHealth} />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopySummary()}
                className="min-h-[44px] px-3.5 py-2 rounded-md text-xs font-semibold border transition-colors"
                style={{
                  backgroundColor: 'var(--bg-page)',
                  color: 'var(--text-primary)',
                  borderColor: 'var(--border-strong)'
                }}
              >
                {copiedField === 'summary' ? 'Ringkasan Tersalin' : 'Salin Ringkasan'}
              </button>

              <button
                type="button"
                disabled={refreshing}
                onClick={() => void onRefreshLive(onu.id)}
                className="min-h-[44px] px-4 py-2 rounded-md text-sm font-semibold border transition-colors disabled:opacity-60"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-text-on)',
                  borderColor: 'var(--accent)'
                }}
              >
                {refreshing ? 'Mengambil data live...' : 'Cek Live ke OLT'}
              </button>
            </div>
          </div>

          {refreshError && (
            <div
              role="alert"
              className="p-3 rounded-md border text-sm"
              style={{
                backgroundColor: 'var(--badge-crit-bg)',
                color: 'var(--badge-crit-fg)',
                borderColor: 'var(--badge-crit-border)'
              }}
            >
              Gagal refresh live: {refreshError}
            </div>
          )}

          <section
            className="rounded-md border divide-y"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="p-3.5 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  ID ONU
                </div>
                <div className="font-mono-telemetry text-sm font-semibold">{onu.onuKey}</div>
              </div>
              <button
                type="button"
                onClick={() => void copyValue('onuKey', 'ID ONU', onu.onuKey)}
                className="min-h-[36px] px-2.5 py-1 rounded border text-xs font-medium"
                style={{ borderColor: 'var(--border-strong)' }}
              >
                {copiedField === 'onuKey' ? 'Tersalin' : 'Salin'}
              </button>
            </div>

            <div className="p-3.5">
              <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                Nama Customer
              </div>
              <div className="text-sm font-medium mt-0.5">{onu.name || '--'}</div>
            </div>

            <div className="p-3.5">
              <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                Deskripsi
              </div>
              <div className="text-sm mt-0.5">{onu.description || '--'}</div>
            </div>

            <div className="p-3.5 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  SN Modem
                </div>
                <div className="font-mono-telemetry text-sm font-semibold">
                  {onu.serialNumber || '--'}
                </div>
                {onu.rawSnHex && (
                  <div
                    className="font-mono-telemetry text-xs mt-0.5"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Hex: {onu.rawSnHex}
                  </div>
                )}
              </div>
              <button
                type="button"
                disabled={!onu.serialNumber}
                onClick={() => void copyValue('sn', 'SN Modem', onu.serialNumber)}
                className="min-h-[36px] px-2.5 py-1 rounded border text-xs font-medium disabled:opacity-50"
                style={{ borderColor: 'var(--border-strong)' }}
              >
                {copiedField === 'sn' ? 'Tersalin' : 'Salin'}
              </button>
            </div>

            <div className="p-3.5 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  IP Remote ONU
                </div>
                <div className="font-mono-telemetry text-sm font-semibold">
                  {onu.remoteIp || 'Belum terbaca / tidak aktif'}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {ontWebUrl && (
                  <a
                    href={ontWebUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[36px] inline-flex items-center px-2.5 py-1 rounded border text-xs font-medium"
                    style={{
                      borderColor: 'var(--border-strong)',
                      color: 'var(--accent-link)'
                    }}
                  >
                    Buka Web ONT
                  </a>
                )}
                <button
                  type="button"
                  disabled={!onu.remoteIp}
                  onClick={() => void copyValue('ip', 'IP Remote', onu.remoteIp)}
                  className="min-h-[36px] px-2.5 py-1 rounded border text-xs font-medium disabled:opacity-50"
                  style={{ borderColor: 'var(--border-strong)' }}
                >
                  {copiedField === 'ip' ? 'Tersalin' : 'Salin'}
                </button>
              </div>
            </div>

            <div className="p-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Username PPPoE
                </div>
                <div className="font-mono-telemetry text-sm font-semibold break-all">
                  {pppoeUsername || '--'}
                </div>
              </div>
              <button
                type="button"
                disabled={!pppoeUsername}
                onClick={() => void copyValue('pppoeUser', 'Username PPPoE', pppoeUsername)}
                className="min-h-[36px] px-2.5 py-1 rounded border text-xs font-medium disabled:opacity-50 shrink-0"
                style={{ borderColor: 'var(--border-strong)' }}
              >
                {copiedField === 'pppoeUser' ? 'Tersalin' : 'Salin'}
              </button>
            </div>

            <div className="p-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Password PPPoE
                </div>
                <div className="font-mono-telemetry text-sm font-semibold break-all">
                  {pppoePassword
                    ? showPppoePassword
                      ? pppoePassword
                      : '••••••••'
                    : '--'}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={!pppoePassword}
                  aria-pressed={showPppoePassword}
                  onClick={() => setShowPppoePassword((v) => !v)}
                  className="min-h-[36px] px-2.5 py-1 rounded border text-xs font-medium disabled:opacity-50"
                  style={{ borderColor: 'var(--border-strong)' }}
                >
                  {showPppoePassword ? 'Sembunyikan' : 'Tampilkan'}
                </button>
                <button
                  type="button"
                  disabled={!pppoePassword}
                  onClick={() => void copyValue('pppoePass', 'Password PPPoE', pppoePassword, true)}
                  className="min-h-[36px] px-2.5 py-1 rounded border text-xs font-medium disabled:opacity-50"
                  style={{ borderColor: 'var(--border-strong)' }}
                >
                  {copiedField === 'pppoePass' ? 'Tersalin' : 'Salin'}
                </button>
              </div>
            </div>
          </section>

          <section
            className="rounded-md border p-3.5 space-y-2"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <h3 className="text-sm font-semibold">Telemetri Optik & Status OLT</h3>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <span className="text-xs block" style={{ color: 'var(--text-secondary)' }}>
                  ONT Rx Power
                </span>
                <span className="font-mono-telemetry font-semibold">
                  {onu.rxPowerDbm !== null ? `${onu.rxPowerDbm.toFixed(2)} dBm` : '--'}
                </span>
              </div>
              <div>
                <span className="text-xs block" style={{ color: 'var(--text-secondary)' }}>
                  ONT Tx Power
                </span>
                <span className="font-mono-telemetry font-semibold">
                  {onu.txPowerDbm !== null ? `${onu.txPowerDbm.toFixed(2)} dBm` : '--'}
                </span>
              </div>
              <div>
                <span className="text-xs block" style={{ color: 'var(--text-secondary)' }}>
                  OLT Rx Power
                </span>
                <span className="font-mono-telemetry font-semibold">
                  {onu.oltRxPowerDbm !== null ? `${onu.oltRxPowerDbm.toFixed(2)} dBm` : '--'}
                </span>
              </div>
              <div>
                <span className="text-xs block" style={{ color: 'var(--text-secondary)' }}>
                  Status Mentah OLT
                </span>
                <span className="font-mono-telemetry">{onu.rawStatus || '--'}</span>
              </div>
              <div className="col-span-2">
                <span className="text-xs block" style={{ color: 'var(--text-secondary)' }}>
                  Penyebab Down Terakhir (Last Down Cause)
                </span>
                <span className="font-mono-telemetry text-xs">{onu.lastDownCause || '--'}</span>
              </div>
            </div>
          </section>

          {onu.wanInterfaces.length > 0 && (
            <section
              className="rounded-md border p-3.5 space-y-2"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <h3 className="text-sm font-semibold">Interface WAN Terbaca di OLT</h3>
              <div className="space-y-2">
                {onu.wanInterfaces.map((wan) => (
                  <div
                    key={wan.wanIndex}
                    className="rounded border p-2.5 text-xs space-y-1"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      backgroundColor: 'var(--bg-page)'
                    }}
                  >
                    <div className="flex justify-between font-semibold">
                      <span>
                        WAN #{wan.wanIndex} ({wan.mode})
                      </span>
                      <span>{wan.status}</span>
                    </div>
                    <div className="font-mono-telemetry">
                      IP: {wan.currentIp || '--'} | GW: {wan.currentGateway || '--'}
                    </div>
                    <div style={{ color: 'var(--text-secondary)' }}>
                      VLAN: {wan.cvlan ?? '--'} | User: {wan.username || '--'}
                      {wan.password
                        ? ` | Pass: ${showPppoePassword ? wan.password : '••••••••'}`
                        : ''}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <OnuHistorySection onuId={onu.id} refreshKey={onu.updatedAt} />

          <section
            className="text-xs space-y-1 pt-2 border-t"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
          >
            <div>Sinkronisasi data terakhir: {formatDateTime(onu.updatedAt)}</div>
            <div>Update IP Remote terakhir: {formatDateTime(onu.wanIpUpdatedAt)}</div>
            <div>Terakhir terpantau Online: {formatDateTime(onu.lastSeenAt)}</div>
          </section>
        </div>
      </div>
    </div>
  );
}
