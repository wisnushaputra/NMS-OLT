import type { OltSummary, OnuStatus } from '@nms-olt/shared';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { copyTextToClipboard } from '../utils/clipboard';

export function PageHeader({ title, note, children }: { title: string; note?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {note && <p className="text-sm mt-0.5 muted">{note}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2.5">{children}</div>}
    </div>
  );
}

export interface TabItem<T extends string> {
  id: T;
  label: string;
  count?: number;
  /** Colours the count so problems stand out; only applied when it is above zero. */
  tone?: 'crit' | 'warn';
  title?: string;
}

/** One row of mutually exclusive filters, each showing how much it contains. */
export function FilterTabs<T extends string>({
  label,
  items,
  value,
  onChange
}: {
  label: string;
  items: TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="tabs">
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          className="tab"
          aria-pressed={item.id === value}
          title={item.title}
          onClick={() => onChange(item.id)}
        >
          {item.label}
          {item.count !== undefined && (
            <span
              className="text-xs tabular-nums"
              style={item.tone && item.count > 0 ? { color: `var(--badge-${item.tone}-fg)` } : undefined}
            >
              {item.count.toLocaleString('id-ID')}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

export function ViewSwitch<T extends string>({
  label,
  items,
  value,
  onChange
}: {
  label: string;
  items: { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="view-switch">
      {items.map((item) => (
        <button key={item.id} type="button" aria-pressed={item.id === value} onClick={() => onChange(item.id)}>
          {item.label}
        </button>
      ))}
    </div>
  );
}

export function OltSelect({
  olts,
  value,
  onChange,
  allLabel = 'Semua OLT'
}: {
  olts: Pick<OltSummary, 'id' | 'name'>[];
  value: string;
  onChange: (id: string) => void;
  /** Pass null when one OLT must always be selected. */
  allLabel?: string | null;
}) {
  return (
    <select
      aria-label="Pilih OLT"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="field"
      style={{ width: 'auto', minWidth: 180, maxWidth: '100%' }}
    >
      {allLabel !== null && <option value="">{allLabel}</option>}
      {olts.map((o) => (
        <option key={o.id} value={String(o.id)}>
          {o.name}
        </option>
      ))}
    </select>
  );
}

export function CopyButton({ value, label }: { value: string; label: string }) {
  const [state, setState] = useState<'idle' | 'ok' | 'fail'>('idle');
  const hint = state === 'ok' ? 'Tersalin' : state === 'fail' ? 'Gagal menyalin' : `Salin ${label}`;
  return (
    <button
      type="button"
      className="copy-btn"
      aria-label={state === 'idle' ? `Salin ${label} ${value}` : hint}
      title={hint}
      style={
        state === 'idle' ? undefined : { color: `var(--badge-${state === 'ok' ? 'online' : 'crit'}-fg)`, opacity: 1 }
      }
      onClick={async () => {
        setState((await copyTextToClipboard(value)) ? 'ok' : 'fail');
        window.setTimeout(() => setState('idle'), 1500);
      }}
    >
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {state === 'ok' ? (
          <path d="M3 8.5L6.5 12L13 4.5" />
        ) : state === 'fail' ? (
          <path d="M4 4L12 12M12 4L4 12" />
        ) : (
          <>
            <rect x="5.5" y="5.5" width="8.5" height="8.5" rx="1.4" />
            <path d="M10.5 3V2.5a1 1 0 0 0-1-1h-7a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1H3" />
          </>
        )}
      </svg>
    </button>
  );
}

const BAR_SEGMENTS: { key: 'online' | 'dyingGasp' | 'los' | 'offline'; color: string }[] = [
  { key: 'online', color: 'var(--badge-online-fg)' },
  { key: 'los', color: 'var(--badge-crit-fg)' },
  { key: 'dyingGasp', color: 'var(--badge-warn-fg)' },
  { key: 'offline', color: 'var(--badge-off-border)' }
];

/** "67 / 96" with a bar showing how the rest splits over LOS, DyingGasp and offline. */
export function OnlineBar(props: { online: number; los: number; dyingGasp: number; offline: number; total: number }) {
  const { online, total } = props;
  return (
    <div
      className="flex items-center gap-3"
      title={`Online ${online}, LOS ${props.los}, DyingGasp ${props.dyingGasp}, Offline ${props.offline}`}
    >
      <span className="tabular-nums whitespace-nowrap w-[92px] shrink-0">
        <strong className="font-semibold">{online.toLocaleString('id-ID')}</strong>
        <span className="muted"> / {total.toLocaleString('id-ID')}</span>
      </span>
      <span className="hidden sm:flex flex-1 min-w-[80px] h-1.5 gap-px rounded-sm overflow-hidden" aria-hidden="true">
        {BAR_SEGMENTS.map(({ key, color }) =>
          props[key] > 0 ? <span key={key} style={{ flexGrow: props[key], backgroundColor: color }} /> : null
        )}
      </span>
    </div>
  );
}

export function Loading({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="panel p-8 text-center text-sm muted">
      {children}
    </div>
  );
}

export function LoadError({ what, error, onRetry }: { what: string; error: string; onRetry: () => void }) {
  return (
    <div role="alert" className="notice notice-crit flex flex-wrap items-center justify-between gap-3">
      <span>
        Gagal memuat {what}: {error}
      </span>
      <button type="button" className="btn btn-sm" style={{ color: 'inherit', borderColor: 'currentColor' }} onClick={onRetry}>
        Coba lagi
      </button>
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="panel px-6 py-10 text-center text-sm space-y-3">
      <p className="text-base font-semibold">{title}</p>
      {children && <div className="muted space-y-4">{children}</div>}
    </div>
  );
}

export interface NoOltActions {
  onGoToOlts: () => void;
  onSeedSimulator: () => Promise<void>;
  seedingSimulator: boolean;
}

export function NoOlts({ onGoToOlts, onSeedSimulator, seedingSimulator }: NoOltActions) {
  return (
    <Empty title="Belum ada OLT">
      <p>Tambahkan OLT ZTE atau Huawei, atau coba dulu dengan data simulator.</p>
      <div className="flex flex-wrap justify-center gap-3">
        <button type="button" className="btn btn-primary" onClick={onGoToOlts}>
          Tambah OLT
        </button>
        <button type="button" className="btn" disabled={seedingSimulator} onClick={() => void onSeedSimulator()}>
          {seedingSimulator ? 'Memuat simulator...' : 'Coba simulator'}
        </button>
      </div>
    </Empty>
  );
}

/** Side panel. Takes focus when opened and gives it back when closed. */
export function Drawer({
  title,
  onClose,
  header,
  children
}: {
  title: string;
  onClose: () => void;
  header?: ReactNode;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current();
      if (e.key !== 'Tab' || !panelRef.current) return;
      const stops = panelRef.current.querySelectorAll<HTMLElement>(
        'button:not(:disabled), a[href], summary, select, input, [tabindex="0"]'
      );
      const first = stops[0];
      const last = stops[stops.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === panelRef.current)) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = '';
      opener?.focus?.();
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      style={{ backgroundColor: 'rgba(15, 23, 42, 0.55)' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className="w-full max-w-lg h-full overflow-y-auto shadow-xl"
        style={{ backgroundColor: 'var(--bg-surface)', outline: 'none' }}
      >
        <div
          className="px-5 py-4 flex items-start justify-between gap-4 sticky top-0 z-10 border-b"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="min-w-0">
            <h2 className="text-lg font-semibold break-words">{title}</h2>
            {header}
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            Tutup
          </button>
        </div>
        <div className="p-5 space-y-6">{children}</div>
      </div>
    </div>
  );
}

export const STATUS_HINT: Record<OnuStatus, string> = {
  ONLINE: 'Modem tersambung ke OLT',
  LOS: 'Sinyal optik hilang, biasanya kabel putus atau tercabut',
  DYING_GASP: 'Modem kehilangan daya listrik',
  OFFLINE: 'Modem tidak tersambung dan penyebabnya tidak diketahui'
};

const relative = new Intl.RelativeTimeFormat('id-ID', { numeric: 'auto' });

export function timeAgo(iso: string): string {
  const seconds = Math.round((Date.parse(iso) - Date.now()) / 1000);
  if (seconds > -45) return 'baru saja';
  if (seconds > -3600) return relative.format(Math.round(seconds / 60), 'minute');
  if (seconds > -86400) return relative.format(Math.round(seconds / 3600), 'hour');
  return relative.format(Math.round(seconds / 86400), 'day');
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
}

/** Rows open on click, but not when the click was on a control or was selecting text. */
export function rowClick(open: () => void) {
  return (e: React.MouseEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest('button, a') || window.getSelection()?.toString()) return;
    open();
  };
}
