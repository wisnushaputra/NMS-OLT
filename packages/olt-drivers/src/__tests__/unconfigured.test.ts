import { afterEach, describe, expect, it, vi } from 'vitest';
import { ZteDriver } from '../drivers/zte-driver.js';
import { parseHuaweiAutofindOutput } from '../parsers/huawei-parser.js';
import { parseZteUnconfiguredOutput } from '../parsers/zte-parser.js';
import { TelnetClient } from '../telnet/telnet-client.js';

afterEach(() => vi.restoreAllMocks());

describe('ZTE unconfigured ONUs', () => {
  it('parses the C3xx layout', () => {
    expect(
      parseZteUnconfiguredOutput(`OnuIndex                 Sn                  State
---------------------------------------------------------------------
gpon-onu_1/2/1:1         ZTEGC0000001        unknown
gpon-onu_1/3/16:2        HWTC1234ABCD        unknown`)
    ).toEqual([
      { frame: 1, slot: 2, port: 1, serialNumber: 'ZTEGC0000001', model: null },
      { frame: 1, slot: 3, port: 16, serialNumber: 'HWTC1234ABCD', model: null }
    ]);
  });

  it('parses the C6xx layout without exposing the password column', () => {
    const rows = parseZteUnconfiguredOutput(`OltIndex            Model                SN                 PW
gpon_olt-1/1/1      F660V5.2             ZTEGC8001122       SECRETPW
gpon_olt-1/1/2      N/A                  ZTEGC8001123       N/A`);
    expect(rows).toEqual([
      { frame: 1, slot: 1, port: 1, serialNumber: 'ZTEGC8001122', model: 'F660V5.2' },
      { frame: 1, slot: 1, port: 2, serialNumber: 'ZTEGC8001123', model: null }
    ]);
  });

  it('separates "none" (real C320 reply) from unrecognised output', () => {
    expect(
      parseZteUnconfiguredOutput('%Code 62310-GPONSRV : No related information to show.')
    ).toEqual([]);
    expect(() => parseZteUnconfiguredOutput('')).toThrow(/tidak dikenali/);
    expect(() => parseZteUnconfiguredOutput('% Permission denied')).toThrow(/tidak dikenali/);
  });

  it('tries the other command when the firmware does not know the first', async () => {
    vi.spyOn(TelnetClient.prototype, 'connect').mockResolvedValue();
    vi.spyOn(TelnetClient.prototype, 'login').mockResolvedValue();
    vi.spyOn(TelnetClient.prototype, 'exec').mockImplementation(async (cmd) =>
      cmd === 'show gpon onu uncfg' ? 'gpon-onu_1/2/1:1 ZTEGC0000001 unknown' : '%Error 20200: Invalid input'
    );
    const driver = new ZteDriver({
      id: 1, name: 'Z', brand: 'zte', modelProfile: 'zte_c6xx', host: 'h', syncMode: 'hybrid',
      snmpPort: 161, snmpVersion: '2c', telnetPort: 23, telnetUsername: 'u', telnetPassword: 'p'
    });
    expect(await driver.fetchUnconfiguredOnus()).toHaveLength(1);
  });
});

describe('Huawei autofind', () => {
  it('parses every ONT block', () => {
    const block = (n: number, port: number, sn: string, model: string) => `
   Number              : ${n}
   F/S/P               : 0/1/${port}
   Ont SN              : ${sn}
   Password            : 0x31323334
   Loid                : 
   VendorID            : HWTC
   Ont EquipmentID     : ${model}
   Ont autofind time   : 2026-12-30 10:11:12+07:00
   ------------------------------------------------------------------------`;
    expect(
      parseHuaweiAutofindOutput(
        block(1, 0, '48575443E3454AB3 (HWTC-E3454AB3)', 'HG8245H5') + block(2, 11, '48575443B7998DB4', '-')
      )
    ).toEqual([
      { frame: 0, slot: 1, port: 0, serialNumber: 'HWTC-E3454AB3', model: 'HG8245H5' },
      { frame: 0, slot: 1, port: 11, serialNumber: 'HWTC-B7998DB4', model: null }
    ]);
  });

  it('separates "none" (real MA5800 reply) from unrecognised output', () => {
    expect(
      parseHuaweiAutofindOutput('  Failure: The automatically found ONTs do not exist')
    ).toEqual([]);
    expect(() => parseHuaweiAutofindOutput('% Unknown command')).toThrow(/tidak dikenali/);
  });
});
