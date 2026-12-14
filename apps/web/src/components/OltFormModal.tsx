import type {
  CreateOltInput,
  OltBrand,
  OltModelProfile,
  OltSummary,
  SyncMode,
  UpdateOltInput
} from '@nms-olt/shared';
import { useEffect, useState } from 'react';

interface OltFormModalProps {
  open: boolean;
  editingOlt: OltSummary | null;
  onClose: () => void;
  onSubmit: (payload: CreateOltInput | UpdateOltInput, editingId?: number) => Promise<void>;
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

export function OltFormModal({ open, editingOlt, onClose, onSubmit }: OltFormModalProps) {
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
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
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
    if (!editingOlt) {
      setSyncMode(nextBrand === 'zte' ? 'hybrid' : 'telnet_only');
    }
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

  const inputStyle = {
    backgroundColor: 'var(--bg-page)',
    color: 'var(--text-primary)',
    borderColor: 'var(--border-strong)'
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto"
      style={{ backgroundColor: 'rgba(15, 23, 42, 0.55)' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="olt-modal-title"
        className="w-full max-w-2xl rounded-lg border shadow-xl max-h-[90vh] overflow-y-auto"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-primary)'
        }}
      >
        <div
          className="px-5 py-4 border-b flex items-center justify-between"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <h2 id="olt-modal-title" className="text-lg font-bold">
            {editingOlt ? `Edit OLT: ${editingOlt.name}` : 'Tambah OLT Baru'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup form OLT"
            className="min-h-[40px] px-3 rounded border text-sm font-medium"
            style={{ borderColor: 'var(--border-strong)' }}
          >
            Batal
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4">
          {error && (
            <div
              role="alert"
              className="p-3 rounded border text-sm"
              style={{
                backgroundColor: 'var(--badge-crit-bg)',
                color: 'var(--badge-crit-fg)',
                borderColor: 'var(--badge-crit-border)'
              }}
            >
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="olt-name" className="block text-sm font-medium mb-1">
                Nama OLT
              </label>
              <input
                id="olt-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Contoh: OLT-ANTAPANI-01"
                className="w-full min-h-[42px] px-3 rounded border text-sm"
                style={inputStyle}
              />
            </div>

            <div>
              <label htmlFor="olt-host" className="block text-sm font-medium mb-1">
                IP Lokal / Hostname OLT
              </label>
              <input
                id="olt-host"
                type="text"
                required
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="Contoh: 10.10.10.1"
                className="w-full min-h-[42px] px-3 rounded border text-sm font-mono-telemetry"
                style={inputStyle}
              />
            </div>

            <div>
              <label htmlFor="olt-brand" className="block text-sm font-medium mb-1">
                Brand OLT
              </label>
              <select
                id="olt-brand"
                value={brand}
                onChange={(e) => handleBrandChange(e.target.value as OltBrand)}
                className="w-full min-h-[42px] px-3 rounded border text-sm"
                style={inputStyle}
              >
                <option value="zte">ZTE</option>
                <option value="huawei">Huawei</option>
              </select>
            </div>

            <div>
              <label htmlFor="olt-profile" className="block text-sm font-medium mb-1">
                Profil Seri / Firmware
              </label>
              <select
                id="olt-profile"
                value={modelProfile}
                onChange={(e) => setModelProfile(e.target.value as OltModelProfile)}
                className="w-full min-h-[42px] px-3 rounded border text-sm"
                style={inputStyle}
              >
                {PROFILE_OPTIONS[brand].map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="olt-sync-mode" className="block text-sm font-medium mb-1">
                Mode Sinkronisasi
              </label>
              <select
                id="olt-sync-mode"
                value={syncMode}
                onChange={(e) => setSyncMode(e.target.value as SyncMode)}
                className="w-full min-h-[42px] px-3 rounded border text-sm"
                style={inputStyle}
              >
                <option value="hybrid">Hybrid (SNMP RO + Telnet WAN IP)</option>
                <option value="telnet_only">Telnet Only</option>
                <option value="snmp_only">SNMP Only (RO)</option>
                <option value="mock">Simulator (Mock Data Lokal)</option>
              </select>
            </div>

            <div>
              <label htmlFor="olt-interval" className="block text-sm font-medium mb-1">
                Interval Sync (detik)
              </label>
              <input
                id="olt-interval"
                type="number"
                min={30}
                max={86400}
                value={pollIntervalSec}
                onChange={(e) => setPollIntervalSec(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded border text-sm font-mono-telemetry"
                style={inputStyle}
              />
            </div>
          </div>

          <fieldset
            className="rounded border p-3.5 space-y-3"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <legend className="text-xs font-semibold px-1" style={{ color: 'var(--text-secondary)' }}>
              Akses Telnet Pribadi (Dienkripsi AES-256-GCM)
            </legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="telnet-user" className="block text-xs font-medium mb-1">
                  Username Telnet {editingOlt?.hasTelnetUsername ? '(kosongkan jika tetap)' : ''}
                </label>
                <input
                  id="telnet-user"
                  type="text"
                  value={telnetUsername}
                  onChange={(e) => setTelnetUsername(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded border text-sm"
                  style={inputStyle}
                />
              </div>

              <div>
                <label htmlFor="telnet-pass" className="block text-xs font-medium mb-1">
                  Password Telnet {editingOlt?.hasTelnetPassword ? '(kosongkan jika tetap)' : ''}
                </label>
                <input
                  id="telnet-pass"
                  type="password"
                  value={telnetPassword}
                  onChange={(e) => setTelnetPassword(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded border text-sm"
                  style={inputStyle}
                />
              </div>

              <div>
                <label htmlFor="telnet-port" className="block text-xs font-medium mb-1">
                  Port Telnet
                </label>
                <input
                  id="telnet-port"
                  type="number"
                  value={telnetPort}
                  onChange={(e) => setTelnetPort(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded border text-sm font-mono-telemetry"
                  style={inputStyle}
                />
              </div>

              <div>
                <label htmlFor="telnet-enable" className="block text-xs font-medium mb-1">
                  Enable Password (Opsional)
                </label>
                <input
                  id="telnet-enable"
                  type="password"
                  value={telnetEnablePassword}
                  onChange={(e) => setTelnetEnablePassword(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded border text-sm"
                  style={inputStyle}
                />
              </div>
            </div>
          </fieldset>

          <fieldset
            className="rounded border p-3.5 space-y-3"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <legend className="text-xs font-semibold px-1" style={{ color: 'var(--text-secondary)' }}>
              SNMPv2c Read-Only & Template Command IP Remote
            </legend>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label htmlFor="snmp-comm" className="block text-xs font-medium mb-1">
                  SNMP Community RO {editingOlt?.hasSnmpCommunity ? '(kosongkan jika tetap)' : ''}
                </label>
                <input
                  id="snmp-comm"
                  type="password"
                  value={snmpCommunity}
                  onChange={(e) => setSnmpCommunity(e.target.value)}
                  placeholder="Contoh: passnetro"
                  className="w-full min-h-[40px] px-3 rounded border text-sm"
                  style={inputStyle}
                />
              </div>
              <div>
                <label htmlFor="snmp-port" className="block text-xs font-medium mb-1">
                  Port SNMP
                </label>
                <input
                  id="snmp-port"
                  type="number"
                  value={snmpPort}
                  onChange={(e) => setSnmpPort(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded border text-sm font-mono-telemetry"
                  style={inputStyle}
                />
              </div>
              <div className="sm:col-span-3">
                <label htmlFor="wan-template" className="block text-xs font-medium mb-1">
                  Template Command Cek IP Remote ONU
                </label>
                <input
                  id="wan-template"
                  type="text"
                  value={wanIpCommandTemplate}
                  onChange={(e) => setWanIpCommandTemplate(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded border text-xs font-mono-telemetry"
                  style={inputStyle}
                />
              </div>
            </div>
          </fieldset>

          <div className="flex flex-wrap gap-6 pt-1">
            <label htmlFor="olt-bg-wan" className="inline-flex items-center gap-2 text-sm">
              <input
                id="olt-bg-wan"
                type="checkbox"
                checked={enableBgWanIp}
                onChange={(e) => setEnableBgWanIp(e.target.checked)}
                className="w-4 h-4"
              />
              <span>Tarik IP Remote bertahap di background (ONU Online)</span>
            </label>

            <label htmlFor="olt-enabled" className="inline-flex items-center gap-2 text-sm">
              <input
                id="olt-enabled"
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="w-4 h-4"
              />
              <span>Aktifkan sync terjadwal</span>
            </label>
          </div>

          <div
            className="pt-4 border-t flex justify-end gap-3"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-md border text-sm font-medium"
              style={{ borderColor: 'var(--border-strong)' }}
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] px-5 rounded-md text-sm font-semibold disabled:opacity-60"
              style={{
                backgroundColor: 'var(--accent)',
                color: 'var(--accent-text-on)'
              }}
            >
              {submitting ? 'Menyimpan...' : editingOlt ? 'Simpan Perubahan' : 'Simpan OLT'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
