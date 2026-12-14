import type {
  ConnectionTestResult,
  CreateOltInput,
  OltSummary,
  UpdateOltInput
} from '@nms-olt/shared';
import { useState } from 'react';
import { apiClient } from '../api/client';
import { OltFormModal } from '../components/OltFormModal';
import type { ToastInput } from '../components/ToastViewport';

interface OltManagementPageProps {
  olts: OltSummary[];
  loading: boolean;
  error: string | null;
  onRefreshOlts: () => Promise<void>;
  onSeedSimulator: () => Promise<void>;
  seedingSimulator: boolean;
  onNotify: (toast: ToastInput) => void;
}

export function OltManagementPage({
  olts,
  loading,
  error,
  onRefreshOlts,
  onSeedSimulator,
  seedingSimulator,
  onNotify
}: OltManagementPageProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingOlt, setEditingOlt] = useState<OltSummary | null>(null);
  const [actionBusyId, setActionBusyId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{
    oltName: string;
    ok: boolean;
    lines: string[];
  } | null>(null);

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
        title: res.ok ? `Test koneksi ${olt.name} berhasil` : `Test koneksi ${olt.name} gagal`,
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
        title: `Test koneksi ${olt.name} gagal`,
        detail: msg
      });
    } finally {
      setActionBusyId(null);
    }
  };

  const handleSync = async (olt: OltSummary) => {
    setActionBusyId(olt.id);
    setFeedback(null);
    try {
      const res = await apiClient.syncOltNow(olt.id);
      setFeedback({
        oltName: olt.name,
        ok: res.ok,
        lines: [`${res.message} (${res.protocolUsed}, ${res.durationMs} ms)`]
      });
      await onRefreshOlts();

      if (res.ok && res.protocolUsed === 'skipped') {
        onNotify({
          tone: 'warning',
          title: `Sync ${olt.name} sedang berjalan`,
          detail: res.message
        });
      } else if (res.ok) {
        onNotify({
          tone: 'success',
          title: `Sync OLT ${olt.name} selesai`,
          detail: `${res.onuCount.toLocaleString('id-ID')} ONU tersinkronisasi (${(res.durationMs / 1000).toFixed(1)} dtk)`
        });
      } else {
        onNotify({
          tone: 'error',
          title: `Sync OLT ${olt.name} gagal`,
          detail: res.message
        });
      }
    } catch (err) {
      const msg = (err as Error).message;
      setFeedback({
        oltName: olt.name,
        ok: false,
        lines: [msg]
      });
      onNotify({
        tone: 'error',
        title: `Sync OLT ${olt.name} gagal`,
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
      setConfirmDeleteId(null);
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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Daftar OLT</h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            Kelola OLT ZTE dan Huawei beserta akses Telnet pribadi dan SNMPv2c Read-Only.
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            disabled={seedingSimulator}
            onClick={() => void onSeedSimulator()}
            className="min-h-[44px] px-4 py-2 rounded-md border text-sm font-medium disabled:opacity-60"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)'
            }}
          >
            {seedingSimulator ? 'Memuat Simulator...' : 'Muat 3 OLT Simulator'}
          </button>

          <button
            type="button"
            onClick={() => {
              setEditingOlt(null);
              setModalOpen(true);
            }}
            className="min-h-[44px] px-4 py-2 rounded-md text-sm font-semibold"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-text-on)'
            }}
          >
            Tambah OLT
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className="rounded-md border p-4 text-sm flex items-start justify-between gap-3"
          style={
            feedback.ok
              ? {
                  backgroundColor: 'var(--badge-online-bg)',
                  color: 'var(--badge-online-fg)',
                  borderColor: 'var(--badge-online-border)'
                }
              : {
                  backgroundColor: 'var(--badge-crit-bg)',
                  color: 'var(--badge-crit-fg)',
                  borderColor: 'var(--badge-crit-border)'
                }
          }
        >
          <div>
            <div className="font-bold">{feedback.oltName}</div>
            <ul className="list-disc pl-5 mt-1 space-y-0.5">
              {feedback.lines.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="min-h-[36px] px-2.5 rounded border text-xs font-medium"
            style={{ borderColor: 'currentColor' }}
          >
            Tutup
          </button>
        </div>
      )}

      {loading && (
        <div
          role="status"
          className="rounded-md border p-8 text-center text-sm"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)'
          }}
        >
          Memuat daftar OLT...
        </div>
      )}

      {!loading && error && (
        <div
          role="alert"
          className="rounded-md border p-5 flex items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--badge-crit-bg)',
            color: 'var(--badge-crit-fg)',
            borderColor: 'var(--badge-crit-border)'
          }}
        >
          <span className="text-sm font-medium">Gagal memuat daftar OLT: {error}</span>
          <button
            type="button"
            onClick={() => void onRefreshOlts()}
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

      {!loading && !error && olts.length === 0 && (
        <div
          className="rounded-md border p-8 text-center space-y-3"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)'
          }}
        >
          <h2 className="text-base font-bold">Belum ada OLT terdaftar</h2>
          <p className="text-sm max-w-lg mx-auto" style={{ color: 'var(--text-secondary)' }}>
            Tambahkan hingga 18 unit OLT ZTE & Huawei Anda dengan IP lokal dan kredensial Telnet/SNMP RO, atau gunakan mode Simulator untuk uji coba.
          </p>
        </div>
      )}

      {!loading && !error && olts.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {olts.map((olt) => {
            const isBusy = actionBusyId === olt.id;
            return (
              <article
                key={olt.id}
                className="rounded-md border p-4 space-y-3 flex flex-col justify-between"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)'
                }}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className="text-xs font-semibold px-2 py-0.5 rounded border uppercase"
                          style={{
                            backgroundColor: 'var(--bg-subtle)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-secondary)'
                          }}
                        >
                          {olt.brand} / {olt.modelProfile}
                        </span>
                        {olt.syncMode === 'mock' && (
                          <span
                            className="text-xs font-semibold px-2 py-0.5 rounded border"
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
                      <h2 className="text-base font-bold mt-1.5">{olt.name}</h2>
                      <p className="text-xs font-mono-telemetry" style={{ color: 'var(--text-secondary)' }}>
                        Host: {olt.host} | Mode: {olt.syncMode}
                      </p>
                    </div>

                    <div className="text-right font-mono-telemetry">
                      <div className="text-lg font-bold">{olt.onuCount.toLocaleString('id-ID')}</div>
                      <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                        ONU
                      </div>
                    </div>
                  </div>

                  <div
                    className="grid grid-cols-4 gap-2 rounded border p-2.5 text-center text-xs"
                    style={{
                      backgroundColor: 'var(--bg-page)',
                      borderColor: 'var(--border-subtle)'
                    }}
                  >
                    <div>
                      <span className="block" style={{ color: 'var(--text-secondary)' }}>
                        Online
                      </span>
                      <span className="font-mono-telemetry font-bold">{olt.onlineCount}</span>
                    </div>
                    <div>
                      <span className="block" style={{ color: 'var(--text-secondary)' }}>
                        LOS
                      </span>
                      <span className="font-mono-telemetry font-bold">{olt.losCount}</span>
                    </div>
                    <div>
                      <span className="block" style={{ color: 'var(--text-secondary)' }}>
                        DyingGasp
                      </span>
                      <span className="font-mono-telemetry font-bold">{olt.dyingGaspCount}</span>
                    </div>
                    <div>
                      <span className="block" style={{ color: 'var(--text-secondary)' }}>
                        Offline
                      </span>
                      <span className="font-mono-telemetry font-bold">{olt.offlineCount}</span>
                    </div>
                  </div>

                  <div className="text-xs space-y-0.5" style={{ color: 'var(--text-secondary)' }}>
                    <div>
                      Kredensial: Telnet {olt.hasTelnetPassword ? 'Tersimpan' : 'Belum'} | SNMP RO{' '}
                      {olt.hasSnmpCommunity ? 'Tersimpan' : 'Belum'}
                    </div>
                    <div>
                      Sync terakhir:{' '}
                      {olt.lastSyncAt
                        ? `${new Date(olt.lastSyncAt).toLocaleString('id-ID')} (${olt.lastSyncStatus ?? '-'})`
                        : 'Belum pernah'}
                    </div>
                    {olt.lastSyncError && (
                      <div style={{ color: 'var(--badge-crit-fg)' }}>
                        Catatan: {olt.lastSyncError}
                      </div>
                    )}
                  </div>
                </div>

                <div
                  className="pt-3 border-t flex flex-wrap items-center justify-between gap-2"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleSync(olt)}
                      className="min-h-[40px] px-3 rounded text-xs font-semibold disabled:opacity-60"
                      style={{
                        backgroundColor: 'var(--accent)',
                        color: 'var(--accent-text-on)'
                      }}
                    >
                      {isBusy ? 'Proses...' : 'Sync Sekarang'}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleTest(olt)}
                      className="min-h-[40px] px-3 rounded border text-xs font-medium disabled:opacity-60"
                      style={{ borderColor: 'var(--border-strong)' }}
                    >
                      Uji Koneksi
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingOlt(olt);
                        setModalOpen(true);
                      }}
                      className="min-h-[40px] px-3 rounded border text-xs font-medium"
                      style={{ borderColor: 'var(--border-strong)' }}
                    >
                      Edit
                    </button>
                  </div>

                  {confirmDeleteId === olt.id ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDelete(olt)}
                        className="min-h-[40px] px-3 rounded text-xs font-semibold"
                        style={{
                          backgroundColor: 'var(--badge-crit-bg)',
                          color: 'var(--badge-crit-fg)',
                          borderColor: 'var(--badge-crit-border)'
                        }}
                      >
                        Konfirmasi Hapus
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[40px] px-2.5 rounded border text-xs"
                        style={{ borderColor: 'var(--border-strong)' }}
                      >
                        Batal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(olt.id)}
                      className="min-h-[40px] px-3 rounded border text-xs font-medium"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)'
                      }}
                    >
                      Hapus
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <OltFormModal
        open={modalOpen}
        editingOlt={editingOlt}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSave}
      />
    </div>
  );
}
