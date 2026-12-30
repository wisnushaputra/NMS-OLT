import { normalizeZteStatus, parseOnuKey, type OnuStatus, type WanInterfaceInfo } from '@nms-olt/shared';
import type { DriverUnconfiguredOnu, DriverWanIpResult } from '../types.js';

export const DEFAULT_ZTE_WAN_IP_TEMPLATE = 'show gpon remote-onu wan-ip gpon-onu_{pon}:{onu}';

const IPV4_REGEX = /^(?:\d{1,3}\.){3}\d{1,3}$/;

export function isValidNonZeroIpv4(ip: string | null | undefined): ip is string {
  if (!ip) return false;
  const trimmed = ip.trim();
  if (!IPV4_REGEX.test(trimmed)) return false;
  if (trimmed === '0.0.0.0' || trimmed === '255.255.255.255') return false;
  return trimmed.split('.').every((part) => {
    const n = Number(part);
    return n >= 0 && n <= 255;
  });
}

export function buildZteWanIpCommand(
  template: string | null | undefined,
  onuKey: string
): string {
  const parsed = parseOnuKey(onuKey);
  const effectiveTemplate =
    template && template.trim().length > 0 ? template.trim() : DEFAULT_ZTE_WAN_IP_TEMPLATE;

  return effectiveTemplate
    .replace(/\{pon\}/g, parsed.pon)
    .replace(/\{f\}/g, String(parsed.frame))
    .replace(/\{s\}/g, String(parsed.slot))
    .replace(/\{p\}/g, String(parsed.port))
    .replace(/\{onu\}/g, String(parsed.onuNumber));
}

export function parseZteWanIpOutput(raw: string): DriverWanIpResult {
  const blocks = raw.split(/(?=^WAN index:\s*\d+)/im);
  const wanInterfaces: WanInterfaceInfo[] = [];

  for (const block of blocks) {
    const indexMatch = /^WAN index:\s*(\d+)/im.exec(block);
    if (!indexMatch) continue;

    const getField = (label: string): string => {
      const regex = new RegExp(`^${label}:[ \\t]*(.*)$`, 'im');
      const match = regex.exec(block);
      return match ? match[1].trim() : '';
    };

    const cvlanRaw = getField('CVLAN');
    const svlanRaw = getField('SVLAN');
    const ipHostIdRaw = getField('IP host ID');
    const currentIpRaw = getField('Current IP');
    const currentMaskRaw = getField('Current mask');
    const currentGatewayRaw = getField('Current gateway');
    const usernameRaw = getField('Username');
    const passwordRaw = getField('Password');
    const serviceNameRaw = getField('Service name');
    const hostNameRaw = getField('Host name');
    const macRaw = getField('MAC address');

    wanInterfaces.push({
      wanIndex: Number(indexMatch[1]),
      mode: getField('Mode') || 'unknown',
      username: usernameRaw || null,
      password: passwordRaw || null,
      serviceName: serviceNameRaw || null,
      status: getField('Status') || 'unknown',
      cvlan: /^\d+$/.test(cvlanRaw) ? Number(cvlanRaw) : null,
      svlan: /^\d+$/.test(svlanRaw) ? Number(svlanRaw) : null,
      currentIp: isValidNonZeroIpv4(currentIpRaw) ? currentIpRaw : null,
      currentMask: isValidNonZeroIpv4(currentMaskRaw) || currentMaskRaw === '255.255.255.255'
        ? currentMaskRaw
        : null,
      currentGateway: isValidNonZeroIpv4(currentGatewayRaw) ? currentGatewayRaw : null,
      hostName: hostNameRaw || null,
      macAddress: macRaw || null,
      ipHostId: /^\d+$/.test(ipHostIdRaw) ? Number(ipHostIdRaw) : null
    });
  }

  const connected = wanInterfaces.find(
    (w) => w.status.toLowerCase() === 'connected' && isValidNonZeroIpv4(w.currentIp)
  );
  const fallback = wanInterfaces.find((w) => isValidNonZeroIpv4(w.currentIp));

  return {
    remoteIp: connected?.currentIp ?? fallback?.currentIp ?? null,
    wanInterfaces
  };
}

export interface ZteOnuStateRow {
  onuKey: string;
  adminState: string;
  omccState: string;
  phaseState: string;
  status: OnuStatus;
}

export function parseZteOnuStateOutput(raw: string): ZteOnuStateRow[] {
  const results: ZteOnuStateRow[] = [];
  const lines = raw.split(/\r?\n/);

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('OnuIndex') || trimmed.startsWith('-')) continue;

    // Supports: "1/1/1:16   enable   enable   working   1(GPON)" or "gpon-onu_1/1/1:16 ..." or "gpon_onu-1/1/1:16"
    const match = /^(?:gpon[-_]onu[-_])?(\d{1,2}\/\d{1,2}\/\d{1,2}:\d{1,3})\s+(\S+)\s+(\S+)\s+(\S+)/i.exec(
      trimmed
    );
    if (!match) continue;

    const onuKey = match[1];
    const adminState = match[2];
    const omccState = match[3];
    const phaseState = match[4];

    results.push({
      onuKey,
      adminState,
      omccState,
      phaseState,
      status: normalizeZteStatus(phaseState)
    });
  }

  return results;
}

export interface ZteOnuDetailParsed {
  onuKey: string | null;
  name: string;
  description: string;
  serialNumber: string;
  rawStatus: string;
  lastDownCause: string | null;
  status: OnuStatus;
}

export function mapZteLastDownCause(raw: string | null | undefined): string | null {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed || trimmed === '0' || trimmed === '1' || trimmed === '-' || trimmed.toLowerCase() === 'none') {
    return null;
  }
  const map: Record<string, string> = {
    '2': 'LOSi',
    '3': 'LOFi',
    '5': 'LOAMi',
    '7': 'SFI',
    '9': 'DyingGasp',
    '12': 'OMCI Reset'
  };
  return map[trimmed] ?? trimmed;
}

export function parseZteOnuDetailOutput(raw: string): ZteOnuDetailParsed {
  const getVal = (pattern: RegExp): string => {
    const m = pattern.exec(raw);
    return m ? m[1].trim() : '';
  };

  const ifaceMatch = /gpon[-_]onu[-_](\d{1,2}\/\d{1,2}\/\d{1,2}:\d{1,3})/i.exec(raw);
  const name = getVal(/^[ \t]*Name:[ \t]*(.*)$/im);
  const description = getVal(/^[ \t]*Description:[ \t]*(.*)$/im);
  const serialNumber = getVal(/^[ \t]*Serial number:[ \t]*(.*)$/im);
  // "State: ready" precedes "Phase state: LOS" in real output; only the phase says if it is online.
  const phaseState =
    getVal(/^[ \t]*Phase state:[ \t]*(.*)$/im) ||
    getVal(/^[ \t]*(?:Current state|ONU state|State|Status):[ \t]*(.*)$/im);
  const lastDownCauseRaw = getVal(
    /^[ \t]*(?:Last down cause|Last offline reason|Offline reason|Power-off reason):[ \t]*(.*)$/im
  );
  const lastDownCause = mapZteLastDownCause(lastDownCauseRaw);

  return {
    onuKey: ifaceMatch ? ifaceMatch[1] : null,
    name: name || description || '',
    description: description || name || '',
    serialNumber,
    rawStatus: phaseState || 'unknown',
    lastDownCause,
    status: normalizeZteStatus(phaseState, lastDownCause)
  };
}

export function parseZteOpticalPowerValue(rawToken: string | null | undefined): number | null {
  if (!rawToken) return null;
  const cleaned = rawToken.trim().toLowerCase();
  if (!cleaned || cleaned === 'n/a' || cleaned === '--' || cleaned === '-') return null;
  const match = /(-?\d+(?:\.\d+)?)/.exec(cleaned);
  if (!match) return null;
  const num = Number(match[1]);
  if (!Number.isFinite(num) || num < -60 || num > 20) return null;
  return Number(num.toFixed(2));
}

export function parseZteOpticalOutput(raw: string): Map<string, number | null> {
  const map = new Map<string, number | null>();
  const lines = raw.split(/\r?\n/);

  for (const line of lines) {
    const match = /(?:gpon[-_]onu[-_])?(\d{1,2}\/\d{1,2}\/\d{1,2}:\d{1,3})\s+([^\s]+)/i.exec(line.trim());
    if (!match) continue;
    map.set(match[1], parseZteOpticalPowerValue(match[2]));
  }

  return map;
}

/**
 * Parses `show gpon onu uncfg` (C3xx: `gpon-onu_1/2/1:1  <SN>  unknown`) and
 * `show pon onu uncfg` (C6xx: `gpon_olt-1/1/1  <model>  <SN>  <password>`).
 * Throws on unrecognised output so a format change never looks like "no modems".
 */
export function parseZteUnconfiguredOutput(raw: string): DriverUnconfiguredOnu[] {
  const found: DriverUnconfiguredOnu[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const match =
      /^(?:x?g(?:s)?pon[-_](?:onu|olt)[-_])?(\d{1,2})\/(\d{1,2})\/(\d{1,2})(?::\d{1,3})?\s+(.*)$/i.exec(line.trim());
    if (!match) continue;
    const columns = match[4]!.split(/\s+/);
    const snAt = columns.findIndex((c) => /^(?:[A-Z]{4}[0-9A-F]{8}|[0-9A-F]{16})$/i.test(c));
    if (snAt < 0) continue;
    // Only columns before the SN can be a model; the one after it may hold a password.
    const model = columns.slice(0, snAt).join(' ');
    found.push({
      frame: Number(match[1]),
      slot: Number(match[2]),
      port: Number(match[3]),
      serialNumber: columns[snAt]!.toUpperCase(),
      model: model && !/^(?:n\/a|-+)$/i.test(model) ? model : null
    });
  }
  if (found.length === 0 && !/no related information/i.test(raw)) {
    throw new Error(`Keluaran daftar modem belum terkonfigurasi tidak dikenali: "${raw.slice(0, 120)}"`);
  }
  return found;
}

// ZTE C6xx Titan (1.3.6.1.4.1.3902.1082) & C3xx (1.3.6.1.4.1.3902.1012) SNMP OIDs
export const ZTE_C6XX_OIDS = {
  onuName: '1.3.6.1.4.1.3902.1082.500.10.2.3.3.1.2',
  onuDesc: '1.3.6.1.4.1.3902.1082.500.10.2.3.3.1.3',
  onuSn: '1.3.6.1.4.1.3902.1082.500.10.2.3.3.1.18',
  onuPhaseState: '1.3.6.1.4.1.3902.1082.500.10.2.3.8.1.4',
  onuLastDownCause: '1.3.6.1.4.1.3902.1082.500.10.2.3.8.1.7',
  onuRxPower: '1.3.6.1.4.1.3902.1082.500.20.2.2.2.1.10',
  onuTxPower: '1.3.6.1.4.1.3902.1082.500.20.2.2.2.1.11',
  oltRxPower: '1.3.6.1.4.1.3902.1082.500.20.2.2.2.1.12'
} as const;

export const ZTE_C3XX_OIDS = {
  onuName: '1.3.6.1.4.1.3902.1012.3.28.1.1.2',
  onuDesc: '1.3.6.1.4.1.3902.1012.3.28.1.1.3',
  onuSn: '1.3.6.1.4.1.3902.1012.3.28.1.1.5',
  onuPhaseState: '1.3.6.1.4.1.3902.1012.3.28.2.1.4',
  onuLastDownCause: '1.3.6.1.4.1.3902.1012.3.28.2.1.7',
  onuRxPower: '1.3.6.1.4.1.3902.1012.3.50.12.1.1.10',
  onuTxPower: '1.3.6.1.4.1.3902.1012.3.50.12.1.1.14',
  oltRxPower: '1.3.6.1.4.1.3902.1012.3.50.12.1.1.18'
} as const;

/**
 * Decodes ZTE PON ifIndex (32-bit integer) + optional ONU ID into `frame/slot/port:onu`.
 * ZTE encodes GPON PON port index with shelf/slot/port bitfields:
 * - C3xx/C6xx standard GPON shelf/slot/port encoding:
 *   type (bits 28..31) | shelf (bits 24..27 or 21..23) | slot (bits 16..20) | port (bits 8..15)
 */
export function decodeZteIfIndexToPon(ifIndex: number): { frame: number; slot: number; port: number } {
  // ZTE C6xx/C3xx common 0x11000000 GPON PON ifIndex format
  const typeNibble = (ifIndex >>> 28) & 0x0f;
  if (typeNibble === 1 || typeNibble === 2) {
    const frame = ((ifIndex >>> 24) & 0x0f) || 1;
    const slot = (ifIndex >>> 16) & 0xff;
    const port = ((ifIndex >>> 8) & 0xff) || (ifIndex & 0xff);
    return { frame, slot, port };
  }
  const slot = (ifIndex >>> 16) & 0x1f;
  const port = (ifIndex >>> 8) & 0xff;
  return { frame: 1, slot, port };
}

export function scaleZteOpticalSnmpValue(rawVal: number): number | null {
  if (!Number.isFinite(rawVal) || rawVal === 65535 || rawVal === 32767 || rawVal === -32768 || rawVal === 0x7fffffff) {
    return null;
  }
  // C6xx often returns 0.002 * raw - 30 (when raw >= 0 and <= 30000) or 0.001 * raw (signed) or 0.01 * raw
  if (rawVal > 500 && rawVal <= 30000) {
    const scaled = Number((rawVal * 0.002 - 30).toFixed(2));
    return scaled >= -50 && scaled <= 15 ? scaled : null;
  }
  if (rawVal < -500) {
    const scaled = Number((rawVal * 0.001).toFixed(2));
    return scaled >= -50 && scaled <= 15 ? scaled : null;
  }
  const centi = Number((rawVal * 0.01).toFixed(2));
  return centi >= -50 && centi <= 15 ? centi : null;
}

export function formatZteSerialNumber(rawBufferOrStr: Buffer | string): {
  serialNumber: string;
  rawSnHex: string | null;
} {
  if (Buffer.isBuffer(rawBufferOrStr)) {
    if (rawBufferOrStr.length === 8) {
      const vendor = rawBufferOrStr.subarray(0, 4).toString('ascii').replace(/[^A-Z0-9]/gi, '');
      const tailHex = rawBufferOrStr.subarray(4, 8).toString('hex').toUpperCase();
      const rawHex = rawBufferOrStr.toString('hex').toUpperCase();
      return {
        serialNumber: vendor.length === 4 ? `${vendor}${tailHex}` : rawHex,
        rawSnHex: rawHex
      };
    }
    const asStr = rawBufferOrStr.toString('utf8').replace(/\0/g, '').trim();
    return { serialNumber: asStr, rawSnHex: null };
  }
  const trimmed = String(rawBufferOrStr).trim();
  return { serialNumber: trimmed, rawSnHex: null };
}
