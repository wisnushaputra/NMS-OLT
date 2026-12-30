import type { OnuRecord } from '@nms-olt/shared';
import { useEffect, useRef, useState } from 'react';
import { apiClient } from '../api/client';
import type { ToastInput } from './ToastViewport';

export const canRestart = (onu: OnuRecord) => onu.status === 'ONLINE' && onu.oltSyncMode !== 'snmp_only';

export const restartHint = (onu: OnuRecord) =>
  onu.oltSyncMode === 'snmp_only'
    ? 'Restart memerlukan Telnet'
    : onu.status !== 'ONLINE'
      ? 'Hanya modem yang online bisa di-restart'
      : 'Restart modem pelanggan ini';

export function RestartOnuDialog({
  onu,
  onClose,
  onNotify
}: {
  onu: OnuRecord;
  onClose: () => void;
  onNotify: (toast: ToastInput) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const restart = async () => {
    setBusy(true);
    setError(null);
    try {
      await apiClient.restartOnu(onu.id, onu.onuKey);
      onNotify({
        tone: 'success',
        title: `Restart ${onu.name || onu.onuKey} dikirim`,
        detail: 'Modem biasanya online lagi dalam beberapa menit. Tekan Cek Live untuk memastikan.'
      });
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby="restart-title"
      className="panel m-auto w-[calc(100vw-2rem)] max-w-md p-5 shadow-xl backdrop:bg-slate-900/60"
      style={{ color: 'var(--text-primary)' }}
      // Keep Escape and Tab from also reaching the detail panel underneath.
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <h2 id="restart-title" className="text-lg font-semibold break-words">
        Restart modem {onu.name || onu.onuKey}?
      </h2>
      <p className="mt-1 text-sm muted">
        <span className="font-mono-telemetry">{onu.onuKey}</span> di {onu.oltName}, SN{' '}
        <span className="font-mono-telemetry">{onu.serialNumber || '-'}</span>
      </p>
      <p className="mt-3 text-sm">
        Internet pelanggan ini terputus sampai modem menyala lagi. OLT dan pelanggan lain tidak ikut di-restart.
      </p>
      {error && (
        <div role="alert" className="notice notice-crit mt-3">
          {error}
        </div>
      )}
      <div className="mt-5 flex justify-end gap-2.5">
        <button type="button" className="btn" autoFocus disabled={busy} onClick={onClose}>
          Batal
        </button>
        <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void restart()}>
          {busy ? 'Mengirim perintah...' : 'Restart modem'}
        </button>
      </div>
    </dialog>
  );
}
