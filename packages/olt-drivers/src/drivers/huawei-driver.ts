import { normalizeHuaweiStatus, parseOnuKey, type ConnectionTestResult } from '@nms-olt/shared';
import {
  HUAWEI_GPON_OIDS,
  buildHuaweiOntInfoCommand,
  decodeHuaweiIfIndexToPon,
  mapHuaweiLastDownCause,
  parseHuaweiOntInfoOutput,
  parseHuaweiOntSummaryOutput,
  parseHuaweiOpticalOutput,
  parseHuaweiSerialField,
  parseHuaweiWanInfoOutput,
  scaleHuaweiOpticalSnmpValue
} from '../parsers/huawei-parser.js';
import { SnmpClient } from '../snmp/snmp-client.js';
import { TelnetClient } from '../telnet/telnet-client.js';
import type {
  DriverOnuRecord,
  DriverSingleOnuResult,
  DriverSyncResult,
  DriverWanIpResult,
  OltDriver,
  OltDriverConfig
} from '../types.js';

function toUtf8(val: Buffer | string | number): string {
  return Buffer.isBuffer(val) ? val.toString('utf8').replace(/\0/g, '').trim() : String(val ?? '').trim();
}

export class HuaweiDriver implements OltDriver {
  constructor(private readonly config: OltDriverConfig) {}

  async testConnection(): Promise<ConnectionTestResult> {
    const start = Date.now();
    const details: string[] = [];
    let snmpOk: boolean | null = null;
    let telnetOk: boolean | null = null;

    if (this.config.syncMode === 'hybrid' || this.config.syncMode === 'snmp_only') {
      if (!this.config.snmpCommunity) {
        snmpOk = false;
        details.push('SNMP community belum diisi.');
      } else {
        const snmpClient = new SnmpClient({
          host: this.config.host,
          port: this.config.snmpPort,
          community: this.config.snmpCommunity
        });
        try {
          const descr = await snmpClient.getSysDescr();
          snmpOk = true;
          details.push(`SNMP OK: ${descr.slice(0, 100)}`);
        } catch (err) {
          snmpOk = false;
          details.push(`SNMP gagal: ${(err as Error).message}`);
        } finally {
          snmpClient.close();
        }
      }
    }

    if (this.config.syncMode === 'hybrid' || this.config.syncMode === 'telnet_only') {
      if (!this.config.telnetUsername || !this.config.telnetPassword) {
        telnetOk = false;
        details.push('Username atau password Telnet belum diisi.');
      } else {
        const telnet = new TelnetClient({ host: this.config.host, port: this.config.telnetPort });
        try {
          await telnet.connect();
          await telnet.login(
            this.config.telnetUsername,
            this.config.telnetPassword,
            this.config.telnetEnablePassword
          );
          telnetOk = true;
          details.push('Telnet login OK.');
        } catch (err) {
          telnetOk = false;
          details.push(`Telnet gagal: ${(err as Error).message}`);
        } finally {
          telnet.close();
        }
      }
    }

    const ok =
      (snmpOk === null || snmpOk === true) &&
      (telnetOk === null || telnetOk === true) &&
      (snmpOk === true || telnetOk === true);

    return {
      ok,
      snmpOk,
      telnetOk,
      details,
      durationMs: Date.now() - start
    };
  }

  async fetchInventory(): Promise<DriverSyncResult> {
    if (this.config.syncMode === 'telnet_only') {
      return this.fetchInventoryViaTelnet();
    }
    return this.fetchInventoryViaSnmp();
  }

  private async fetchInventoryViaSnmp(): Promise<DriverSyncResult> {
    if (!this.config.snmpCommunity) {
      throw new Error('SNMP community wajib diisi untuk mode SNMP/Hybrid');
    }

    const snmp = new SnmpClient({
      host: this.config.host,
      port: this.config.snmpPort,
      community: this.config.snmpCommunity,
      timeoutMs: 8000
    });

    const warnings: string[] = [];
    const onuMap = new Map<string, DriverOnuRecord>();

    const getOrCreate = (ifIndex: number, onuNum: number): DriverOnuRecord => {
      const { frame, slot, port } = decodeHuaweiIfIndexToPon(ifIndex);
      const onuKey = `${frame}/${slot}/${port}:${onuNum}`;
      const existing = onuMap.get(onuKey);
      if (existing) return existing;

      const created: DriverOnuRecord = {
        onuKey,
        frame,
        slot,
        port,
        onuNumber: onuNum,
        name: `ONT-${onuKey}`,
        description: '',
        serialNumber: '',
        rawSnHex: null,
        rxPowerDbm: null,
        txPowerDbm: null,
        oltRxPowerDbm: null,
        status: 'OFFLINE',
        rawStatus: 'offline',
        lastDownCause: null
      };
      onuMap.set(onuKey, created);
      return created;
    };

    const extractIndex = (oid: string, base: string): { ifIndex: number; onuNum: number } | null => {
      const suffix = oid.slice(base.length + 1).split('.').map(Number);
      if (suffix.length < 2) return null;
      return { ifIndex: suffix[0], onuNum: suffix[1] };
    };

    try {
      const [sns, descs, statuses, causes] = await Promise.all([
        snmp.subtreeWalk(HUAWEI_GPON_OIDS.ontSerial),
        snmp.subtreeWalk(HUAWEI_GPON_OIDS.ontDescription).catch(() => []),
        snmp.subtreeWalk(HUAWEI_GPON_OIDS.ontRunStatus).catch(() => []),
        snmp.subtreeWalk(HUAWEI_GPON_OIDS.ontLastDownCause).catch(() => [])
      ]);

      for (const vb of sns) {
        const idx = extractIndex(vb.oid, HUAWEI_GPON_OIDS.ontSerial);
        if (!idx) continue;
        const rec = getOrCreate(idx.ifIndex, idx.onuNum);
        const hex = Buffer.isBuffer(vb.value)
          ? vb.value.toString('hex').toUpperCase()
          : toUtf8(vb.value);
        const parsedSn = parseHuaweiSerialField(hex);
        rec.serialNumber = parsedSn.serialNumber;
        rec.rawSnHex = parsedSn.rawSnHex;
      }

      for (const vb of descs) {
        const idx = extractIndex(vb.oid, HUAWEI_GPON_OIDS.ontDescription);
        if (!idx) continue;
        const rec = getOrCreate(idx.ifIndex, idx.onuNum);
        const desc = toUtf8(vb.value);
        if (desc && desc !== '-') {
          rec.description = desc;
          rec.name = desc;
        }
      }

      for (const vb of causes) {
        const idx = extractIndex(vb.oid, HUAWEI_GPON_OIDS.ontLastDownCause);
        if (!idx) continue;
        const rec = getOrCreate(idx.ifIndex, idx.onuNum);
        rec.lastDownCause = mapHuaweiLastDownCause(toUtf8(vb.value));
      }

      for (const vb of statuses) {
        const idx = extractIndex(vb.oid, HUAWEI_GPON_OIDS.ontRunStatus);
        if (!idx) continue;
        const rec = getOrCreate(idx.ifIndex, idx.onuNum);
        const raw = toUtf8(vb.value);
        rec.rawStatus = raw === '1' ? 'online' : 'offline';
        rec.status = normalizeHuaweiStatus(raw, rec.lastDownCause);
      }

      const rxList = await snmp.subtreeWalk(HUAWEI_GPON_OIDS.ontRxPower).catch((err) => {
        warnings.push(`SNMP optical Rx walk skipped: ${(err as Error).message}`);
        return [];
      });
      for (const vb of rxList) {
        const idx = extractIndex(vb.oid, HUAWEI_GPON_OIDS.ontRxPower);
        if (!idx) continue;
        const rec = getOrCreate(idx.ifIndex, idx.onuNum);
        rec.rxPowerDbm = scaleHuaweiOpticalSnmpValue(Number(vb.value));
      }

      return {
        protocolUsed: 'snmp',
        onus: Array.from(onuMap.values()),
        warnings
      };
    } finally {
      snmp.close();
    }
  }

  private async fetchInventoryViaTelnet(): Promise<DriverSyncResult> {
    if (!this.config.telnetUsername || !this.config.telnetPassword) {
      throw new Error('Username & password Telnet wajib diisi untuk mode Telnet');
    }

    const telnet = new TelnetClient({ host: this.config.host, port: this.config.telnetPort });
    const warnings: string[] = [];

    try {
      await telnet.connect();
      await telnet.login(
        this.config.telnetUsername,
        this.config.telnetPassword,
        this.config.telnetEnablePassword
      );
      await telnet.exec('scroll 512').catch(() => undefined);

      const boardOut = await telnet.exec('display board 0', 10000).catch(() => '');
      const slotMatches = Array.from(boardOut.matchAll(/^\s*(\d+)\s+\S*(?:GP|XG|CS|H90\d)/gim)).map(
        (m) => Number(m[1])
      );
      const slotsToScan = slotMatches.length > 0 ? slotMatches : [1, 2, 3, 4];

      const onus: DriverOnuRecord[] = [];
      for (const slot of slotsToScan) {
        const summaryOut = await telnet
          .exec(`display ont info summary 0/${slot}`, 25000)
          .catch((err) => {
            warnings.push(`Slot 0/${slot} skip: ${(err as Error).message}`);
            return '';
          });
        if (!summaryOut) continue;
        const rows = parseHuaweiOntSummaryOutput(summaryOut);
        for (const r of rows) {
          onus.push({
            onuKey: r.onuKey,
            frame: r.frame,
            slot: r.slot,
            port: r.port,
            onuNumber: r.onuNumber,
            name: r.name,
            description: r.description,
            serialNumber: r.serialNumber,
            rawSnHex: r.rawSnHex,
            rxPowerDbm: r.rxPowerDbm,
            txPowerDbm: r.txPowerDbm,
            oltRxPowerDbm: null,
            status: r.status,
            rawStatus: r.rawStatus,
            lastDownCause: r.lastDownCause
          });
        }
      }

      return {
        protocolUsed: 'telnet',
        onus,
        warnings
      };
    } finally {
      telnet.close();
    }
  }

  async fetchSingleOnu(onuKey: string): Promise<DriverSingleOnuResult> {
    if (!this.config.telnetUsername || !this.config.telnetPassword) {
      throw new Error('Kredensial Telnet diperlukan untuk Cek Live ONU');
    }
    const parsedKey = parseOnuKey(onuKey);
    const telnet = new TelnetClient({ host: this.config.host, port: this.config.telnetPort });

    try {
      await telnet.connect();
      await telnet.login(
        this.config.telnetUsername,
        this.config.telnetPassword,
        this.config.telnetEnablePassword
      );
      await telnet.exec('scroll 512').catch(() => undefined);
      await telnet.exec('config', 5000).catch(() => undefined);

      const cmd = buildHuaweiOntInfoCommand(this.config.wanIpCommandTemplate, parsedKey.onuKey);
      const infoOut = await telnet.exec(cmd, 12000).catch(() => '');
      const parsedInfo = parseHuaweiOntInfoOutput(infoOut);

      // Query optical power & WAN info (including PPPoE username/password) from GPON interface mode if permitted
      let optical = { rxPowerDbm: null as number | null, txPowerDbm: null as number | null, oltRxPowerDbm: null as number | null };
      let wanList: ReturnType<typeof parseHuaweiWanInfoOutput> = [];
      try {
        await telnet.exec(`interface gpon ${parsedKey.frame}/${parsedKey.slot}`, 5000);
        const optOut = await telnet.exec(
          `display ont optical-info ${parsedKey.port} ${parsedKey.onuNumber}`,
          8000
        );
        optical = parseHuaweiOpticalOutput(optOut);
        const wanInfoOut = await telnet
          .exec(`display ont wan-info ${parsedKey.port} ${parsedKey.onuNumber}`, 8000)
          .catch(() => '');
        wanList = parseHuaweiWanInfoOutput(wanInfoOut);
        await telnet.exec('quit', 3000).catch(() => undefined);
      } catch {
        // User account may not have config-mode privilege; preserve existing optical metrics
      }

      const primaryWanIp =
        parsedInfo.remoteIp ??
        wanList.find((w) => w.currentIp)?.currentIp ??
        null;

      const resolvedWans =
        wanList.length > 0
          ? wanList
          : primaryWanIp
            ? [
                {
                  wanIndex: 0,
                  mode: 'OMCI/IP0',
                  username: null,
                  password: null,
                  serviceName: null,
                  status:
                    parsedInfo.parsedValid && parsedInfo.status !== 'ONLINE'
                      ? 'disconnected'
                      : 'connected',
                  cvlan: null,
                  svlan: null,
                  currentIp: primaryWanIp,
                  currentMask: '255.255.255.255',
                  currentGateway: null,
                  hostName: null,
                  macAddress: null,
                  ipHostId: 0
                }
              ]
            : undefined;

      return {
        protocolUsed: 'telnet',
        onu: {
          onuKey: parsedKey.onuKey,
          name: parsedInfo.name || undefined,
          description: parsedInfo.description || undefined,
          serialNumber: parsedInfo.serialNumber || undefined,
          rawSnHex: parsedInfo.rawSnHex ?? undefined,
          status: parsedInfo.parsedValid ? parsedInfo.status : undefined,
          rawStatus: parsedInfo.parsedValid ? parsedInfo.runState : undefined,
          lastDownCause: parsedInfo.parsedValid ? parsedInfo.lastDownCause : undefined,
          remoteIp: primaryWanIp ?? undefined,
          wanInterfaces: resolvedWans,
          rxPowerDbm: optical.rxPowerDbm ?? undefined,
          txPowerDbm: optical.txPowerDbm ?? undefined,
          oltRxPowerDbm: optical.oltRxPowerDbm ?? undefined
        }
      };
    } finally {
      telnet.close();
    }
  }

  async fetchWanIpBatch(onuKeys: string[]): Promise<Map<string, DriverWanIpResult>> {
    const results = new Map<string, DriverWanIpResult>();
    if (onuKeys.length === 0 || !this.config.telnetUsername || !this.config.telnetPassword) {
      return results;
    }

    const telnet = new TelnetClient({ host: this.config.host, port: this.config.telnetPort });
    try {
      await telnet.connect();
      await telnet.login(
        this.config.telnetUsername,
        this.config.telnetPassword,
        this.config.telnetEnablePassword
      );
      await telnet.exec('scroll 512').catch(() => undefined);
      await telnet.exec('config', 5000).catch(() => undefined);

      for (const onuKey of onuKeys) {
        const cmd = buildHuaweiOntInfoCommand(this.config.wanIpCommandTemplate, onuKey);
        const raw = await telnet.exec(cmd, 12000).catch(() => '');
        const parsed = parseHuaweiOntInfoOutput(raw);
        results.set(onuKey, {
          remoteIp: parsed.remoteIp,
          wanInterfaces: parsed.remoteIp
            ? [
                {
                  wanIndex: 0,
                  mode: 'OMCI/IP0',
                  username: null,
                  serviceName: null,
                  status: parsed.status === 'ONLINE' ? 'connected' : 'disconnected',
                  cvlan: null,
                  svlan: null,
                  currentIp: parsed.remoteIp,
                  currentMask: '255.255.255.255',
                  currentGateway: null,
                  hostName: null,
                  macAddress: null,
                  ipHostId: 0
                }
              ]
            : []
        });
      }
      return results;
    } finally {
      telnet.close();
    }
  }
}
