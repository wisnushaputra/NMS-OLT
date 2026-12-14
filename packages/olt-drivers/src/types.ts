import type {
  ConnectionTestResult,
  OltBrand,
  OltModelProfile,
  OnuStatus,
  SyncMode,
  WanInterfaceInfo
} from '@nms-olt/shared';

export interface OltDriverConfig {
  id: number;
  name: string;
  brand: OltBrand;
  modelProfile: OltModelProfile;
  host: string;
  syncMode: SyncMode;
  snmpPort: number;
  snmpVersion: string;
  snmpCommunity?: string | null;
  telnetPort: number;
  telnetUsername?: string | null;
  telnetPassword?: string | null;
  telnetEnablePassword?: string | null;
  wanIpCommandTemplate?: string | null;
}

export interface DriverOnuRecord {
  onuKey: string;
  frame: number;
  slot: number;
  port: number;
  onuNumber: number;
  name: string;
  description: string;
  serialNumber: string;
  rawSnHex?: string | null;
  rxPowerDbm: number | null;
  txPowerDbm: number | null;
  oltRxPowerDbm: number | null;
  remoteIp?: string | null;
  wanInterfaces?: WanInterfaceInfo[];
  status: OnuStatus;
  rawStatus: string;
  lastDownCause: string | null;
}

export interface DriverWanIpResult {
  remoteIp: string | null;
  wanInterfaces: WanInterfaceInfo[];
}

export interface DriverSyncResult {
  protocolUsed: string;
  onus: DriverOnuRecord[];
  warnings: string[];
}

export interface DriverSingleOnuResult {
  protocolUsed: string;
  onu: Partial<DriverOnuRecord> & { onuKey: string };
}

export interface OltDriver {
  testConnection(): Promise<ConnectionTestResult>;
  fetchInventory(): Promise<DriverSyncResult>;
  fetchSingleOnu(onuKey: string): Promise<DriverSingleOnuResult>;
  fetchWanIpBatch(onuKeys: string[]): Promise<Map<string, DriverWanIpResult>>;
}
