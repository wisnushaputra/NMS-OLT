import type {
  CreateOltInput,
  OltBrand,
  OltModelProfile,
  OltSummary,
  SyncMode,
  UpdateOltInput
} from '@nms-olt/shared';
import { useEffect, useState, type ReactNode } from 'react';

interface OltFormModalProps {
  open: boolean;
  editingOlt: OltSummary | null;
  onClose: () => void;
  onSubmit: (payload: CreateOltInput | UpdateOltInput, editingId?: number) => Promise<void>;
  onDelete: (olt: OltSummary) => Promise<void>;
}

const DEFAULT_TEMPLATE: Record<OltBrand, string> = {
  zte: 'show gpon remote-onu wan-ip gpon-onu_{pon}:{onu}',
  huawei: 'display ont info {f} {s} {p} {onu}'
};

const PROFILE_OPTIONS: Record<OltBrand, Array<{ value: OltModelProfile; label: string }>> = {
  zte: [
    { value: 'zte_c6xx', label: 'ZTE C6xx Titan (C600/C620/C650)' },
    { value: 'zte_c3xx', label: 'ZTE C3xx (C300/C320)' }
  ],
  huawei: [
    { value: 'huawei_ma5800', label: 'Huawei MA5801 / MA5800' },
    { value: 'huawei_ma5600', label: 'Huawei MA5608T / MA5600T' }
  ]
};

function Field({
  id,
  label,
  hint,
  children
}: {
  id: string;
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium mb-1">
        {label}
      </label>
      {children}
      {hint && <p className="mt-1 text-xs muted">{hint}</p>}
    </div>
  );
}

const KEEP = 'Kosongkan jika tidak berubah';

export function OltFormModal({ open, editingOlt, onClose, onSubmit, onDelete }: OltFormModalProps) {
  const [name, setName] = useState('');
  const [brand, setBrand] = useState<OltBrand>('zte');
  const [modelProfile, setModelProfile] = useState<OltModelProfile>('zte_c6xx');
  const [host, setHost] = useState('');
  const [syncMode, setSyncMode] = useState<SyncMode>('hybrid');
  const [snmpPort, setSnmpPort] = useState('161');
  const [snmpCommunity, setSnmpCommunity] = useState('');
  const [telnetPort, setTelnetPort] = useState('23');
  const [telnetUsername, setTelnetUsername] = useState('');
  const [telnetPassword, setTelnetPassword] = useState('');
  const [telnetEnablePassword, setTelnetEnablePassword] = useState('');
  const [wanIpCommandTemplate, setWanIpCommandTemplate] = useState(DEFAULT_TEMPLATE.zte);
  const [pollIntervalSec, setPollIntervalSec] = useState('300');
  const [enableBgWanIp, setEnableBgWanIp] = useState(true);
  const [enabled, setEnabled] = useState(true);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setShowAdvanced(false);
    setConfirmDelete(false);
    if (editingOlt) {
      setName(editingOlt.name);
      setBrand(editingOlt.brand);
      setModelProfile(editingOlt.modelProfile);
      setHost(editingOlt.host);
      setSyncMode(editingOlt.syncMode);
      setSnmpPort(String(editingOlt.snmpPort));
      setSnmpCommunity('');
      setTelnetPort(String(editingOlt.telnetPort));
      setTelnetUsername('');
      setTelnetPassword('');
      setTelnetEnablePassword('');
      setWanIpCommandTemplate(
        editingOlt.wanIpCommandTemplate || DEFAULT_TEMPLATE[editingOlt.brand]
      );
      setPollIntervalSec(String(editingOlt.pollIntervalSec));
      setEnableBgWanIp(editingOlt.enableBgWanIp);
      setEnabled(editingOlt.enabled);
    } else {
      setName('');
      setBrand('zte');
      setModelProfile('zte_c6xx');
      setHost('');
      setSyncMode('hybrid');
      setSnmpPort('161');
      setSnmpCommunity('');
      setTelnetPort('23');
      setTelnetUsername('');
      setTelnetPassword('');
      setTelnetEnablePassword('');
      setWanIpCommandTemplate(DEFAULT_TEMPLATE.zte);
      setPollIntervalSec('300');
      setEnableBgWanIp(true);
      setEnabled(true);
    }
    setError(null);
  }, [open, editingOlt]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleBrandChange = (nextBrand: OltBrand) => {
    setBrand(nextBrand);
    setModelProfile(PROFILE_OPTIONS[nextBrand][0]!.value);
    setWanIpCommandTemplate(DEFAULT_TEMPLATE[nextBrand]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const payload: CreateOltInput = {
        name: name.trim(),
        brand,
        modelProfile,
        host: host.trim(),
        syncMode,
        snmpPort: Number(snmpPort) || 161,
        snmpVersion: '2c',
        snmpCommunity: snmpCommunity.trim() || undefined,
        telnetPort: Number(telnetPort) || 23,
        telnetUsername: telnetUsername.trim() || undefined,
        telnetPassword: telnetPassword || undefined,
        telnetEnablePassword: telnetEnablePassword || undefined,
        wanIpCommandTemplate: wanIpCommandTemplate.trim() || undefined,
        pollIntervalSec: Number(pollIntervalSec) || 300,
        enableBgWanIp,
        enabled
      };
      await onSubmit(payload, editingOlt?.id);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  // New OLTs need the credentials their mode uses; for existing ones, blank keeps the saved value.
  const needsTelnet = !editingOlt && (syncMode === 'hybrid' || syncMode === 'telnet_only');
  const needsSnmp = !editingOlt && (syncMode === 'hybrid' || syncMode === 'snmp_only');

  const text = (
    id: string,
    value: string,
    onChange: (v: string) => void,
    props: React.InputHTMLAttributes<HTMLInputElement> = {}
  ) => (
    <input
      id={id}
      type="text"
      autoComplete="off"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="field"
      {...props}
    />
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(15, 23, 42, 0.55)' }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="olt-modal-title"
        className="panel w-full max-w-xl shadow-xl max-h-[92vh] flex flex-col"
      >
        <h2 id="olt-modal-title" className="px-5 pt-5 pb-3 text-lg font-semibold">
          {editingOlt ? `Edit ${editingOlt.name}` : 'Tambah OLT'}
        </h2>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          // A rejected field inside the closed section could not be focused, so open it first.
          onInvalidCapture={(e) => {
            if ((e.target as HTMLElement).closest('details')) setShowAdvanced(true);
          }}
          className="flex flex-col min-h-0"
        >
          <div className="px-5 pb-5 space-y-4 overflow-y-auto">
            {error && (
              <div role="alert" className="notice notice-crit">
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field id="olt-name" label="Nama OLT">
                {text('olt-name', name, setName, { required: true, autoFocus: true })}
              </Field>
              <Field id="olt-host" label="IP OLT">
                {text('olt-host', host, setHost, { required: true, placeholder: '10.10.10.1' })}
              </Field>
              <Field id="olt-brand" label="Merek">
                <select
                  id="olt-brand"
                  value={brand}
                  onChange={(e) => handleBrandChange(e.target.value as OltBrand)}
                  className="field"
                >
                  <option value="zte">ZTE</option>
                  <option value="huawei">Huawei</option>
                </select>
              </Field>
              <Field id="olt-profile" label="Seri">
                <select
                  id="olt-profile"
                  value={modelProfile}
                  onChange={(e) => setModelProfile(e.target.value as OltModelProfile)}
                  className="field"
                >
                  {PROFILE_OPTIONS[brand].map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field id="telnet-user" label="Username Telnet" hint={editingOlt?.hasTelnetUsername ? KEEP : undefined}>
                {text('telnet-user', telnetUsername, setTelnetUsername, { required: needsTelnet })}
              </Field>
              <Field id="telnet-pass" label="Password Telnet" hint={editingOlt?.hasTelnetPassword ? KEEP : undefined}>
                {text('telnet-pass', telnetPassword, setTelnetPassword, {
                  type: 'password',
                  autoComplete: 'new-password',
                  required: needsTelnet
                })}
              </Field>
              <Field
                id="snmp-comm"
                label="SNMP community (read-only)"
                hint={editingOlt?.hasSnmpCommunity ? KEEP : undefined}
              >
                {text('snmp-comm', snmpCommunity, setSnmpCommunity, {
                  type: 'password',
                  autoComplete: 'new-password',
                  required: needsSnmp
                })}
              </Field>
            </div>

            <label className="flex items-center gap-2 text-sm min-h-[36px]">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="w-4 h-4"
              />
              Sync otomatis
            </label>

            <details
              open={showAdvanced}
              onToggle={(e) => setShowAdvanced(e.currentTarget.open)}
              className="border-t pt-3"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <summary className="text-sm font-medium min-h-[32px]">Pengaturan lanjutan</summary>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3">
                <Field
                  id="olt-sync-mode"
                  label="Cara mengambil data"
                  hint={
                    syncMode === 'telnet_only'
                      ? 'Tanpa sync otomatis. Data hanya diperbarui saat Anda menekan Sync atau Cek Live.'
                      : undefined
                  }
                >
                  <select
                    id="olt-sync-mode"
                    value={syncMode}
                    onChange={(e) => setSyncMode(e.target.value as SyncMode)}
                    className="field"
                  >
                    <option value="hybrid">SNMP dan Telnet (disarankan)</option>
                    <option value="snmp_only">SNMP saja</option>
                    <option value="telnet_only">Telnet saja</option>
                    <option value="mock">Simulator</option>
                  </select>
                </Field>
                <Field
                  id="olt-interval"
                  label="Jeda cek status (detik)"
                  hint="Saran 180. Nama, SN, dan redaman dibaca terpisah, bawaan tiap 15 menit."
                >
                  {text('olt-interval', pollIntervalSec, setPollIntervalSec, { type: 'number', min: 30, max: 86400 })}
                </Field>
                <Field id="telnet-port" label="Port Telnet">
                  {text('telnet-port', telnetPort, setTelnetPort, { type: 'number' })}
                </Field>
                <Field id="snmp-port" label="Port SNMP">
                  {text('snmp-port', snmpPort, setSnmpPort, { type: 'number' })}
                </Field>
                <Field id="telnet-enable" label="Password enable (opsional)">
                  {text('telnet-enable', telnetEnablePassword, setTelnetEnablePassword, {
                    type: 'password',
                    autoComplete: 'new-password'
                  })}
                </Field>
                <div className="sm:col-span-2">
                  <Field id="wan-template" label="Perintah untuk membaca IP remote">
                    {text('wan-template', wanIpCommandTemplate, setWanIpCommandTemplate)}
                  </Field>
                </div>
                <label className="sm:col-span-2 flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={enableBgWanIp}
                    onChange={(e) => setEnableBgWanIp(e.target.checked)}
                    className="w-4 h-4"
                  />
                  Baca IP remote saat menekan Sync (10 ONU per klik)
                </label>
              </div>
            </details>
          </div>

          <div
            className="px-5 py-4 border-t flex flex-wrap items-center gap-2.5"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            {editingOlt && !confirmDelete && (
              <button type="button" className="btn btn-danger" onClick={() => setConfirmDelete(true)}>
                Hapus OLT
              </button>
            )}
            {editingOlt && confirmDelete ? (
              <>
                <p className="text-sm flex-1 min-w-[200px]">
                  Hapus {editingOlt.name} beserta data {editingOlt.onuCount.toLocaleString('id-ID')} ONU-nya?
                </p>
                <button type="button" className="btn" onClick={() => setConfirmDelete(false)}>
                  Jangan hapus
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={submitting}
                  onClick={async () => {
                    setSubmitting(true);
                    await onDelete(editingOlt);
                    setSubmitting(false);
                  }}
                >
                  {submitting ? 'Menghapus...' : 'Ya, hapus'}
                </button>
              </>
            ) : (
              <>
                <button type="button" className="btn ml-auto" onClick={onClose}>
                  Batal
                </button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  {submitting ? 'Menyimpan...' : 'Simpan'}
                </button>
              </>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
