import type {
  OnuHistoryDiagnosis,
  OnuHistoryResponse,
  OnuOpticalSampleRecord,
  OnuStatus
} from '@nms-olt/shared';
import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '../api/client';

interface OnuHistorySectionProps {
  onuId: number;
  refreshKey: string;
}

const DIAGNOSIS_META: Record<
  OnuHistoryDiagnosis,
  { bg: string; fg: string; border: string }
> = {
  STABLE: {
    bg: 'var(--badge-online-bg)',
    fg: 'var(--badge-online-fg)',
    border: 'var(--badge-online-border)'
  },
  DEGRADING: {
    bg: 'var(--badge-warn-bg)',
    fg: 'var(--badge-warn-fg)',
    border: 'var(--badge-warn-border)'
  },
  FLAPPING: {
    bg: 'var(--badge-crit-bg)',
    fg: 'var(--badge-crit-fg)',
    border: 'var(--badge-crit-border)'
  },
  NO_DATA: {
    bg: 'var(--badge-off-bg)',
    fg: 'var(--badge-off-fg)',
    border: 'var(--badge-off-border)'
  }
};

function formatDuration(durationSec: number | null): string | null {
  if (durationSec === null || durationSec < 0) return null;
  if (durationSec < 60) return `${durationSec} dtk`;
  const mins = Math.floor(durationSec / 60);
  if (mins < 60) return `${mins} mnt`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours < 24) {
    return remMins > 0 ? `${hours} jam ${remMins} mnt` : `${hours} jam`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days} hr ${remHours} jam` : `${days} hr`;
}

function statusShortLabel(status: OnuStatus): string {
  if (status === 'DYING_GASP') return 'DyingGasp';
  if (status === 'ONLINE') return 'Online';
  if (status === 'LOS') return 'LOS';
  return 'Offline';
}

function OpticalHistoryChart({
  samples,
  selectedIdx,
  onSelectIdx
}: {
  samples: OnuOpticalSampleRecord[];
  selectedIdx: number | null;
  onSelectIdx: (idx: number) => void;
}) {
  const width = 480;
  const height = 164;
  const padLeft = 40;
  const padRight = 14;
  const padTop = 14;
  const padBottom = 24;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const vals = samples.map((s) => s.rxPowerDbm);
  const minVal = Math.min(-29.5, ...vals);
  const maxVal = Math.max(-15.0, ...vals);
  const span = Math.max(2, maxVal - minVal);

  const toX = (idx: number): number => {
    if (samples.length <= 1) return padLeft + plotW / 2;
    return padLeft + (idx / (samples.length - 1)) * plotW;
  };

  const toY = (dbm: number): number => {
    return padTop + ((maxVal - dbm) / span) * plotH;
  };

  const pathD = samples
    .map((s, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(s.rxPowerDbm).toFixed(1)}`)
    .join(' ');

  const yWarn = toY(-25.0);
  const yCrit = toY(-28.0);
  const activeIdx = selectedIdx !== null && samples[selectedIdx] ? selectedIdx : samples.length - 1;
  const activeSample = samples[activeIdx];

  return (
    <div className="space-y-2">
      <div
        className="rounded border p-2 overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-page)',
          borderColor: 'var(--border-subtle)'
        }}
      >
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto block"
          role="img"
          aria-label="Grafik tren redaman ONT Rx Power dalam dBm"
        >
          {/* Reference threshold lines */}
          {yWarn >= padTop && yWarn <= padTop + plotH && (
            <g>
              <line
                x1={padLeft}
                y1={yWarn}
                x2={width - padRight}
                y2={yWarn}
                stroke="var(--badge-warn-fg)"
                strokeDasharray="4 3"
                strokeWidth="1"
                opacity="0.7"
              />
              <text
                x={padLeft - 4}
                y={yWarn + 3}
                textAnchor="end"
                fontSize="9"
                fill="var(--badge-warn-fg)"
              >
                -25
              </text>
            </g>
          )}

          {yCrit >= padTop && yCrit <= padTop + plotH && (
            <g>
              <line
                x1={padLeft}
                y1={yCrit}
                x2={width - padRight}
                y2={yCrit}
                stroke="var(--badge-crit-fg)"
                strokeDasharray="4 3"
                strokeWidth="1"
                opacity="0.75"
              />
              <text
                x={padLeft - 4}
                y={yCrit + 3}
                textAnchor="end"
                fontSize="9"
                fill="var(--badge-crit-fg)"
              >
                -28
              </text>
            </g>
          )}

          {/* Top & bottom axis hints */}
          <text
            x={padLeft - 4}
            y={padTop + 6}
            textAnchor="end"
            fontSize="9"
            fill="var(--text-secondary)"
          >
            {maxVal.toFixed(0)}
          </text>
          <text
            x={padLeft - 4}
            y={padTop + plotH}
            textAnchor="end"
            fontSize="9"
            fill="var(--text-secondary)"
          >
            {minVal.toFixed(0)}
          </text>

          {/* Line */}
          {samples.length > 1 && (
            <path
              d={pathD}
              fill="none"
              stroke="var(--accent-link)"
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}

          {/* Interactive points */}
          {samples.map((s, idx) => {
            const cx = toX(idx);
            const cy = toY(s.rxPowerDbm);
            const isSelected = idx === activeIdx;
            const pointColor =
              s.rxPowerDbm <= -28.0
                ? 'var(--badge-crit-fg)'
                : s.rxPowerDbm <= -25.0
                  ? 'var(--badge-warn-fg)'
                  : 'var(--accent-link)';

            return (
              <circle
                key={s.id}
                cx={cx}
                cy={cy}
                r={isSelected ? 4.5 : 2.5}
                fill={pointColor}
                stroke="var(--bg-surface)"
                strokeWidth={isSelected ? 1.5 : 0.8}
                role="button"
                tabIndex={0}
                aria-label={`${new Date(s.recordedAt).toLocaleString('id-ID')}: ${s.rxPowerDbm.toFixed(2)} dBm`}
                onClick={() => onSelectIdx(idx)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectIdx(idx);
                  }
                }}
                style={{ cursor: 'pointer' }}
              />
            );
          })}

          {/* Date bounds */}
          <text
            x={padLeft}
            y={height - 6}
            textAnchor="start"
            fontSize="9"
            fill="var(--text-secondary)"
          >
            {new Date(samples[0]!.recordedAt).toLocaleDateString('id-ID', {
              day: '2-digit',
              month: 'short'
            })}
          </text>
          <text
            x={width - padRight}
            y={height - 6}
            textAnchor="end"
            fontSize="9"
            fill="var(--text-secondary)"
          >
            {new Date(samples[samples.length - 1]!.recordedAt).toLocaleDateString('id-ID', {
              day: '2-digit',
              month: 'short'
            })}
          </text>
        </svg>
      </div>

      {activeSample && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 text-xs px-1"
          style={{ color: 'var(--text-secondary)' }}
        >
          <span>
            Titik dipilih:{' '}
            <strong style={{ color: 'var(--text-primary)' }}>
              {new Date(activeSample.recordedAt).toLocaleString('id-ID', {
                dateStyle: 'medium',
                timeStyle: 'short'
              })}
            </strong>
          </span>
          <span className="font-mono-telemetry font-semibold" style={{ color: 'var(--text-primary)' }}>
            Rx: {activeSample.rxPowerDbm.toFixed(2)} dBm
            {activeSample.txPowerDbm !== null ? ` | Tx: ${activeSample.txPowerDbm.toFixed(2)} dBm` : ''}
          </span>
        </div>
      )}
    </div>
  );
}

export function OnuHistorySection({ onuId, refreshKey }: OnuHistorySectionProps) {
  const [days, setDays] = useState<7 | 14 | 30>(7);
  const [history, setHistory] = useState<OnuHistoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedSampleIdx, setSelectedSampleIdx] = useState<number | null>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getOnuHistory(onuId, days);
      setHistory(res);
      setSelectedSampleIdx(res.opticalSamples.length > 0 ? res.opticalSamples.length - 1 : null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [onuId, days]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory, refreshKey]);

  const diagMeta = history
    ? DIAGNOSIS_META[history.summary.diagnosis]
    : DIAGNOSIS_META.NO_DATA;

  return (
    <section
      aria-label="Riwayat redaman dan kejadian down"
      className="rounded-md border p-3.5 space-y-3"
      style={{ borderColor: 'var(--border-subtle)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Riwayat Redaman & Kejadian Down</h3>
        <div className="inline-flex rounded border overflow-hidden" style={{ borderColor: 'var(--border-strong)' }}>
          {([7, 14, 30] as const).map((opt) => {
            const active = days === opt;
            return (
              <button
                key={opt}
                type="button"
                aria-pressed={active}
                onClick={() => setDays(opt)}
                className="min-h-[34px] px-2.5 text-xs font-medium"
                style={
                  active
                    ? {
                        backgroundColor: 'var(--accent)',
                        color: 'var(--accent-text-on)'
                      }
                    : {
                        backgroundColor: 'var(--bg-page)',
                        color: 'var(--text-primary)'
                      }
                }
              >
                {opt} Hari
              </button>
            );
          })}
        </div>
      </div>

      {loading && (
        <div role="status" className="py-4 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
          Memuat riwayat {days} hari terakhir...
        </div>
      )}

      {!loading && error && (
        <div
          role="alert"
          className="p-3 rounded border text-xs flex items-center justify-between gap-2"
          style={{
            backgroundColor: 'var(--badge-crit-bg)',
            color: 'var(--badge-crit-fg)',
            borderColor: 'var(--badge-crit-border)'
          }}
        >
          <span>Gagal memuat riwayat: {error}</span>
          <button
            type="button"
            onClick={() => void loadHistory()}
            className="min-h-[32px] px-2.5 rounded border font-semibold"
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

      {!loading && !error && history && (
        <div className="space-y-3">
          {/* Diagnosis & metrics */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className="inline-block px-2 py-0.5 rounded border text-xs font-semibold"
              style={{
                backgroundColor: diagMeta.bg,
                color: diagMeta.fg,
                borderColor: diagMeta.border
              }}
            >
              Kondisi: {history.summary.diagnosisLabel}
            </span>
            <span className="text-xs font-mono-telemetry" style={{ color: 'var(--text-secondary)' }}>
              {history.summary.sampleCount} sampel optik
            </span>
          </div>

          <div
            className="grid grid-cols-4 gap-2 rounded border p-2 text-center text-xs"
            style={{
              backgroundColor: 'var(--bg-page)',
              borderColor: 'var(--border-subtle)'
            }}
          >
            <div>
              <span className="block" style={{ color: 'var(--text-secondary)' }}>
                Min Rx
              </span>
              <span className="font-mono-telemetry font-semibold">
                {history.summary.minRxDbm !== null ? `${history.summary.minRxDbm.toFixed(1)}` : '--'}
              </span>
            </div>
            <div>
              <span className="block" style={{ color: 'var(--text-secondary)' }}>
                Max Rx
              </span>
              <span className="font-mono-telemetry font-semibold">
                {history.summary.maxRxDbm !== null ? `${history.summary.maxRxDbm.toFixed(1)}` : '--'}
              </span>
            </div>
            <div>
              <span className="block" style={{ color: 'var(--text-secondary)' }}>
                Rata-rata
              </span>
              <span className="font-mono-telemetry font-semibold">
                {history.summary.avgRxDbm !== null ? `${history.summary.avgRxDbm.toFixed(1)}` : '--'}
              </span>
            </div>
            <div>
              <span className="block" style={{ color: 'var(--text-secondary)' }}>
                Total Down
              </span>
              <span className="font-mono-telemetry font-semibold">
                {history.summary.downCount}x
              </span>
            </div>
          </div>

          {/* Optical Line Chart */}
          {history.opticalSamples.length === 0 ? (
            <div
              className="rounded border p-4 text-center text-xs"
              style={{
                backgroundColor: 'var(--bg-page)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)'
              }}
            >
              Belum ada sampel redaman pada rentang {days} hari ini. Klik Cek Live ke OLT atau tunggu siklus sync berikutnya.
            </div>
          ) : (
            <OpticalHistoryChart
              samples={history.opticalSamples}
              selectedIdx={selectedSampleIdx}
              onSelectIdx={setSelectedSampleIdx}
            />
          )}

          {/* Status Events Timeline */}
          <div className="space-y-1.5">
            <h4 className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              Timeline Perubahan Status ({history.statusEvents.length})
            </h4>
            {history.statusEvents.length === 0 ? (
              <div
                className="rounded border p-3 text-xs"
                style={{
                  backgroundColor: 'var(--bg-page)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)'
                }}
              >
                Tidak ada kejadian putus atau perubahan status dalam {days} hari terakhir.
              </div>
            ) : (
              <ul className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {history.statusEvents.map((ev) => {
                  const isRecovery = ev.newStatus === 'ONLINE';
                  const durText = formatDuration(ev.durationSec);
                  return (
                    <li
                      key={ev.id}
                      className="rounded border px-2.5 py-2 text-xs flex flex-wrap items-center justify-between gap-1.5"
                      style={{
                        backgroundColor: 'var(--bg-page)',
                        borderColor: 'var(--border-subtle)'
                      }}
                    >
                      <div>
                        <span className="font-semibold">
                          {statusShortLabel(ev.previousStatus)} ke {statusShortLabel(ev.newStatus)}
                        </span>
                        {ev.lastDownCause && (
                          <span className="ml-1.5 font-mono-telemetry" style={{ color: 'var(--text-secondary)' }}>
                            ({ev.lastDownCause})
                          </span>
                        )}
                        {durText && (
                          <span className="block" style={{ color: 'var(--text-secondary)' }}>
                            {isRecovery ? `Durasi down: ${durText}` : `Durasi online sebelumnya: ${durText}`}
                          </span>
                        )}
                      </div>
                      <span className="font-mono-telemetry" style={{ color: 'var(--text-secondary)' }}>
                        {new Date(ev.occurredAt).toLocaleString('id-ID', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
