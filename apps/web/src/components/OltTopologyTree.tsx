import type {
  OltHealthStatus,
  OltPonHealthRecord,
  PonPortHealth,
  PonPortStatusRecord
} from '@nms-olt/shared';

interface OltTopologyTreeProps {
  olt: OltPonHealthRecord;
  selectedPonKey: string | null;
  onSelectPon: (oltId: number, pon: PonPortStatusRecord) => void;
}

const PON_STYLE: Record<
  PonPortHealth,
  { bg: string; fg: string; border: string; stroke: string; statusText: string }
> = {
  HEALTHY: {
    bg: 'var(--badge-online-bg)',
    fg: 'var(--badge-online-fg)',
    border: 'var(--badge-online-border)',
    stroke: 'var(--badge-online-fg)',
    statusText: 'Normal'
  },
  DEGRADED: {
    bg: 'var(--badge-warn-bg)',
    fg: 'var(--badge-warn-fg)',
    border: 'var(--badge-warn-border)',
    stroke: 'var(--badge-warn-fg)',
    statusText: 'Gangguan'
  },
  PON_DOWN: {
    bg: 'var(--badge-crit-bg)',
    fg: 'var(--badge-crit-fg)',
    border: 'var(--badge-crit-border)',
    stroke: 'var(--badge-crit-fg)',
    statusText: 'PON MATI'
  }
};

const OLT_STYLE: Record<OltHealthStatus, { bg: string; fg: string; border: string; label: string }> = {
  HEALTHY: {
    bg: 'var(--accent-soft-bg)',
    fg: 'var(--badge-online-fg)',
    border: 'var(--accent-soft-border)',
    label: 'Normal'
  },
  DEGRADED: {
    bg: 'var(--badge-warn-bg)',
    fg: 'var(--badge-warn-fg)',
    border: 'var(--badge-warn-border)',
    label: 'Ada PON Bermasalah'
  },
  DOWN: {
    bg: 'var(--badge-crit-bg)',
    fg: 'var(--badge-crit-fg)',
    border: 'var(--badge-crit-border)',
    label: 'OLT Down / Gagal Sync'
  },
  UNKNOWN: {
    bg: 'var(--badge-off-bg)',
    fg: 'var(--badge-off-fg)',
    border: 'var(--badge-off-border)',
    label: 'Belum Sync'
  }
};

interface SlotGroup {
  slotKey: string;
  frame: number;
  slot: number;
  pons: PonPortStatusRecord[];
  worstHealth: PonPortHealth;
  downCount: number;
  degradedCount: number;
}

function getWorstHealth(pons: PonPortStatusRecord[]): PonPortHealth {
  if (pons.some((p) => p.health === 'PON_DOWN')) return 'PON_DOWN';
  if (pons.some((p) => p.health === 'DEGRADED')) return 'DEGRADED';
  return 'HEALTHY';
}

function groupBySlot(pons: PonPortStatusRecord[]): SlotGroup[] {
  const map = new Map<string, SlotGroup>();
  for (const pon of pons) {
    const slotKey = `${pon.frame}/${pon.slot}`;
    const existing = map.get(slotKey);
    if (existing) {
      existing.pons.push(pon);
    } else {
      map.set(slotKey, {
        slotKey,
        frame: pon.frame,
        slot: pon.slot,
        pons: [pon],
        worstHealth: 'HEALTHY',
        downCount: 0,
        degradedCount: 0
      });
    }
  }

  const list = Array.from(map.values()).sort(
    (a, b) => a.frame - b.frame || a.slot - b.slot
  );

  for (const grp of list) {
    grp.pons.sort((a, b) => a.port - b.port);
    grp.worstHealth = getWorstHealth(grp.pons);
    grp.downCount = grp.pons.filter((p) => p.health === 'PON_DOWN').length;
    grp.degradedCount = grp.pons.filter((p) => p.health === 'DEGRADED').length;
  }

  return list;
}

export function OltTopologyTree({
  olt,
  selectedPonKey,
  onSelectPon
}: OltTopologyTreeProps) {
  const slots = groupBySlot(olt.pons);

  const padX = 24;
  const padY = 20;
  const oltW = 310;
  const oltH = 68;
  const slotGapX = 36;
  const ponW = 132;
  const ponH = 68;
  const ponGapX = 14;
  const ponGapY = 26;
  const slotH = 48;
  const slotY = padY + oltH + 44;
  const ponStartY = slotY + slotH + 34;

  const slotLayouts = slots.map((slot) => {
    const cols =
      slots.length === 1
        ? Math.min(8, Math.max(1, slot.pons.length))
        : Math.min(4, Math.max(1, slot.pons.length));
    const rows = Math.max(1, Math.ceil(slot.pons.length / cols));
    const hasMultiRows = rows > 1;
    const trunkPad = hasMultiRows ? 20 : 0;
    const gridW = cols * ponW + Math.max(0, cols - 1) * ponGapX;
    const blockW = trunkPad + gridW;
    const slotBoxW = Math.min(200, Math.max(156, gridW));
    const gridH = rows * ponH + Math.max(0, rows - 1) * ponGapY;

    return {
      slot,
      cols,
      rows,
      hasMultiRows,
      trunkPad,
      gridW,
      blockW,
      slotBoxW,
      gridH,
      blockX: 0
    };
  });

  const totalBlocksW =
    slotLayouts.reduce((sum, s) => sum + s.blockW, 0) +
    Math.max(0, slotLayouts.length - 1) * slotGapX;
  const contentW = Math.max(oltW + padX * 2, totalBlocksW + padX * 2);

  let cursorX = (contentW - totalBlocksW) / 2;
  for (const layout of slotLayouts) {
    layout.blockX = cursorX;
    cursorX += layout.blockW + slotGapX;
  }

  const maxGridH =
    slotLayouts.length > 0 ? Math.max(...slotLayouts.map((s) => s.gridH)) : 0;
  const svgW = Math.ceil(contentW);
  const svgH = slots.length === 0 ? padY * 2 + oltH : Math.ceil(ponStartY + maxGridH + padY);

  const oltX = (svgW - oltW) / 2;
  const oltCenterX = oltX + oltW / 2;
  const oltBottomY = padY + oltH;
  const oltBusY = padY + oltH + 22;
  const oltTone = OLT_STYLE[olt.oltHealth];

  return (
    <div
      className="w-full max-w-full overflow-x-auto rounded-md border p-3"
      style={{
        backgroundColor: 'var(--bg-page)',
        borderColor: 'var(--border-subtle)'
      }}
    >
      <svg
        viewBox={`0 0 ${svgW} ${svgH}`}
        className="mx-auto block select-none"
        // Shrinks to fit the page, but never below a readable size; then it scrolls.
        style={{ width: `clamp(${Math.round(svgW * 0.75)}px, 100%, ${svgW}px)`, height: 'auto' }}
        role="group"
        aria-label={`Pohon topologi ${olt.oltName} dengan ${olt.pons.length} port PON`}
      >
        {/* Root OLT -> Slot Bus Connectors */}
        {slotLayouts.length > 0 && (
          <g fill="none">
            <line
              x1={oltCenterX}
              y1={oltBottomY}
              x2={oltCenterX}
              y2={oltBusY}
              stroke={oltTone.border}
              strokeWidth="2.2"
            />
            {slotLayouts.length > 1 && (
              <line
                x1={
                  slotLayouts[0].blockX +
                  slotLayouts[0].trunkPad +
                  slotLayouts[0].gridW / 2
                }
                y1={oltBusY}
                x2={
                  slotLayouts[slotLayouts.length - 1].blockX +
                  slotLayouts[slotLayouts.length - 1].trunkPad +
                  slotLayouts[slotLayouts.length - 1].gridW / 2
                }
                y2={oltBusY}
                stroke="var(--border-strong)"
                strokeWidth="2"
              />
            )}
            {slotLayouts.map((layout) => {
              const slotCenterX = layout.blockX + layout.trunkPad + layout.gridW / 2;
              const slotTone = PON_STYLE[layout.slot.worstHealth];
              return (
                <line
                  key={`bus-${layout.slot.slotKey}`}
                  x1={slotCenterX}
                  y1={oltBusY}
                  x2={slotCenterX}
                  y2={slotY}
                  stroke={slotTone.stroke}
                  strokeWidth={layout.slot.worstHealth === 'PON_DOWN' ? 2.4 : 2}
                  strokeOpacity={layout.slot.worstHealth === 'HEALTHY' ? 0.75 : 0.95}
                />
              );
            })}
          </g>
        )}

        {/* Level 1: Root OLT Node */}
        <g transform={`translate(${oltX}, ${padY})`}>
          <rect
            x="0"
            y="0"
            width={oltW}
            height={oltH}
            rx="10"
            fill="var(--bg-surface)"
            stroke={oltTone.border}
            strokeWidth="2"
          />
          <rect
            x="10"
            y="14"
            width="40"
            height="40"
            rx="8"
            fill={oltTone.bg}
            stroke={oltTone.border}
            strokeWidth="1.2"
          />
          {/* OLT Chassis Glyph */}
          <rect
            x="18"
            y="24"
            width="24"
            height="9"
            rx="1.5"
            fill="none"
            stroke={oltTone.fg}
            strokeWidth="1.5"
          />
          <rect
            x="18"
            y="36"
            width="24"
            height="9"
            rx="1.5"
            fill="none"
            stroke={oltTone.fg}
            strokeWidth="1.5"
          />
          <circle cx="22" cy="28.5" r="1.4" fill={oltTone.fg} />
          <circle cx="22" cy="40.5" r="1.4" fill={oltTone.fg} />

          <text
            x="62"
            y="25"
            fontSize="13"
            fontWeight="700"
            fill="var(--text-primary)"
          >
            {olt.oltName.length > 26 ? `${olt.oltName.slice(0, 24)}..` : olt.oltName}
          </text>
          <text
            x="62"
            y="41"
            fontSize="10.5"
            fill="var(--text-secondary)"
            fontFamily="IBM Plex Mono, ui-monospace, monospace"
          >
            {olt.brand.toUpperCase()} | {olt.host}
          </text>
          <text
            x="62"
            y="56"
            fontSize="10.5"
            fontWeight="600"
            fill={oltTone.fg}
          >
            {olt.onlineCount}/{olt.totalOnus} online, {olt.pons.length} PON
          </text>
        </g>

        {/* Level 2 & Level 3: Slot Hubs and PON Nodes */}
        {slotLayouts.map((layout) => {
          const { slot, cols, rows, hasMultiRows, trunkPad, gridW, blockX, slotBoxW } = layout;
          const slotCenterX = blockX + trunkPad + gridW / 2;
          const slotBoxX = slotCenterX - slotBoxW / 2;
          const slotTone = PON_STYLE[slot.worstHealth];
          const trunkX = blockX + 6;
          const trunkJoinY = slotY + slotH + 14;
          const lastRowFeederY = ponStartY + (rows - 1) * (ponH + ponGapY) - 13;

          return (
            <g key={`slot-${slot.slotKey}`}>
              {/* Slot Hub Node */}
              <g transform={`translate(${slotBoxX}, ${slotY})`}>
                <rect
                  x="0"
                  y="0"
                  width={slotBoxW}
                  height={slotH}
                  rx="8"
                  fill="var(--bg-surface)"
                  stroke={slotTone.border}
                  strokeWidth="1.6"
                />
                <circle cx="16" cy="24" r="4.5" fill={slotTone.fg} />
                <text
                  x="28"
                  y="21"
                  fontSize="12"
                  fontWeight="700"
                  fill="var(--text-primary)"
                  fontFamily="IBM Plex Mono, ui-monospace, monospace"
                >
                  Slot {slot.slotKey}
                </text>
                <text x="28" y="36" fontSize="10.5" fill="var(--text-secondary)">
                  {slot.pons.length} PON
                  {slot.downCount > 0 ? ` (${slot.downCount} Mati)` : ''}
                  {slot.downCount === 0 && slot.degradedCount > 0
                    ? ` (${slot.degradedCount} Gangguan)`
                    : ''}
                </text>
              </g>

              {/* Fiber Trunk / Branches to PON Nodes */}
              {hasMultiRows ? (
                <g fill="none">
                  <path
                    d={`M ${slotCenterX} ${slotY + slotH} V ${trunkJoinY} H ${trunkX} V ${lastRowFeederY}`}
                    stroke={slotTone.stroke}
                    strokeWidth="2"
                    strokeOpacity="0.85"
                  />
                  {Array.from({ length: rows }, (_, rowIdx) => {
                    const rowPons = slot.pons.slice(rowIdx * cols, (rowIdx + 1) * cols);
                    const rowTop = ponStartY + rowIdx * (ponH + ponGapY);
                    const feederY = rowTop - 13;
                    const rowWorst = getWorstHealth(rowPons);
                    const rowStroke = PON_STYLE[rowWorst].stroke;
                    const lastColCenterX =
                      blockX + trunkPad + (rowPons.length - 1) * (ponW + ponGapX) + ponW / 2;

                    return (
                      <g key={`row-branch-${slot.slotKey}-${rowIdx}`}>
                        <line
                          x1={trunkX}
                          y1={feederY}
                          x2={lastColCenterX}
                          y2={feederY}
                          stroke={rowStroke}
                          strokeWidth="1.8"
                          strokeOpacity={rowWorst === 'HEALTHY' ? 0.65 : 0.9}
                        />
                        {rowPons.map((pon, colIdx) => {
                          const nodeCenterX = blockX + trunkPad + colIdx * (ponW + ponGapX) + ponW / 2;
                          const pStyle = PON_STYLE[pon.health];
                          return (
                            <line
                              key={`drop-${pon.ponKey}`}
                              x1={nodeCenterX}
                              y1={feederY}
                              x2={nodeCenterX}
                              y2={rowTop}
                              stroke={pStyle.stroke}
                              strokeWidth={pon.health === 'PON_DOWN' ? 2.4 : 1.8}
                            />
                          );
                        })}
                      </g>
                    );
                  })}
                </g>
              ) : (
                <g fill="none">
                  <line
                    x1={slotCenterX}
                    y1={slotY + slotH}
                    x2={slotCenterX}
                    y2={ponStartY - 17}
                    stroke={slotTone.stroke}
                    strokeWidth="2"
                  />
                  {slot.pons.length > 1 && (
                    <line
                      x1={blockX + ponW / 2}
                      y1={ponStartY - 17}
                      x2={blockX + (slot.pons.length - 1) * (ponW + ponGapX) + ponW / 2}
                      y2={ponStartY - 17}
                      stroke={slotTone.stroke}
                      strokeWidth="1.8"
                      strokeOpacity="0.8"
                    />
                  )}
                  {slot.pons.map((pon, colIdx) => {
                    const nodeCenterX = blockX + colIdx * (ponW + ponGapX) + ponW / 2;
                    const pStyle = PON_STYLE[pon.health];
                    return (
                      <line
                        key={`drop-single-${pon.ponKey}`}
                        x1={nodeCenterX}
                        y1={ponStartY - 17}
                        x2={nodeCenterX}
                        y2={ponStartY}
                        stroke={pStyle.stroke}
                        strokeWidth={pon.health === 'PON_DOWN' ? 2.4 : 1.8}
                      />
                    );
                  })}
                </g>
              )}

              {/* PON Leaf Nodes */}
              {slot.pons.map((pon, idx) => {
                const rowIdx = Math.floor(idx / cols);
                const colIdx = idx % cols;
                const nodeX = blockX + trunkPad + colIdx * (ponW + ponGapX);
                const nodeY = ponStartY + rowIdx * (ponH + ponGapY);
                const pStyle = PON_STYLE[pon.health];
                const isSelected = selectedPonKey === pon.ponKey;

                return (
                  <g
                    key={pon.ponKey}
                    transform={`translate(${nodeX}, ${nodeY})`}
                    role="button"
                    tabIndex={0}
                    aria-pressed={isSelected}
                    aria-label={`PON ${pon.ponKey}, ${pStyle.statusText}, ${pon.onlineCount} dari ${pon.totalOnus} ONU online`}
                    onClick={() => onSelectPon(olt.oltId, pon)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectPon(olt.oltId, pon);
                      }
                    }}
                    style={{ cursor: 'pointer' }}
                  >
                    {isSelected && (
                      <rect
                        x="-3"
                        y="-3"
                        width={ponW + 6}
                        height={ponH + 6}
                        rx="10"
                        fill="none"
                        stroke="var(--accent-link)"
                        strokeWidth="2"
                      />
                    )}
                    <rect
                      x="0"
                      y="0"
                      width={ponW}
                      height={ponH}
                      rx="8"
                      fill={pStyle.bg}
                      stroke={isSelected ? 'var(--accent-link)' : pStyle.border}
                      strokeWidth={pon.health === 'PON_DOWN' || isSelected ? 2 : 1.4}
                    />
                    <circle cx="14" cy="18" r="4" fill={pStyle.fg} />
                    <text
                      x="24"
                      y="22"
                      fontSize="12"
                      fontWeight="700"
                      fill="var(--text-primary)"
                      fontFamily="IBM Plex Mono, ui-monospace, monospace"
                    >
                      PON {pon.ponKey}
                    </text>
                    <text
                      x="11"
                      y="40"
                      fontSize="11"
                      fontWeight="600"
                      fill="var(--text-primary)"
                      fontFamily="IBM Plex Mono, ui-monospace, monospace"
                    >
                      {pon.onlineCount}/{pon.totalOnus} online
                    </text>
                    <text
                      x="11"
                      y="56"
                      fontSize="10.5"
                      fontWeight="600"
                      fill={pStyle.fg}
                    >
                      {pon.health === 'PON_DOWN'
                        ? 'Mati'
                        : pon.losCount + pon.dyingGaspCount > 0
                          ? `${pon.losCount + pon.dyingGaspCount} LOS/DyingGasp`
                          : pon.criticalOpticalCount > 0
                            ? `${pon.criticalOpticalCount} redaman kritis`
                            : pon.health === 'DEGRADED'
                              ? 'Gangguan'
                              : 'Normal'}
                    </text>
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
