import type {
  OltHealthStatus,
  OnuHistoryDiagnosis,
  OnuHistorySummary,
  OnuOpticalSampleRecord,
  OnuStatus,
  OnuStatusEventRecord,
  OpticalHealth,
  PonPortHealth,
  SyncJobStatus
} from './types.js';

export function classifyOpticalPower(rxPowerDbm: number | null | undefined): OpticalHealth {
  if (rxPowerDbm === null || rxPowerDbm === undefined || Number.isNaN(rxPowerDbm)) {
    return 'unknown';
  }
  if (rxPowerDbm <= -28.0) {
    return 'critical';
  }
  if (rxPowerDbm <= -25.0 || rxPowerDbm > -8.0) {
    return 'warning';
  }
  return 'normal';
}

export function normalizeZteStatus(
  rawStatus: string | number | null | undefined,
  lastDownCause?: string | null
): OnuStatus {
  const statusStr = String(rawStatus ?? '').trim().toLowerCase();
  const causeStr = String(lastDownCause ?? '').trim().toLowerCase();

  if (statusStr === '3' || statusStr === 'working' || statusStr === 'online' || statusStr === 'up') {
    return 'ONLINE';
  }

  if (
    statusStr === '4' ||
    statusStr.includes('dying') ||
    causeStr.includes('dying')
  ) {
    return 'DYING_GASP';
  }

  if (
    statusStr === '1' ||
    statusStr === 'los' ||
    statusStr.startsWith('los') ||
    statusStr === 'lofi' ||
    causeStr === 'los' ||
    causeStr.startsWith('los') ||
    causeStr.includes('lofi')
  ) {
    return 'LOS';
  }

  return 'OFFLINE';
}

export function normalizeHuaweiStatus(
  runState: string | number | null | undefined,
  lastDownCause?: string | null
): OnuStatus {
  const stateStr = String(runState ?? '').trim().toLowerCase();
  const causeStr = String(lastDownCause ?? '').trim().toLowerCase();

  if (stateStr === '1' || stateStr === 'online' || stateStr === 'up') {
    return 'ONLINE';
  }

  if (stateStr.includes('dying') || causeStr.includes('dying')) {
    return 'DYING_GASP';
  }

  if (
    stateStr === 'los' ||
    stateStr.startsWith('los') ||
    causeStr === 'los' ||
    causeStr.startsWith('los') ||
    causeStr.includes('lofi')
  ) {
    return 'LOS';
  }

  return 'OFFLINE';
}

export interface PonHealthInput {
  totalOnus: number;
  onlineCount: number;
  losCount: number;
  dyingGaspCount: number;
  offlineCount: number;
  criticalOpticalCount: number;
}

export function classifyPonPortHealth(input: PonHealthInput): {
  health: PonPortHealth;
  downIndication: string | null;
} {
  const { totalOnus, onlineCount, losCount, dyingGaspCount, criticalOpticalCount } = input;
  if (totalOnus <= 0) {
    return { health: 'HEALTHY', downIndication: null };
  }

  if (onlineCount === 0) {
    if (losCount >= dyingGaspCount && losCount > 0) {
      return {
        health: 'PON_DOWN',
        downIndication: 'Indikasi putus fiber / SFP PON (mayoritas LOS)'
      };
    }
    if (dyingGaspCount > 0) {
      return {
        health: 'PON_DOWN',
        downIndication: 'Indikasi listrik area padam (mayoritas DyingGasp)'
      };
    }
    return {
      health: 'PON_DOWN',
      downIndication: 'Seluruh ONU offline'
    };
  }

  const downRatio = (totalOnus - onlineCount) / totalOnus;
  if (downRatio >= 0.5 || losCount >= 3 || criticalOpticalCount >= 3) {
    const downIndication =
      losCount >= 3 || downRatio >= 0.5
        ? 'Gangguan massal pada PON port'
        : 'Redaman kritis pada beberapa ONU';
    return { health: 'DEGRADED', downIndication };
  }

  return { health: 'HEALTHY', downIndication: null };
}

export function classifyOltHealth(input: {
  lastSyncStatus: SyncJobStatus | null;
  totalPons: number;
  downPons: number;
  degradedPons: number;
  totalOnus: number;
  onlineCount: number;
}): OltHealthStatus {
  if (input.lastSyncStatus === 'failed') {
    return 'DOWN';
  }
  if (input.lastSyncStatus === null && input.totalOnus === 0) {
    return 'UNKNOWN';
  }
  if (
    input.downPons > 0 ||
    input.degradedPons > 0 ||
    (input.totalOnus > 0 && input.onlineCount === 0)
  ) {
    return 'DEGRADED';
  }
  return 'HEALTHY';
}

const ONE_HOUR_MS = 60 * 60 * 1000;
const OPTICAL_DELTA_THRESHOLD_DBM = 1.5;

export function shouldRecordOpticalSample(input: {
  rxPowerDbm: number | null | undefined;
  lastSampleRx: number | null | undefined;
  lastSampleAt: Date | null | undefined;
  now: Date;
  force?: boolean;
}): boolean {
  if (input.rxPowerDbm === null || input.rxPowerDbm === undefined || Number.isNaN(input.rxPowerDbm)) {
    return false;
  }
  if (input.force || !input.lastSampleAt) {
    return true;
  }
  if (input.now.getTime() - input.lastSampleAt.getTime() >= ONE_HOUR_MS) {
    return true;
  }
  if (
    input.lastSampleRx !== null &&
    input.lastSampleRx !== undefined &&
    Math.abs(input.rxPowerDbm - input.lastSampleRx) >= OPTICAL_DELTA_THRESHOLD_DBM
  ) {
    return true;
  }
  return false;
}

export function summarizeOnuHistory(input: {
  days: 7 | 14 | 30;
  opticalSamples: Array<Pick<OnuOpticalSampleRecord, 'rxPowerDbm'>>;
  statusEvents: Array<Pick<OnuStatusEventRecord, 'newStatus'>>;
}): OnuHistorySummary {
  const { days, opticalSamples, statusEvents } = input;
  const sampleCount = opticalSamples.length;

  let minRxDbm: number | null = null;
  let maxRxDbm: number | null = null;
  let avgRxDbm: number | null = null;
  let trendDbm: number | null = null;

  if (sampleCount > 0) {
    let sum = 0;
    let min = Infinity;
    let max = -Infinity;
    for (const s of opticalSamples) {
      if (s.rxPowerDbm < min) min = s.rxPowerDbm;
      if (s.rxPowerDbm > max) max = s.rxPowerDbm;
      sum += s.rxPowerDbm;
    }
    minRxDbm = Number(min.toFixed(2));
    maxRxDbm = Number(max.toFixed(2));
    avgRxDbm = Number((sum / sampleCount).toFixed(2));
    if (sampleCount >= 2) {
      const first = opticalSamples[0]!.rxPowerDbm;
      const last = opticalSamples[sampleCount - 1]!.rxPowerDbm;
      trendDbm = Number((last - first).toFixed(2));
    }
  }

  let downCount = 0;
  let losCount = 0;
  let dyingGaspCount = 0;
  let offlineCount = 0;

  for (const ev of statusEvents) {
    if (ev.newStatus === 'ONLINE') continue;
    downCount += 1;
    if (ev.newStatus === 'LOS') losCount += 1;
    else if (ev.newStatus === 'DYING_GASP') dyingGaspCount += 1;
    else offlineCount += 1;
  }

  const flappingThreshold = days <= 7 ? 3 : days <= 14 ? 4 : 5;
  let diagnosis: OnuHistoryDiagnosis = 'STABLE';
  let diagnosisLabel = 'Stabil';

  if (downCount >= flappingThreshold) {
    diagnosis = 'FLAPPING';
    diagnosisLabel = 'Sering Putus (Flapping)';
  } else if (trendDbm !== null && trendDbm <= -2.0) {
    diagnosis = 'DEGRADING';
    diagnosisLabel = 'Redaman Melemah';
  } else if (sampleCount === 0 && statusEvents.length === 0) {
    diagnosis = 'NO_DATA';
    diagnosisLabel = 'Belum Ada Riwayat';
  }

  return {
    days,
    sampleCount,
    minRxDbm,
    maxRxDbm,
    avgRxDbm,
    trendDbm,
    downCount,
    losCount,
    dyingGaspCount,
    offlineCount,
    diagnosis,
    diagnosisLabel
  };
}
