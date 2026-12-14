import type { OnuRecord } from '@nms-olt/shared';

const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const IPV6_RE = /^[0-9a-fA-F:]+$/;

/**
 * Copies text to clipboard using Clipboard API when available, with a textarea
 * fallback so 1-click copy works on LAN HTTP URLs as well.
 */
export async function copyTextToClipboard(value: string): Promise<boolean> {
  if (!value) return false;

  if (
    typeof window !== 'undefined' &&
    window.isSecureContext &&
    typeof navigator !== 'undefined' &&
    navigator.clipboard?.writeText
  ) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Fall through to legacy copy path below
    }
  }

  if (typeof document === 'undefined') return false;

  const textarea = document.createElement('textarea');
  textarea.value = value;
  textarea.setAttribute('readonly', 'true');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.left = '-9999px';
  document.body.appendChild(textarea);

  let ok = false;
  try {
    textarea.select();
    textarea.setSelectionRange(0, value.length);
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  } finally {
    document.body.removeChild(textarea);
  }
  return ok;
}

/**
 * Validates IPv4/IPv6 remote IP (stripping optional /mask) and returns safe HTTP URL.
 */
export function buildOntWebUrl(remoteIp: string | null | undefined): string | null {
  const raw = (remoteIp ?? '').trim();
  if (!raw) return null;

  const host = raw.replace(/\/\d{1,3}$/, '').trim();
  if (!host) return null;

  if (IPV4_RE.test(host)) {
    const octets = host.split('.').map(Number);
    if (octets.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
      return `http://${host}`;
    }
    return null;
  }

  if (host.includes(':') && IPV6_RE.test(host)) {
    return `http://[${host}]`;
  }

  return null;
}

/**
 * Formats a concise NOC ticket summary without exposing sensitive PPPoE passwords.
 */
export function buildOnuSummaryText(onu: OnuRecord, pppoeUsername: string | null): string {
  const rx = onu.rxPowerDbm !== null ? `${onu.rxPowerDbm.toFixed(2)} dBm` : '--';
  const lines = [
    `OLT: ${onu.oltName} (${onu.oltBrand.toUpperCase()})`,
    `ID ONU: ${onu.onuKey}`,
    `Nama: ${onu.name || '--'}`,
    `SN Modem: ${onu.serialNumber || '--'}`,
    `Status: ${onu.status}`,
    `Redaman: ${rx}`,
    `IP Remote: ${onu.remoteIp || '--'}`,
    `Username PPPoE: ${pppoeUsername || '--'}`
  ];
  return lines.join('\n');
}
