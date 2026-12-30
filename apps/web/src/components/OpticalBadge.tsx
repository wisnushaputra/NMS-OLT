import type { OpticalHealth } from '@nms-olt/shared';

/** Normal readings stay neutral so weak and critical ones stand out. */
export function OpticalBadge({
  rxPowerDbm,
  health
}: {
  rxPowerDbm: number | null;
  health: OpticalHealth;
}) {
  if (rxPowerDbm === null || rxPowerDbm === undefined) {
    return <span className="muted">-</span>;
  }
  // Too much light is also a warning, but it is the opposite of a weak signal.
  const tag =
    health === 'critical' ? 'Kritis' : health === 'warning' ? (rxPowerDbm > -8 ? 'Terlalu kuat' : 'Lemah') : null;
  const color =
    health === 'critical' ? 'var(--badge-crit-fg)' : health === 'warning' ? 'var(--badge-warn-fg)' : undefined;
  return (
    <span className="inline-flex items-baseline gap-2 whitespace-nowrap" style={{ color }}>
      <span className="font-mono-telemetry text-[13px]">{rxPowerDbm.toFixed(2)} dBm</span>
      {tag && <span className="text-xs font-semibold">{tag}</span>}
    </span>
  );
}
