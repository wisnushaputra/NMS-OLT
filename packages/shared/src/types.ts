export type OltBrand = 'zte' | 'huawei';

export type OltModelProfile =
  | 'zte_c6xx'
  | 'zte_c3xx'
  | 'huawei_ma5800'
  | 'huawei_ma5600';

export type SyncMode = 'hybrid' | 'telnet_only' | 'snmp_only' | 'mock';

export type OnuStatus = 'ONLINE' | 'LOS' | 'DYING_GASP' | 'OFFLINE';

export type OpticalHealth = 'normal' | 'warning' | 'critical' | 'unknown';

export type SyncJobStatus = 'running' | 'success' | 'partial' | 'failed';

export const SYNC_TYPES = [
  'full',
  'status',
  'wan_ip_batch',
  'single_onu',
  'onu_restart',
  'unconfigured_scan',
  'connection_test'
] as const;

export type SyncType = (typeof SYNC_TYPES)[number];

export interface WanInterfaceInfo {
  wanIndex: number;
  mode: string;
  username: string | null;
  password?: string | null;
  serviceName: string | null;
  status: string;
  cvlan: number | null;
  svlan: number | null;
  currentIp: string | null;
  currentMask: string | null;
  currentGateway: string | null;
  hostName: string | null;
  macAddress: string | null;
  ipHostId: number | null;
}

export interface OltSummary {
  id: number;
  name: string;
  brand: OltBrand;
  modelProfile: OltModelProfile;
  host: string;
  syncMode: SyncMode;
  snmpPort: number;
  snmpVersion: string;
  hasSnmpCommunity: boolean;
  telnetPort: number;
  hasTelnetUsername: boolean;
  hasTelnetPassword: boolean;
  hasTelnetEnablePassword: boolean;
  wanIpCommandTemplate: string | null;
  pollIntervalSec: number;
  enableBgWanIp: boolean;
  enabled: boolean;
  lastSyncAt: string | null;
  lastSyncStatus: SyncJobStatus | null;
  lastSyncError: string | null;
  onuCount: number;
  onlineCount: number;
  losCount: number;
  dyingGaspCount: number;
  offlineCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface OnuRecord {
  id: number;
  oltId: number;
  oltName: string;
  oltBrand: OltBrand;
  oltSyncMode: SyncMode;
  onuKey: string;
  frame: number;
  slot: number;
  port: number;
  onuNumber: number;
  name: string;
  description: string;
  serialNumber: string;
  rawSnHex: string | null;
  rxPowerDbm: number | null;
  txPowerDbm: number | null;
  oltRxPowerDbm: number | null;
  opticalHealth: OpticalHealth;
  remoteIp: string | null;
  wanInterfaces: WanInterfaceInfo[];
  status: OnuStatus;
  rawStatus: string | null;
  lastDownCause: string | null;
  wanIpUpdatedAt: string | null;
  lastSeenAt: string | null;
  updatedAt: string;
}

export interface OnuStatusCounts {
  total: number;
  online: number;
  los: number;
  dyingGasp: number;
  offline: number;
  criticalOptical: number;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface OnuListResponse extends PaginatedResponse<OnuRecord> {
  counts: OnuStatusCounts;
}

export interface SyncLogRecord {
  id: number;
  oltId: number;
  oltName: string;
  oltBrand: OltBrand;
  syncType: SyncType;
  protocolUsed: string;
  status: SyncJobStatus;
  onuCount: number;
  durationMs: number | null;
  message: string | null;
  /** Commands sent to the OLT, in order. Empty for simulators and for logs made before this existed. */
  commands: string[];
  startedAt: string;
  finishedAt: string | null;
}

/** A modem an OLT sees on a PON port but that has not been provisioned yet. */
export interface UnconfiguredOnuRecord {
  id: number;
  oltId: number;
  oltName: string;
  oltBrand: OltBrand;
  ponKey: string;
  serialNumber: string;
  model: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  /** Set when this serial number is already provisioned somewhere, e.g. a modem that was moved. */
  registeredAt: { oltId: number; oltName: string; onuKey: string; name: string; status: OnuStatus }[];
}

export interface UnconfiguredScanRecord {
  oltId: number;
  oltName: string;
  /** False when the OLT is SNMP-only: discovery needs Telnet. */
  supported: boolean;
  /** Last successful scan. */
  scannedAt: string | null;
  error: string | null;
}

export interface UnconfiguredOnuResponse {
  items: UnconfiguredOnuRecord[];
  scans: UnconfiguredScanRecord[];
}

export interface ConnectionTestResult {
  ok: boolean;
  snmpOk: boolean | null;
  telnetOk: boolean | null;
  details: string[];
  durationMs: number;
}

export interface OltSyncTriggerResult {
  ok: boolean;
  onuCount: number;
  protocolUsed: string;
  durationMs: number;
  message: string;
}

export type PonPortHealth = 'PON_DOWN' | 'DEGRADED' | 'HEALTHY';

export type OltHealthStatus = 'HEALTHY' | 'DEGRADED' | 'DOWN' | 'UNKNOWN';

export interface PonPortStatusRecord {
  oltId: number;
  ponKey: string;
  frame: number;
  slot: number;
  port: number;
  totalOnus: number;
  onlineCount: number;
  losCount: number;
  dyingGaspCount: number;
  offlineCount: number;
  criticalOpticalCount: number;
  avgRxPowerDbm: number | null;
  health: PonPortHealth;
  downIndication: string | null;
}

export interface OltPonHealthRecord {
  oltId: number;
  oltName: string;
  brand: OltBrand;
  modelProfile: OltModelProfile;
  host: string;
  syncMode: SyncMode;
  enabled: boolean;
  lastSyncAt: string | null;
  lastSyncStatus: SyncJobStatus | null;
  lastSyncError: string | null;
  oltHealth: OltHealthStatus;
  totalOnus: number;
  onlineCount: number;
  totalPons: number;
  downPons: number;
  degradedPons: number;
  healthyPons: number;
  pons: PonPortStatusRecord[];
}

export interface OltPonOverviewSummary {
  totalOlts: number;
  oltDownCount: number;
  oltDegradedCount: number;
  totalPons: number;
  downPons: number;
  degradedPons: number;
  healthyPons: number;
}

export interface OltPonOverviewResponse {
  summary: OltPonOverviewSummary;
  olts: OltPonHealthRecord[];
}

export type OnuHistoryDiagnosis = 'STABLE' | 'DEGRADING' | 'FLAPPING' | 'NO_DATA';

export interface OnuOpticalSampleRecord {
  id: number;
  onuId: number;
  rxPowerDbm: number;
  txPowerDbm: number | null;
  oltRxPowerDbm: number | null;
  recordedAt: string;
}

export interface OnuStatusEventRecord {
  id: number;
  onuId: number;
  previousStatus: OnuStatus;
  newStatus: OnuStatus;
  rawStatus: string | null;
  lastDownCause: string | null;
  durationSec: number | null;
  occurredAt: string;
}

export interface OnuHistorySummary {
  days: 7 | 14 | 30;
  sampleCount: number;
  minRxDbm: number | null;
  maxRxDbm: number | null;
  avgRxDbm: number | null;
  trendDbm: number | null;
  downCount: number;
  losCount: number;
  dyingGaspCount: number;
  offlineCount: number;
  diagnosis: OnuHistoryDiagnosis;
  diagnosisLabel: string;
}

export interface OnuHistoryResponse {
  onuId: number;
  days: 7 | 14 | 30;
  summary: OnuHistorySummary;
  opticalSamples: OnuOpticalSampleRecord[];
  statusEvents: OnuStatusEventRecord[];
}

export type DuplicateFieldType = 'name' | 'pppoe_username' | 'serial_number';

export interface DuplicateOnuMember {
  id: number;
  oltId: number;
  oltName: string;
  oltBrand: OltBrand;
  onuKey: string;
  name: string | null;
  description: string | null;
  serialNumber: string | null;
  pppoeUsername: string | null;
  remoteIp: string | null;
  rxPowerDbm: number | null;
  status: OnuStatus;
}

export interface DuplicateGroupRecord {
  id: string;
  field: DuplicateFieldType;
  normalizedValue: string;
  displayValue: string;
  count: number;
  oltCount: number;
  crossOlt: boolean;
  items: DuplicateOnuMember[];
}

export interface DuplicateDetectionSummary {
  totalGroups: number;
  totalAffectedOnus: number;
  crossOltGroups: number;
  byField: Record<DuplicateFieldType, number>;
}

export interface DuplicateDetectionResponse {
  summary: DuplicateDetectionSummary;
  groups: DuplicateGroupRecord[];
  page: number;
  pageSize: number;
  totalFilteredGroups: number;
  totalPages: number;
}
