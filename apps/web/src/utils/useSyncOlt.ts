import { useState } from 'react';
import { apiClient } from '../api/client';
import type { ToastInput } from '../components/ToastViewport';

/** Runs "Sync" for one OLT at a time per page and reports the outcome as a toast. */
export function useSyncOlt(onNotify: (toast: ToastInput) => void, onDone: () => Promise<void>) {
  const [syncingId, setSyncingId] = useState<number | null>(null);

  const sync = async (oltId: number, name: string) => {
    setSyncingId(oltId);
    try {
      const res = await apiClient.syncOltNow(oltId);
      await onDone();
      if (!res.ok) {
        onNotify({ tone: 'error', title: `Sync ${name} gagal`, detail: res.message });
      } else if (res.protocolUsed === 'skipped') {
        onNotify({ tone: 'warning', title: `Sync ${name} sedang berjalan`, detail: res.message });
      } else {
        onNotify({
          tone: 'success',
          title: `Sync ${name} selesai`,
          detail: `${res.onuCount.toLocaleString('id-ID')} ONU dalam ${(res.durationMs / 1000).toFixed(0)} detik`
        });
      }
    } catch (err) {
      onNotify({ tone: 'error', title: `Sync ${name} gagal`, detail: (err as Error).message });
    } finally {
      setSyncingId(null);
    }
  };

  return { syncingId, sync };
}
