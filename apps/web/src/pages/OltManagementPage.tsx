import type { ConnectionTestResult, CreateOltInput, OltSummary, UpdateOltInput } from '@nms-olt/shared';
import { useState, type ReactNode } from 'react';
import { apiClient } from '../api/client';
import { OltFormModal } from '../components/OltFormModal';
import type { ToastInput } from '../components/ToastViewport';
import { Empty, LoadError, Loading, OnlineBar, PageHeader, timeAgo } from '../components/ui';
import { useSyncOlt } from '../utils/useSyncOlt';

interface OltManagementPageProps {
  olts: OltSummary[];
  loading: boolean;
  error: string | null;
  viewSwitch: ReactNode;
  onRefreshOlts: () => Promise<void>;
  onSeedSimulator: () => Promise<void>;
  seedingSimulator: boolean;
  onNotify: (toast: ToastInput) => void;
}

const BRAND_LABEL = { zte: 'ZTE', huawei: 'Huawei' };

export function OltManagementPage({
  olts,
  loading,
  error,
  viewSwitch,
  onRefreshOlts,
  onSeedSimulator,
  seedingSimulator,
  onNotify
}: OltManagementPageProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingOlt, setEditingOlt] = useState<OltSummary | null>(null);
  const [actionBusyId, setActionBusyId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ oltName: string; ok: boolean; lines: string[] } | null>(null);
  const { syncingId, sync } = useSyncOlt(onNotify, onRefreshOlts);

  const handleSave = async (
    payload: CreateOltInput | UpdateOltInput,
    editingId?: number
  ) => {
    if (editingId) {
      await apiClient.updateOlt(editingId, payload as UpdateOltInput);
    } else {
      await apiClient.createOlt(payload as CreateOltInput);
    }
    await onRefreshOlts();
    onNotify({
      tone: 'success',
      title: editingId ? 'OLT berhasil diperbarui' : 'OLT berhasil ditambahkan',
      detail: payload.name
    });
  };

  const handleTest = async (olt: OltSummary) => {
    setActionBusyId(olt.id);
    setFeedback(null);
    try {
      const res: ConnectionTestResult = await apiClient.testOltConnection(olt.id);
      setFeedback({
        oltName: olt.name,
        ok: res.ok,
        lines: [
          ...res.details,
          `Waktu uji: ${res.durationMs} ms`
        ]
      });
      onNotify({
        tone: res.ok ? 'success' : 'error',
        title: res.ok ? `Uji koneksi ${olt.name} berhasil` : `Uji koneksi ${olt.name} gagal`,
        detail: `${res.details[0] ?? (res.ok ? 'Terhubung' : 'Gagal')} (${res.durationMs} ms)`
      });
    } catch (err) {
      const msg = (err as Error).message;
      setFeedback({
        oltName: olt.name,
        ok: false,
        lines: [msg]
      });
      onNotify({
        tone: 'error',
        title: `Uji koneksi ${olt.name} gagal`,
        detail: msg
      });
    } finally {
      setActionBusyId(null);
    }
  };

  const handleDelete = async (olt: OltSummary) => {
    setActionBusyId(olt.id);
    setFeedback(null);
    try {
      await apiClient.deleteOlt(olt.id);
      setModalOpen(false);
      await onRefreshOlts();
      onNotify({
        tone: 'success',
        title: `OLT ${olt.name} dihapus`,
        detail: 'Data OLT dan ONU terkait telah dibersihkan.'
      });
    } catch (err) {
      const msg = (err as Error).message;
      setFeedback({
        oltName: olt.name,
        ok: false,
        lines: [msg]
      });
      onNotify({
        tone: 'error',
        title: `Gagal menghapus ${olt.name}`,
        detail: msg
      });
    } finally {
      setActionBusyId(null);
    }
  };

  const openForm = (olt: OltSummary | null) => {
    setEditingOlt(olt);
    setModalOpen(true);
  };

  return (
    <div className="space-y-4">
      <PageHeader title="Daftar OLT">
        {viewSwitch}
        <button type="button" className="btn btn-primary" onClick={() => openForm(null)}>
          Tambah OLT
        </button>
      </PageHeader>

      {feedback && (
        <div
          role="status"
          className={`notice ${feedback.ok ? 'notice-ok' : 'notice-crit'} flex items-start justify-between gap-3`}
        >
          <div>
            <div className="font-semibold">{feedback.oltName}</div>
            <ul className="mt-1 space-y-0.5">
              {feedback.lines.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            style={{ color: 'inherit', borderColor: 'currentColor' }}
            onClick={() => setFeedback(null)}
          >
            Tutup
          </button>
        </div>
      )}

      {error && <LoadError what="daftar OLT" error={error} onRetry={() => void onRefreshOlts()} />}
      {loading && olts.length === 0 && !error && <Loading>Memuat daftar OLT...</Loading>}

      {!loading && !error && olts.length === 0 && (
        <Empty title="Belum ada OLT">
          <p>Tekan Tambah OLT untuk memasukkan IP dan akun OLT Anda, atau coba dulu dengan data simulator.</p>
          <button type="button" className="btn" disabled={seedingSimulator} onClick={() => void onSeedSimulator()}>
            {seedingSimulator ? 'Memuat simulator...' : 'Coba simulator'}
          </button>
        </Empty>
      )}

      {olts.length > 0 && (
        <ul className="panel divide-y">
          {olts.map((olt) => {
            const busy = actionBusyId === olt.id || syncingId === olt.id;
            return (
              <li key={olt.id} className="px-4 py-3.5 flex flex-wrap items-center gap-x-6 gap-y-3">
                <div className="min-w-0 flex-[1_1_190px]">
                  <h2 className="font-semibold truncate">{olt.name}</h2>
                  <p className="text-[13px] muted">
                    {BRAND_LABEL[olt.brand]} <span className="font-mono-telemetry">{olt.host}</span>
                    {olt.syncMode === 'mock' && ' (simulator)'}
                  </p>
                </div>
                <div className="flex-[2_1_220px] text-sm space-y-1">
                  <OnlineBar
                    online={olt.onlineCount}
                    los={olt.losCount}
                    dyingGasp={olt.dyingGaspCount}
                    offline={olt.offlineCount}
                    total={olt.onuCount}
                  />
                  <p className="text-[13px] muted">
                    {!olt.enabled
                      ? 'Sync otomatis dimatikan'
                      : olt.lastSyncAt
                        ? `Sync ${timeAgo(olt.lastSyncAt)}`
                        : 'Belum pernah sync'}
                    {olt.enabled && olt.syncMode === 'telnet_only' && ', hanya lewat tombol Sync'}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={busy || syncingId !== null}
                    onClick={() => void sync(olt.id, olt.name)}
                  >
                    {syncingId === olt.id ? 'Menyinkronkan...' : 'Sync'}
                  </button>
                  <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void handleTest(olt)}>
                    {actionBusyId === olt.id ? 'Menguji...' : 'Uji koneksi'}
                  </button>
                  <button type="button" className="btn btn-sm" onClick={() => openForm(olt)}>
                    Edit
                  </button>
                </div>
                {olt.lastSyncError && (
                  <p className="w-full text-[13px]" style={{ color: 'var(--badge-crit-fg)' }}>
                    Masalah terakhir: {olt.lastSyncError}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <OltFormModal
        open={modalOpen}
        editingOlt={editingOlt}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSave}
        onDelete={handleDelete}
      />
    </div>
  );
}
