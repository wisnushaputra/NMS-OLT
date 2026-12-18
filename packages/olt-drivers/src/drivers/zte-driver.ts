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
  parseZteWanIpOutput,
  scaleZteOpticalSnmpValue
} from '../parsers/zte-parser.js';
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

  private async fetchInventoryViaSnmp(): Promise<DriverSyncResult> {
    if (!this.config.snmpCommunity) {
      throw new Error('SNMP community wajib diisi untuk mode SNMP/Hybrid');
    }

    const oids = this.config.modelProfile === 'zte_c3xx' ? ZTE_C3XX_OIDS : ZTE_C6XX_OIDS;
    const snmp = new SnmpClient({
      host: this.config.host,
      port: this.config.snmpPort,
      community: this.config.snmpCommunity,
      timeoutMs: 8000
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
      const [names, descs, sns, states] = await Promise.all([
        snmp.subtreeWalk(oids.onuName),
        snmp.subtreeWalk(oids.onuDesc).catch(() => []),
        snmp.subtreeWalk(oids.onuSn).catch((err) => {
          warnings.push(`SNMP serial walk skipped: ${(err as Error).message}`);
          return [];
        }),
        snmp.subtreeWalk(oids.onuPhaseState).catch((err) => {
          warnings.push(`SNMP status walk skipped: ${(err as Error).message}`);
          return [];
        })
      ]);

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

      const downCauses = await snmp.subtreeWalk(oids.onuLastDownCause).catch(() => []);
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

      const rxPowerList = await snmp.subtreeWalk(oids.onuRxPower).catch((err) => {
        warnings.push(`SNMP optical Rx walk skipped: ${(err as Error).message}`);
        return [];
      });
      for (const vb of rxPowerList) {
        const idx = extractIndex(vb.oid, oids.onuRxPower);
        if (!idx) continue;
        const rec = getOrCreate(idx.ifIndex, idx.onuNum);
        rec.rxPowerDbm = scaleZteOpticalSnmpValue(Number(vb.value));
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
