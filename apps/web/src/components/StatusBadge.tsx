import type { OnuStatus } from '@nms-olt/shared';
import { STATUS_HINT } from './ui';

interface StatusMeta {
  label: string;
  bgVar: string;
  fgVar: string;
  borderVar: string;
  shape: 'circle' | 'cross' | 'triangle' | 'square';
}

const STATUS_META: Record<OnuStatus, StatusMeta> = {
  ONLINE: {
    label: 'Online',
    bgVar: 'var(--badge-online-bg)',
    fgVar: 'var(--badge-online-fg)',
    borderVar: 'var(--badge-online-border)',
    shape: 'circle'
  },
  LOS: {
    label: 'LOS',
    bgVar: 'var(--badge-crit-bg)',
    fgVar: 'var(--badge-crit-fg)',
    borderVar: 'var(--badge-crit-border)',
    shape: 'cross'
  },
  DYING_GASP: {
    label: 'DyingGasp',
    bgVar: 'var(--badge-warn-bg)',
    fgVar: 'var(--badge-warn-fg)',
    borderVar: 'var(--badge-warn-border)',
    shape: 'triangle'
  },
  OFFLINE: {
    label: 'Offline',
    bgVar: 'var(--badge-off-bg)',
    fgVar: 'var(--badge-off-fg)',
    borderVar: 'var(--badge-off-border)',
    shape: 'square'
  }
};

function StatusGlyph({ shape }: { shape: StatusMeta['shape'] }) {
  if (shape === 'circle') {
    return (
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
        <circle cx="5" cy="5" r="4" fill="currentColor" />
      </svg>
    );
  }
  if (shape === 'cross') {
    return (
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
        <path d="M2 2L8 8M8 2L2 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }
  if (shape === 'triangle') {
    return (
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
        <polygon points="5,1 9.5,9 0.5,9" fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <rect x="1.5" y="1.5" width="7" height="7" fill="currentColor" />
    </svg>
  );
}

export function StatusBadge({ status }: { status: OnuStatus }) {
  const meta = STATUS_META[status];
  return (
    <span
      className="inline-flex items-center gap-1.5 text-[13px] font-medium whitespace-nowrap"
      title={STATUS_HINT[status]}
      style={{ color: meta.fgVar }}
    >
      <StatusGlyph shape={meta.shape} />
      <span>{meta.label}</span>
    </span>
  );
}
