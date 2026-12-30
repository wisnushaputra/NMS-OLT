import type { OnuStatus } from '@nms-olt/shared';
import type { DriverOnuRecord, DriverSyncResult } from '../types.js';
import { readOpticalByIndex, walkOnuStatus, type SnmpClient, type SnmpVarbind } from './snmp-client.js';

type SnmpValue = SnmpVarbind['value'];

export interface StatusSyncProfile {
  statusOid: string;
  causeOid: string;
  rxPowerOid: string;
  decodePon(ifIndex: number): { frame: number; slot: number; port: number };
  parseStatus(
    rawStatus: SnmpValue,
    rawCause: SnmpValue | undefined
  ): { status: OnuStatus; rawStatus: string; lastDownCause: string | null };
  scaleRxPower(raw: number): number | null;
}

/**
 * Light sync: reads only the status and last-down-cause tables, plus the optical level of the few
 * ONUs selected by `needsOptical`. Name, description and serial are left blank (= unchanged).
 */
export async function fetchStatusViaSnmp(
  snmp: SnmpClient,
  profile: StatusSyncProfile,
  needsOptical: (onuKey: string) => boolean
): Promise<DriverSyncResult> {
  const statuses = await walkOnuStatus(snmp, profile.statusOid, 1);
  // Without the cause a LOS ONU would look plainly OFFLINE, so a failure here fails the sync.
  const causes = new Map(
    (await snmp.subtreeWalk(profile.causeOid)).map((vb) => [
      vb.oid.slice(profile.causeOid.length + 1),
      vb.value
    ])
  );

  const onus: DriverOnuRecord[] = [];
  const opticalTargets = new Map<string, DriverOnuRecord>();
  for (const vb of statuses) {
    const index = vb.oid.slice(profile.statusOid.length + 1);
    const [ifIndex, onuNumber] = index.split('.').map(Number);
    if (!Number.isFinite(ifIndex) || !Number.isFinite(onuNumber)) continue;
    const pon = profile.decodePon(ifIndex!);
    const record: DriverOnuRecord = {
      onuKey: `${pon.frame}/${pon.slot}/${pon.port}:${onuNumber}`,
      ...pon,
      onuNumber: onuNumber!,
      name: '',
      description: '',
      serialNumber: '',
      rawSnHex: null,
      rxPowerDbm: null,
      txPowerDbm: null,
      oltRxPowerDbm: null,
      ...profile.parseStatus(vb.value, causes.get(index))
    };
    onus.push(record);
    if (record.status === 'ONLINE' && needsOptical(record.onuKey)) {
      opticalTargets.set(`${ifIndex}.${onuNumber}`, record);
    }
  }

  const warnings: string[] = [];
  if (opticalTargets.size > 0) {
    const optical = await readOpticalByIndex(snmp, profile.rxPowerOid, [...opticalTargets.keys()]);
    for (const [index, value] of optical.values) {
      opticalTargets.get(index)!.rxPowerDbm = profile.scaleRxPower(Number(value));
    }
    if (optical.error) {
      warnings.push(
        `SNMP optical Rx walk skipped: ${optical.error.message} (terbaca ${optical.values.size}/${opticalTargets.size} ONU yang baru online)`
      );
    }
  }
  return { protocolUsed: 'snmp', onus, warnings };
}
