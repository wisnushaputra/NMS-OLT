import { normalizeZteStatus, parseOnuKey, type ConnectionTestResult } from '@nms-olt/shared';
import {
  ZTE_C3XX_OIDS,
  ZTE_C6XX_OIDS,
  buildZteWanIpCommand,
  decodeZteIfIndexToPon,
  formatZteSerialNumber,
  mapZteLastDownCause,
  parseZteOnuDetailOutput,
  parseZteOnuStateOutput,
  parseZteOpticalOutput,
  parseZteUnconfiguredOutput,
  parseZteWanIpOutput,
  scaleZteOpticalSnmpValue
} from '../parsers/zte-parser.js';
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

export class ZteDriver implements OltDriver {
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
    const oids = this.config.modelProfile === 'zte_c3xx' ? ZTE_C3XX_OIDS : ZTE_C6XX_OIDS;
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
          statusOid: oids.onuPhaseState,
          causeOid: oids.onuLastDownCause,
          rxPowerOid: oids.onuRxPower,
          decodePon: decodeZteIfIndexToPon,
          scaleRxPower: scaleZteOpticalSnmpValue,
          parseStatus: (rawValue, rawCause) => {
            const rawStatus = toUtf8(rawValue);
            const lastDownCause = mapZteLastDownCause(toUtf8(rawCause ?? ''));
            return { rawStatus, lastDownCause, status: normalizeZteStatus(rawStatus, lastDownCause) };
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

    const oids = this.config.modelProfile === 'zte_c3xx' ? ZTE_C3XX_OIDS : ZTE_C6XX_OIDS;
    const snmp = new SnmpClient({
      host: this.config.host,
      port: this.config.snmpPort,
      community: this.config.snmpCommunity,
      timeoutMs: 10000
    });

    const warnings: string[] = [];
    const onuMap = new Map<string, DriverOnuRecord>();

    const getOrCreate = (ifIndex: number, onuNum: number): DriverOnuRecord => {
      const { frame, slot, port } = decodeZteIfIndexToPon(ifIndex);
      const onuKey = `${frame}/${slot}/${port}:${onuNum}`;
      const existing = onuMap.get(onuKey);
      if (existing) return existing;

      const created: DriverOnuRecord = {
        onuKey,
        frame,
        slot,
        port,
        onuNumber: onuNum,
        name: `ONU-${onuKey}`,
        description: '',
        serialNumber: '',
        rawSnHex: null,
        rxPowerDbm: null,
        txPowerDbm: null,
        oltRxPowerDbm: null,
        status: 'OFFLINE',
        rawStatus: 'unknown',
        lastDownCause: null
      };
      onuMap.set(onuKey, created);
      return created;
    };

    const extractIndex = (oid: string, base: string): { ifIndex: number; onuNum: number } | null => {
      const suffix = oid.slice(base.length + 1).split('.').map(Number);
      if (suffix.length < 2) return null;
      const ifIndex = suffix[0];
      const onuNum = suffix[1];
      if (!Number.isFinite(ifIndex) || !Number.isFinite(onuNum)) return null;
      return { ifIndex, onuNum };
    };

    try {
      // One walk at a time: OLT SNMP agents drop requests when several walks run in parallel.
      const names = await snmp.subtreeWalk(oids.onuName);
      const descs = await snmp.subtreeWalk(oids.onuDesc).catch((err) => {
        warnings.push(`SNMP description walk skipped: ${(err as Error).message}`);
        return [];
      });
      const sns = await snmp.subtreeWalk(oids.onuSn).catch((err) => {
        warnings.push(`SNMP serial walk skipped: ${(err as Error).message}`);
        return [];
      });
      const states = await walkOnuStatus(snmp, oids.onuPhaseState, names.length);

      for (const vb of names) {
        const idx = extractIndex(vb.oid, oids.onuName);
        if (!idx) continue;
        const rec = getOrCreate(idx.ifIndex, idx.onuNum);
        const nameVal = toUtf8(vb.value);
        if (nameVal) rec.name = nameVal;
      }

      for (const vb of descs) {
        const idx = extractIndex(vb.oid, oids.onuDesc);
        if (!idx) continue;
        const rec = getOrCreate(idx.ifIndex, idx.onuNum);
        rec.description = toUtf8(vb.value);
      }

      for (const vb of sns) {
        const idx = extractIndex(vb.oid, oids.onuSn);
        if (!idx) continue;
        const rec = getOrCreate(idx.ifIndex, idx.onuNum);
        const formatted = formatZteSerialNumber(
          Buffer.isBuffer(vb.value) ? vb.value : String(vb.value)
        );
        rec.serialNumber = formatted.serialNumber;
        rec.rawSnHex = formatted.rawSnHex;
      }

      const downCauses = await snmp.subtreeWalk(oids.onuLastDownCause).catch((err) => {
        warnings.push(`SNMP last-down-cause walk skipped: ${(err as Error).message}`);
        return [];
      });
      for (const vb of downCauses) {
        const idx = extractIndex(vb.oid, oids.onuLastDownCause);
        if (!idx) continue;
        const rec = getOrCreate(idx.ifIndex, idx.onuNum);
        rec.lastDownCause = mapZteLastDownCause(toUtf8(vb.value));
      }

      for (const vb of states) {
        const idx = extractIndex(vb.oid, oids.onuPhaseState);
        if (!idx) continue;
        const rec = getOrCreate(idx.ifIndex, idx.onuNum);
        const raw = toUtf8(vb.value);
        rec.rawStatus = raw;
        rec.status = normalizeZteStatus(raw, rec.lastDownCause);
      }

      // Down ONUs have no optical level, so only ONLINE ones are queried.
      const onlineByIndex = new Map<string, DriverOnuRecord>();
      for (const vb of states) {
        const idx = extractIndex(vb.oid, oids.onuPhaseState);
        if (!idx) continue;
        const rec = getOrCreate(idx.ifIndex, idx.onuNum);
        if (rec.status === 'ONLINE') onlineByIndex.set(`${idx.ifIndex}.${idx.onuNum}`, rec);
      }
      const optical = await readOpticalByIndex(snmp, oids.onuRxPower, [...onlineByIndex.keys()]);
      for (const [index, value] of optical.values) {
        onlineByIndex.get(index)!.rxPowerDbm = scaleZteOpticalSnmpValue(Number(value));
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
      await telnet.exec('terminal length 0').catch(() => undefined);

      const stateOut = await telnet.exec('show gpon onu state', 25000);
      const stateRows = parseZteOnuStateOutput(stateOut);

      const rxOut = await telnet.exec('show pon power onu-rx', 25000).catch((err) => {
        warnings.push(`Optical power scan warning: ${(err as Error).message}`);
        return '';
      });
      const rxMap = parseZteOpticalOutput(rxOut);

      const onus: DriverOnuRecord[] = stateRows.map((row) => {
        const parsed = parseOnuKey(row.onuKey);
        return {
          onuKey: parsed.onuKey,
          frame: parsed.frame,
          slot: parsed.slot,
          port: parsed.port,
          onuNumber: parsed.onuNumber,
          name: `ONU-${parsed.onuKey}`,
          description: '',
          serialNumber: '',
          rawSnHex: null,
          rxPowerDbm: rxMap.get(parsed.onuKey) ?? null,
          txPowerDbm: null,
          oltRxPowerDbm: null,
          status: row.status,
          rawStatus: row.phaseState,
          lastDownCause: null
        };
      });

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
      await telnet.exec('terminal length 0').catch(() => undefined);
      const commands = ['show gpon onu uncfg', 'show pon onu uncfg'];
      if (this.config.modelProfile === 'zte_c6xx') commands.reverse();
      const first = await telnet.exec(commands[0]!, 20000);
      const unsupported = /invalid input|%error|unknown command|incomplete command/i.test(first);
      return parseZteUnconfiguredOutput(
        unsupported ? await telnet.exec(commands[1]!, 20000) : first
      );
    } finally {
      telnet.close();
    }
  }

  async restartOnu(onuKey: string, expectedSerial: string): Promise<void> {
    if (!this.config.telnetUsername || !this.config.telnetPassword) {
      throw new Error('Kredensial Telnet diperlukan untuk restart ONU');
    }
    const key = parseOnuKey(onuKey).onuKey;
    const interfaces = [`gpon-onu_${key}`, `gpon_onu-${key}`];
    if (this.config.modelProfile === 'zte_c6xx') interfaces.reverse();

    const telnet = new TelnetClient({ host: this.config.host, port: this.config.telnetPort });
    try {
      await telnet.connect();
      await telnet.login(
        this.config.telnetUsername,
        this.config.telnetPassword,
        this.config.telnetEnablePassword
      );
      await telnet.exec('terminal length 0');

      let detail = '';
      for (const iface of interfaces) {
        detail = await telnet.exec(`show gpon onu detail-info ${iface}`, 10000);
        if (!/%Code|%Error|Invalid input/i.test(detail)) break;
      }
      const live = parseZteOnuDetailOutput(detail);
      assertRestartTarget(key, expectedSerial, {
        serialNumber: live.serialNumber,
        online: live.status === 'ONLINE',
        readable: live.onuKey === key
      });

      // `reboot` restarts the modem only in ONU mode; anywhere else it restarts the whole OLT.
      // Send it only when the prompt itself names this ONU, e.g. "OLT(gpon-onu-mng 1/2/3:4)#".
      const inOnuMode = new RegExp(`\\([a-z_-]*onu[-_]mng[ _-]+(?:gpon[-_]onu[-_])?${key}\\)#$`, 'i');
      await telnet.exec('configure terminal');
      for (const iface of interfaces) {
        await telnet.exec(`pon-onu-mng ${iface}`);
        if (inOnuMode.test(telnet.lastPrompt)) break;
      }
      if (!inOnuMode.test(telnet.lastPrompt)) {
        throw new Error('Restart dibatalkan: OLT tidak masuk ke mode ONU, jadi perintah tidak dikirim');
      }
      assertRestartAccepted(await telnet.execConfirmed('reboot', 20000));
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

    const ifaceCandidates =
      this.config.modelProfile === 'zte_c6xx'
        ? [`gpon_onu-${parsedKey.onuKey}`, `gpon-onu_${parsedKey.onuKey}`]
        : [`gpon-onu_${parsedKey.onuKey}`, `gpon_onu-${parsedKey.onuKey}`];

    const execWithIfaceFallback = async (cmdPrefix: string, timeoutMs: number): Promise<string> => {
      for (const iface of ifaceCandidates) {
        const out = await telnet.exec(`${cmdPrefix} ${iface}`, timeoutMs).catch(() => '');
        if (out && !/%Code|%Error|Invalid input/i.test(out)) {
          return out;
        }
      }
      return '';
    };

    try {
      await telnet.connect();
      await telnet.login(
        this.config.telnetUsername,
        this.config.telnetPassword,
        this.config.telnetEnablePassword
      );
      await telnet.exec('terminal length 0').catch(() => undefined);

      const detailOut = await execWithIfaceFallback('show gpon onu detail-info', 10000);
      const detail = parseZteOnuDetailOutput(detailOut);

      const rxOut = await execWithIfaceFallback('show pon power onu-rx', 8000);
      const rxMap = parseZteOpticalOutput(rxOut);
      const rxPowerDbm = rxMap.get(parsedKey.onuKey);

      const wanCmd = buildZteWanIpCommand(this.config.wanIpCommandTemplate, parsedKey.onuKey);
      const wanOut = await telnet.exec(wanCmd, 10000).catch(() => '');
      const wan = parseZteWanIpOutput(wanOut);

      const hasConnectedWanIp = wan.wanInterfaces.some(
        (w) => w.status.toLowerCase() === 'connected' && Boolean(w.currentIp)
      );
      const hasLiveSignal = hasConnectedWanIp || (rxPowerDbm !== undefined && rxPowerDbm !== null);

      const resolvedStatus =
        detail.rawStatus !== 'unknown'
          ? detail.status
          : hasLiveSignal
            ? 'ONLINE'
            : undefined;
      const resolvedRawStatus =
        detail.rawStatus !== 'unknown'
          ? detail.rawStatus
          : hasLiveSignal
            ? 'working (live)'
            : undefined;

      return {
        protocolUsed: 'telnet',
        onu: {
          onuKey: parsedKey.onuKey,
          name: detail.name || undefined,
          description: detail.description || undefined,
          serialNumber: detail.serialNumber || undefined,
          status: resolvedStatus,
          rawStatus: resolvedRawStatus,
          lastDownCause: detail.lastDownCause ?? undefined,
          rxPowerDbm,
          remoteIp: wan.remoteIp,
          wanInterfaces: wan.wanInterfaces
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
      await telnet.exec('terminal length 0').catch(() => undefined);

      for (const onuKey of onuKeys) {
        const cmd = buildZteWanIpCommand(this.config.wanIpCommandTemplate, onuKey);
        const raw = await telnet.exec(cmd, 8000).catch(() => '');
        results.set(onuKey, parseZteWanIpOutput(raw));
      }
      return results;
    } finally {
      telnet.close();
    }
  }
}
