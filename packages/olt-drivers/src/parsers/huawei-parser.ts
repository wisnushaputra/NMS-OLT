import { normalizeHuaweiStatus, parseOnuKey, type OnuStatus, type WanInterfaceInfo } from '@nms-olt/shared';
import type { DriverUnconfiguredOnu } from '../types.js';
import { isValidNonZeroIpv4 } from './zte-parser.js';

export const DEFAULT_HUAWEI_ONT_INFO_TEMPLATE = 'display ont info {f} {s} {p} {onu}';

export function buildHuaweiOntInfoCommand(
  template: string | null | undefined,
  onuKey: string
): string {
  const parsed = parseOnuKey(onuKey);
  const effectiveTemplate =
    template && template.trim().length > 0 ? template.trim() : DEFAULT_HUAWEI_ONT_INFO_TEMPLATE;

  return effectiveTemplate
    .replace(/\{pon\}/g, parsed.pon)
    .replace(/\{f\}/g, String(parsed.frame))
    .replace(/\{s\}/g, String(parsed.slot))
    .replace(/\{p\}/g, String(parsed.port))
    .replace(/\{onu\}/g, String(parsed.onuNumber));
}

export function stripCidrIp(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '-' || trimmed.toLowerCase() === 'n/a') return null;
  const ipOnly = trimmed.split('/')[0]?.trim() ?? '';
  return isValidNonZeroIpv4(ipOnly) ? ipOnly : null;
}

export function parseHuaweiSerialField(raw: string): {
  serialNumber: string;
  rawSnHex: string | null;
} {
  const trimmed = raw.trim();
  // Format: "48575443B7998DB4 (HWTC-B7998DB4)"
  const parenMatch = /^([0-9A-Fa-f]{16})\s*\(([^)]+)\)/.exec(trimmed);
  if (parenMatch) {
    return {
      rawSnHex: parenMatch[1].toUpperCase(),
      serialNumber: parenMatch[2].trim()
    };
  }
  if (/^[0-9A-Fa-f]{16}$/.test(trimmed)) {
    const upper = trimmed.toUpperCase();
    const vendor = Buffer.from(upper.slice(0, 8), 'hex')
      .toString('ascii')
      .replace(/[^A-Z0-9]/gi, '');
    return {
      rawSnHex: upper,
      serialNumber: vendor.length === 4 ? `${vendor}-${upper.slice(8)}` : upper
    };
  }
  return { serialNumber: trimmed, rawSnHex: null };
}

export function mapHuaweiLastDownCause(raw: string | null | undefined): string | null {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed || trimmed === '-' || trimmed === '0' || trimmed === '-1' || trimmed.toLowerCase() === 'none') {
    return null;
  }
  const map: Record<string, string> = {
    '1': 'LOS',
    '2': 'LOSi',
    '3': 'LOFi',
    '4': 'SFI',
    '5': 'LOAi',
    '6': 'LOAMi',
    '7': 'deactive',
    '8': 'ONT-fail',
    '9': 'reset',
    '10': 're-register',
    '13': 'dying-gasp',
    '15': 'LOKI',
    '31': 'config-recovery'
  };
  return map[trimmed] ?? trimmed;
}

export interface HuaweiOntInfoParsed {
  parsedValid: boolean;
  onuKey: string | null;
  frame: number | null;
  slot: number | null;
  port: number | null;
  onuNumber: number | null;
  runState: string;
  lastDownCause: string | null;
  status: OnuStatus;
  serialNumber: string;
  rawSnHex: string | null;
  remoteIp: string | null;
  description: string;
  name: string;
}

export function parseHuaweiOntInfoOutput(raw: string): HuaweiOntInfoParsed {
  const getField = (labelPattern: string): string => {
    const regex = new RegExp(`^[ \\t]*${labelPattern}[ \\t]*:[ \\t]*(.*)$`, 'im');
    const match = regex.exec(raw);
    return match ? match[1].trim() : '';
  };

  const fspRaw = getField('F\\/S\\/P');
  const ontIdRaw = getField('ONT-ID');
  const runStateRaw = getField('Run state');
  const parsedValid = Boolean(fspRaw || runStateRaw);
  const runState = runStateRaw || 'offline';
  const lastDownCause = mapHuaweiLastDownCause(getField('Last down cause'));

  const snRaw = getField('SN');
  const snParsed = parseHuaweiSerialField(snRaw);

  const ipRaw =
    getField('ONT IP 0 address\\/mask') ||
    getField('ONT IP address\\/mask') ||
    getField('IP address');
  const remoteIp = stripCidrIp(ipRaw);

  const description = getField('Description');
  const cleanDescription = description === '-' ? '' : description;

  let frame: number | null = null;
  let slot: number | null = null;
  let port: number | null = null;
  let onuNumber: number | null = null;
  let onuKey: string | null = null;

  const fspMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{1,2})$/.exec(fspRaw);
  if (fspMatch && /^\d{1,3}$/.test(ontIdRaw)) {
    frame = Number(fspMatch[1]);
    slot = Number(fspMatch[2]);
    port = Number(fspMatch[3]);
    onuNumber = Number(ontIdRaw);
    onuKey = `${frame}/${slot}/${port}:${onuNumber}`;
  }

  return {
    parsedValid,
    onuKey,
    frame,
    slot,
    port,
    onuNumber,
    runState,
    lastDownCause,
    status: normalizeHuaweiStatus(runState, lastDownCause),
    serialNumber: snParsed.serialNumber,
    rawSnHex: snParsed.rawSnHex,
    remoteIp,
    description: cleanDescription,
    name: cleanDescription || (onuKey ? `ONT-${onuKey}` : '')
  };
}

export interface HuaweiSummaryOnuRow {
  onuKey: string;
  frame: number;
  slot: number;
  port: number;
  onuNumber: number;
  status: OnuStatus;
  rawStatus: string;
  lastDownCause: string | null;
  serialNumber: string;
  rawSnHex: string | null;
  rxPowerDbm: number | null;
  txPowerDbm: number | null;
  description: string;
  name: string;
}

export function parseHuaweiOntSummaryOutput(raw: string): HuaweiSummaryOnuRow[] {
  const rows = new Map<string, HuaweiSummaryOnuRow>();
  const lines = raw.split(/\r?\n/);

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('-') || trimmed.startsWith('F/S')) continue;

    // Table 1 format on MA5800/MA5801:
    // " 0/ 1/0   0   online     normal    match   -              -"
    // or " 0/1/1    3   offline    -         -       dying-gasp     2026-..."
    const stateMatch = /^(\d+\s*\/\s*\d+\s*\/\s*\d+)\s+(\d+)\s+(online|offline)\s+\S+\s+\S+\s+(\S+)/i.exec(
      trimmed
    );
    if (stateMatch) {
      const fspClean = stateMatch[1].replace(/\s+/g, '');
      const [f, s, p] = fspClean.split('/').map(Number);
      const onuId = Number(stateMatch[2]);
      const onuKey = `${f}/${s}/${p}:${onuId}`;
      const runState = stateMatch[3].toLowerCase();
      const downCause = stateMatch[4] === '-' ? null : stateMatch[4];

      const existing = rows.get(onuKey) ?? {
        onuKey,
        frame: f,
        slot: s,
        port: p,
        onuNumber: onuId,
        status: normalizeHuaweiStatus(runState, downCause),
        rawStatus: runState,
        lastDownCause: downCause,
        serialNumber: '',
        rawSnHex: null,
        rxPowerDbm: null,
        txPowerDbm: null,
        description: '',
        name: `ONT-${onuKey}`
      };

      existing.rawStatus = runState;
      existing.lastDownCause = downCause;
      existing.status = normalizeHuaweiStatus(runState, downCause);
      rows.set(onuKey, existing);
      continue;
    }

    // Table 2 format:
    // " 0/ 1/0   0   48575443B7998DB4  HG8245H5   3993   -18.42/2.15   Widi_haryati"
    const detailMatch = /^(\d+\s*\/\s*\d+\s*\/\s*\d+)\s+(\d+)\s+([0-9A-Fa-f]{16}|[A-Z0-9-]{8,20})\s+\S+\s+\S+\s+(-?\d+(?:\.\d+)?|-)\/(-?\d+(?:\.\d+)?|-)\s*(.*)$/i.exec(
      trimmed
    );
    if (detailMatch) {
      const fspClean = detailMatch[1].replace(/\s+/g, '');
      const [f, s, p] = fspClean.split('/').map(Number);
      const onuId = Number(detailMatch[2]);
      const onuKey = `${f}/${s}/${p}:${onuId}`;
      const snParsed = parseHuaweiSerialField(detailMatch[3]);
      const rxVal = detailMatch[4] === '-' ? null : Number(detailMatch[4]);
      const txVal = detailMatch[5] === '-' ? null : Number(detailMatch[5]);
      const desc = detailMatch[6].trim();

      const existing = rows.get(onuKey) ?? {
        onuKey,
        frame: f,
        slot: s,
        port: p,
        onuNumber: onuId,
        status: 'OFFLINE' as OnuStatus,
        rawStatus: 'offline',
        lastDownCause: null,
        serialNumber: snParsed.serialNumber,
        rawSnHex: snParsed.rawSnHex,
        rxPowerDbm: Number.isFinite(rxVal) ? rxVal : null,
        txPowerDbm: Number.isFinite(txVal) ? txVal : null,
        description: desc,
        name: desc || `ONT-${onuKey}`
      };

      existing.serialNumber = snParsed.serialNumber;
      existing.rawSnHex = snParsed.rawSnHex;
      existing.rxPowerDbm = rxVal !== null && Number.isFinite(rxVal) ? rxVal : existing.rxPowerDbm;
      existing.txPowerDbm = txVal !== null && Number.isFinite(txVal) ? txVal : existing.txPowerDbm;
      if (desc && desc !== '-') {
        existing.description = desc;
        existing.name = desc;
      }
      rows.set(onuKey, existing);
    }
  }

  return Array.from(rows.values());
}

export function parseHuaweiOpticalOutput(raw: string): {
  rxPowerDbm: number | null;
  txPowerDbm: number | null;
  oltRxPowerDbm: number | null;
} {
  const grab = (pattern: RegExp): number | null => {
    const m = pattern.exec(raw);
    if (!m) return null;
    const val = Number(m[1]);
    return Number.isFinite(val) && val > -60 && val < 20 ? Number(val.toFixed(2)) : null;
  };

  return {
    rxPowerDbm: grab(/Rx optical power\(dBm\)\s*:\s*(-?\d+(?:\.\d+)?)/i),
    txPowerDbm: grab(/Tx optical power\(dBm\)\s*:\s*(-?\d+(?:\.\d+)?)/i),
    oltRxPowerDbm: grab(/OLT Rx ONT optical power\(dBm\)\s*:\s*(-?\d+(?:\.\d+)?)/i)
  };
}

export function parseHuaweiWanInfoOutput(raw: string): WanInterfaceInfo[] {
  const blocks = raw.split(/(?=^[ \t]*Index[ \t]*:[ \t]*\d+)/im);
  const wans: WanInterfaceInfo[] = [];

  for (const block of blocks) {
    const idxMatch = /^[ \t]*Index[ \t]*:[ \t]*(\d+)/im.exec(block);
    if (!idxMatch) continue;

    const getField = (labelPattern: string): string => {
      const regex = new RegExp(`^[ \\t]*${labelPattern}[ \\t]*:[ \\t]*(.*)$`, 'im');
      const m = regex.exec(block);
      return m ? m[1].trim() : '';
    };

    const cleanVal = (val: string): string | null => {
      if (!val || val === '-' || val.toLowerCase() === 'n/a') return null;
      return val;
    };

    const mode =
      cleanVal(getField('IPv4 access type')) || cleanVal(getField('Connection type')) || cleanVal(getField('Mode')) || 'PPPoE';
    const username = cleanVal(getField('User name')) || cleanVal(getField('Username'));
    const password = cleanVal(getField('Password'));
    const status =
      cleanVal(getField('IPv4 Connection status')) ||
      cleanVal(getField('Link status')) || cleanVal(getField('Status')) || 'unknown';
    const vlanRaw = cleanVal(getField('Manage VLAN')) || cleanVal(getField('VLAN'));
    const ipRaw = cleanVal(getField('IPv4 address')) || cleanVal(getField('IP address'));
    const maskRaw = cleanVal(getField('IPv4 mask')) || cleanVal(getField('Subnet mask'));
    const gwRaw = cleanVal(getField('IPv4 gateway')) || cleanVal(getField('Default gateway'));
    const mac = cleanVal(getField('MAC address'));

    wans.push({
      wanIndex: Number(idxMatch[1]),
      mode,
      username,
      password,
      serviceName: cleanVal(getField('Service type')),
      status: status.toLowerCase(),
      cvlan: vlanRaw && /^\d+$/.test(vlanRaw) ? Number(vlanRaw) : null,
      svlan: null,
      currentIp: isValidNonZeroIpv4(ipRaw) ? ipRaw : null,
      currentMask: maskRaw,
      currentGateway: isValidNonZeroIpv4(gwRaw) ? gwRaw : null,
      hostName: null,
      macAddress: mac,
      ipHostId: null
    });
  }

  return wans;
}

/** Parses `display ont autofind all`; throws on unrecognised output instead of reporting no modems. */
export function parseHuaweiAutofindOutput(raw: string): DriverUnconfiguredOnu[] {
  const found: DriverUnconfiguredOnu[] = [];
  for (const block of raw.split(/(?=^[ \t]*Number[ \t]*:)/im)) {
    const field = (label: string): string =>
      new RegExp(`^[ \\t]*${label}[ \\t]*:[ \\t]*(.*)$`, 'im').exec(block)?.[1]?.trim() ?? '';
    const pon = /^(\d+)\s*\/\s*(\d+)\s*\/\s*(\d+)$/.exec(field('F\\/S\\/P'));
    const { serialNumber } = parseHuaweiSerialField(field('Ont SN'));
    if (!pon || !serialNumber) continue;
    const model = field('Ont Equipment ?ID');
    found.push({
      frame: Number(pon[1]),
      slot: Number(pon[2]),
      port: Number(pon[3]),
      serialNumber,
      model: model && model !== '-' ? model : null
    });
  }
  if (found.length === 0 && !/do(?:es)? not exist/i.test(raw)) {
    throw new Error(`Keluaran daftar modem belum terkonfigurasi tidak dikenali: "${raw.slice(0, 120)}"`);
  }
  return found;
}

/** The customer's Internet WAN wins over management WANs (TR-069, VoIP), then connected over not. */
export function pickHuaweiWanIp(wans: WanInterfaceInfo[]): string | null {
  const score = (w: WanInterfaceInfo) =>
    (/internet/i.test(w.serviceName ?? '') ? 2 : 0) + (w.status === 'connected' ? 1 : 0);
  const [best] = wans.filter((w) => w.currentIp).sort((a, b) => score(b) - score(a));
  return best?.currentIp ?? null;
}

// Huawei MA56xx / MA58xx GPON OIDs (1.3.6.1.4.1.2011.6.128.1.1.2)
export const HUAWEI_GPON_OIDS = {
  ontSerial: '1.3.6.1.4.1.2011.6.128.1.1.2.43.1.3',
  ontDescription: '1.3.6.1.4.1.2011.6.128.1.1.2.43.1.9',
  ontRunStatus: '1.3.6.1.4.1.2011.6.128.1.1.2.46.1.15',
  ontLastDownCause: '1.3.6.1.4.1.2011.6.128.1.1.2.46.1.24',
  ontRxPower: '1.3.6.1.4.1.2011.6.128.1.1.2.51.1.4',
  ontTxPower: '1.3.6.1.4.1.2011.6.128.1.1.2.51.1.6',
  oltRxPower: '1.3.6.1.4.1.2011.6.128.1.1.2.51.1.7'
} as const;

/**
 * Decodes Huawei GPON ifIndex (32-bit integer) into `frame/slot/port`:
 * Huawei MA56xx/MA58xx ifIndex encoding for GPON ports:
 * frame: bits 19..24 (5 bits), slot: bits 13..18 (6 bits), port: bits 8..12 (5 bits)
 */
export function decodeHuaweiIfIndexToPon(ifIndex: number): { frame: number; slot: number; port: number } {
  const frame = (ifIndex >>> 19) & 0x1f;
  const slot = (ifIndex >>> 13) & 0x3f;
  const port = (ifIndex >>> 8) & 0x1f;
  return { frame, slot, port };
}

export function scaleHuaweiOpticalSnmpValue(rawVal: number): number | null {
  if (!Number.isFinite(rawVal) || rawVal === 2147483647 || rawVal === 0x7fffffff) {
    return null;
  }
  const scaled = Number((rawVal * 0.01).toFixed(2));
  return scaled >= -50 && scaled <= 15 ? scaled : null;
}
