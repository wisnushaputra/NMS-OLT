import type { OpticalHealth } from '@nms-olt/shared';

interface OpticalMeta {
  tag: string;
  bgVar: string;
  fgVar: string;
  borderVar: string;
}

const OPTICAL_META: Record<OpticalHealth, OpticalMeta> = {
  normal: {
    tag: 'Normal',
    bgVar: 'var(--badge-online-bg)',
    fgVar: 'var(--badge-online-fg)',
    borderVar: 'var(--badge-online-border)'
  },
  warning: {
    tag: 'Lemah',
    bgVar: 'var(--badge-warn-bg)',
    fgVar: 'var(--badge-warn-fg)',
    borderVar: 'var(--badge-warn-border)'
  },
  critical: {
    tag: 'Kritis',
    bgVar: 'var(--badge-crit-bg)',
    fgVar: 'var(--badge-crit-fg)',
    borderVar: 'var(--badge-crit-border)'
  },
  unknown: {
    tag: 'N/A',
    bgVar: 'var(--badge-off-bg)',
    fgVar: 'var(--badge-off-fg)',
    borderVar: 'var(--badge-off-border)'
  }
};

export function OpticalBadge({
  rxPowerDbm,
  health
}: {
  rxPowerDbm: number | null;
  health: OpticalHealth;
}) {
  if (rxPowerDbm === null || rxPowerDbm === undefined) {
    return (
      <span
        className="font-mono-telemetry text-xs"
        style={{ color: 'var(--text-secondary)' }}
      >
        --
      </span>
    );
  }

  const meta = OPTICAL_META[health];
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-medium border font-mono-telemetry"
      style={{
        backgroundColor: meta.bgVar,
        color: meta.fgVar,
        borderColor: meta.borderVar
      }}
    >
      <span>{rxPowerDbm.toFixed(2)} dBm</span>
      <span className="font-sans font-semibold">({meta.tag})</span>
    </span>
  );
}
