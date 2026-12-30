import { normalizeHuaweiStatus, parseOnuKey, type ConnectionTestResult } from '@nms-olt/shared';
import {
  HUAWEI_GPON_OIDS,
  DEFAULT_HUAWEI_ONT_INFO_TEMPLATE,
  buildHuaweiOntInfoCommand,
  decodeHuaweiIfIndexToPon,
  mapHuaweiLastDownCause,
  parseHuaweiAutofindOutput,
  parseHuaweiOntInfoOutput,
  parseHuaweiOntSummaryOutput,
  parseHuaweiOpticalOutput,
  parseHuaweiSerialField,
  parseHuaweiWanInfoOutput,
  pickHuaweiWanIp,
  scaleHuaweiOpticalSnmpValue
} from '../parsers/huawei-parser.js';
import { SnmpClient, readOpticalByIndex, walkOnuStatus } from '../snmp/snmp-client.js';
import { fetchStatusViaSnmp } from '../snmp/status-sync.js';
import { assertRestartAccepted, assertRestartTarget } from '../telnet/restart-guard.js';
import { TelnetClient } from '../telnet/telnet-client.js';
import type {
  DriverOnuRecord,
  DriverSingleOnuResult,
  DriverSyncResult,
  DriverUnconfiguredOnu,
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

  async fetchStatus(needsOptical: (onuKey: string) => boolean): Promise<DriverSyncResult> {
    if (!this.config.snmpCommunity) {
      throw new Error('SNMP community wajib diisi untuk mode SNMP/Hybrid');
    }
    const snmp = new SnmpClient({
      host: this.config.host,
      port: this.config.snmpPort,
      community: this.config.snmpCommunity,
      timeoutMs: 10000
    });
    try {
      return await fetchStatusViaSnmp(
        snmp,
        {
          statusOid: HUAWEI_GPON_OIDS.ontRunStatus,
          causeOid: HUAWEI_GPON_OIDS.ontLastDownCause,
          rxPowerOid: HUAWEI_GPON_OIDS.ontRxPower,
          decodePon: decodeHuaweiIfIndexToPon,
          scaleRxPower: scaleHuaweiOpticalSnmpValue,
          parseStatus: (rawValue, rawCause) => {
            const raw = toUtf8(rawValue);
            const lastDownCause = mapHuaweiLastDownCause(toUtf8(rawCause ?? ''));
            return {
              rawStatus: raw === '1' ? 'online' : 'offline',
              lastDownCause,
              status: normalizeHuaweiStatus(raw, lastDownCause)
            };
          }
        },
        needsOptical
      );
    } finally {
      snmp.close();
    }
  }

  private async fetchInventoryViaSnmp(): Promise<DriverSyncResult> {
    if (!this.config.snmpCommunity) {
      throw new Error('SNMP community wajib diisi untuk mode SNMP/Hybrid');
    }

    const snmp = new SnmpClient({
      host: this.config.host,
      port: this.config.snmpPort,
      community: this.config.snmpCommunity,
      timeoutMs: 10000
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
      // One walk at a time: OLT SNMP agents drop requests when several walks run in parallel.
      const sns = await snmp.subtreeWalk(HUAWEI_GPON_OIDS.ontSerial);
      let descsFailed = false;
      const descs = await snmp.subtreeWalk(HUAWEI_GPON_OIDS.ontDescription).catch((err) => {
        descsFailed = true;
        warnings.push(`SNMP description walk skipped: ${(err as Error).message}`);
        return [];
      });
      const statuses = await walkOnuStatus(snmp, HUAWEI_GPON_OIDS.ontRunStatus, sns.length);
      const causes = await snmp.subtreeWalk(HUAWEI_GPON_OIDS.ontLastDownCause).catch((err) => {
        warnings.push(`SNMP last-down-cause walk skipped: ${(err as Error).message}`);
        return [];
      });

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
        // A blank name keeps the stored one instead of overwriting it with a placeholder.
        if (descsFailed) rec.name = '';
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

      // Down ONTs have no optical level, so only ONLINE ones are queried.
      const onlineByIndex = new Map<string, DriverOnuRecord>();
      for (const vb of statuses) {
        const idx = extractIndex(vb.oid, HUAWEI_GPON_OIDS.ontRunStatus);
        if (!idx) continue;
        const rec = getOrCreate(idx.ifIndex, idx.onuNum);
        if (rec.status === 'ONLINE') onlineByIndex.set(`${idx.ifIndex}.${idx.onuNum}`, rec);
      }
      const optical = await readOpticalByIndex(snmp, HUAWEI_GPON_OIDS.ontRxPower, [
        ...onlineByIndex.keys()
      ]);
      for (const [index, value] of optical.values) {
        onlineByIndex.get(index)!.rxPowerDbm = scaleHuaweiOpticalSnmpValue(Number(value));
      }
      if (optical.error) {
        warnings.push(
          `SNMP optical Rx walk skipped: ${optical.error.message} (terbaca ${optical.values.size}/${onlineByIndex.size} ONU online)`
        );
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

  async fetchUnconfiguredOnus(): Promise<DriverUnconfiguredOnu[]> {
    if (!this.config.telnetUsername || !this.config.telnetPassword) {
      throw new Error('Kredensial Telnet diperlukan untuk mendeteksi modem belum terkonfigurasi');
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
      return parseHuaweiAutofindOutput(await telnet.exec('display ont autofind all', 20000));
    } finally {
      telnet.close();
    }
  }

  async restartOnu(onuKey: string, expectedSerial: string): Promise<void> {
    if (!this.config.telnetUsername || !this.config.telnetPassword) {
      throw new Error('Kredensial Telnet diperlukan untuk restart ONU');
    }
    const { frame, slot, port, onuNumber, onuKey: key } = parseOnuKey(onuKey);
    const telnet = new TelnetClient({ host: this.config.host, port: this.config.telnetPort });
    try {
      await telnet.connect();
      await telnet.login(
        this.config.telnetUsername,
        this.config.telnetPassword,
        this.config.telnetEnablePassword
      );
      await telnet.exec('scroll 512');
      await telnet.exec('config', 5000);

      const live = parseHuaweiOntInfoOutput(
        await telnet.exec(`display ont info ${frame} ${slot} ${port} ${onuNumber}`, 12000)
      );
      assertRestartTarget(key, expectedSerial, {
        serialNumber: live.serialNumber,
        online: live.status === 'ONLINE',
        readable: live.onuKey === key
      });

      await telnet.exec(`interface gpon ${frame}/${slot}`, 5000);
      if (!telnet.lastPrompt.endsWith(`(config-if-gpon-${frame}/${slot})#`)) {
        throw new Error('Restart dibatalkan: OLT tidak masuk ke mode GPON, jadi perintah tidak dikirim');
      }
      assertRestartAccepted(await telnet.execConfirmed(`ont reset ${port} ${onuNumber}`, 20000));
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
      // A down ONT cannot answer these; asking only keeps the OLT waiting on it.
      const isDown = parsedInfo.parsedValid && parsedInfo.status !== 'ONLINE';
      if (!isDown) {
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
      }

      const primaryWanIp =
        parsedInfo.remoteIp ??
        pickHuaweiWanIp(wanList);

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

      const template = this.config.wanIpCommandTemplate?.trim();
      if (!template || template === DEFAULT_HUAWEI_ONT_INFO_TEMPLATE) {
        await this.readWanInfo(telnet, onuKeys, results);
      }

      // ONTs without `wan-info` support (or a custom command template) use the ONT IP instead.
      for (const onuKey of onuKeys.filter((key) => !results.has(key))) {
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

  /** `wan-info` is far cheaper than `display ont info` (~1 KB vs ~11 KB) and lists every WAN. */
  private async readWanInfo(
    telnet: TelnetClient,
    onuKeys: string[],
    results: Map<string, DriverWanIpResult>
  ): Promise<void> {
    const bySlot = new Map<string, Array<ReturnType<typeof parseOnuKey>>>();
    for (const onuKey of onuKeys) {
      const parsed = parseOnuKey(onuKey);
      const slot = `${parsed.frame}/${parsed.slot}`;
      bySlot.set(slot, [...(bySlot.get(slot) ?? []), parsed]);
    }

    for (const [slot, items] of bySlot) {
      const entered = await telnet.exec(`interface gpon ${slot}`, 5000).catch(() => 'Failure');
      // No privilege for interface mode: leave these ONTs to the fallback command.
      if (/failure|error|unknown command/i.test(entered)) continue;
      for (const item of items) {
        const raw = await telnet
          .exec(`display ont wan-info ${item.port} ${item.onuNumber}`, 8000)
          .catch(() => '');
        const wanInterfaces = parseHuaweiWanInfoOutput(raw);
        if (wanInterfaces.length > 0) {
          results.set(item.onuKey, { remoteIp: pickHuaweiWanIp(wanInterfaces), wanInterfaces });
        }
      }
      await telnet.exec('quit', 3000).catch(() => undefined);
    }
  }
}
