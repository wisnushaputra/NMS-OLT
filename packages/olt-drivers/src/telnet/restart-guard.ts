const normalizeSn = (sn: string): string => sn.replace(/[^0-9a-z]/gi, '').toUpperCase();

/** Throws unless the device now at this position is the expected modem and is online. */
export function assertRestartTarget(
  onuKey: string,
  expectedSerial: string,
  live: { serialNumber: string; online: boolean; readable: boolean }
): void {
  if (!live.readable) {
    throw new Error(`Restart dibatalkan: data ONU ${onuKey} tidak terbaca di OLT`);
  }
  if (!live.serialNumber || !expectedSerial) {
    throw new Error(`Restart dibatalkan: SN modem di ${onuKey} tidak bisa dipastikan`);
  }
  if (normalizeSn(live.serialNumber) !== normalizeSn(expectedSerial)) {
    throw new Error(
      `Restart dibatalkan: SN di ${onuKey} sekarang ${live.serialNumber}, bukan ${expectedSerial}. Jalankan Sync dulu.`
    );
  }
  if (!live.online) {
    throw new Error(`Restart dibatalkan: ONU ${onuKey} sedang tidak online`);
  }
}

export function assertRestartAccepted(output: string): void {
  const failure = output
    .split('\n')
    .find((line) => /%\s*(?:error|code)|failure|failed|unknown command|invalid|incomplete|too many parameters/i.test(line));
  if (failure) throw new Error(`OLT menolak perintah restart: ${failure.trim()}`);
}
