import net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { traceCommands } from '../command-trace.js';
import { HuaweiDriver } from '../drivers/huawei-driver.js';
import { ZteDriver } from '../drivers/zte-driver.js';
import type { OltDriverConfig } from '../types.js';

let server: net.Server | undefined;
afterEach(() => server?.close());

/** A real TCP fake OLT, so the tests see exactly which lines would reach the device. */
async function fakeOlt(reply: (line: string) => string) {
  const received: string[] = [];
  server = net.createServer((socket) => {
    let step = 0;
    let pending = '';
    socket.on('error', () => undefined);
    socket.write('Username:');
    socket.on('data', (chunk) => {
      pending += chunk.toString();
      for (let i = pending.indexOf('\r\n'); i >= 0; i = pending.indexOf('\r\n')) {
        const line = pending.slice(0, i);
        pending = pending.slice(i + 2);
        step += 1;
        if (step === 1) socket.write('Password:');
        else if (step === 2) socket.write('\r\nOLT#');
        else {
          received.push(line);
          socket.write(`${line}\r\n${reply(line)}`);
        }
      }
    });
  });
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  return { received, port: (server.address() as net.AddressInfo).port };
}

const config = (brand: 'zte' | 'huawei', telnetPort: number): OltDriverConfig => ({
  id: 1, name: 'T', brand, modelProfile: brand === 'zte' ? 'zte_c3xx' : 'huawei_ma5800', host: '127.0.0.1',
  syncMode: 'hybrid', snmpPort: 161, snmpVersion: '2c', telnetPort, telnetUsername: 'u', telnetPassword: 'p'
});

const zteDetail = (sn = 'ZTEGC0000001', state = 'working') =>
  // Layout of a real C320: indented, with "State: ready" even for a modem that is down.
  `ONU interface:         gpon-onu_1/2/3:4\r\n  Name:                X\r\n  State:               ready\r\n  Phase state:         ${state}\r\n  Serial number:       ${sn}\r\n`;

const zte = (opts: { detail?: string; mng?: string; afterYes?: string } = {}) => (line: string) => {
  if (line.startsWith('show gpon onu detail-info')) return `${opts.detail ?? zteDetail()}OLT#`;
  if (line === 'configure terminal') return 'OLT(config)#';
  if (line.startsWith('pon-onu-mng')) return opts.mng ?? 'OLT(gpon-onu-mng 1/2/3:4)#';
  if (line === 'reboot') return 'Confirm to reboot? [yes/no]:';
  if (line === 'yes') return opts.afterYes ?? 'OLT(gpon-onu-mng 1/2/3:4)#';
  return 'OLT#';
};

describe('ZTE modem restart', () => {
  it('reboots from the mode of exactly that ONU and confirms once', async () => {
    const olt = await fakeOlt(zte());
    await new ZteDriver(config('zte', olt.port)).restartOnu('1/2/3:4', 'ZTEGC0000001');
    const i = olt.received.indexOf('reboot');
    expect(olt.received[i - 1]).toBe('pon-onu-mng gpon-onu_1/2/3:4');
    expect(olt.received.filter((l) => l === 'reboot' || l === 'yes')).toEqual(['reboot', 'yes']);
  });

  it.each([
    ['ONU mode is refused', '%Error 20200: Invalid input\r\nOLT(config)#'],
    ['the session is at the top level', 'OLT#'],
    ['the prompt names another ONU', 'OLT(gpon-onu-mng 1/2/3:44)#'],
    ['the prompt names a longer port', 'OLT(gpon-onu-mng 11/2/3:4)#']
  ])('never sends reboot, which would restart the OLT, when %s', async (_name, mng) => {
    const olt = await fakeOlt(zte({ mng }));
    await expect(new ZteDriver(config('zte', olt.port)).restartOnu('1/2/3:4', 'ZTEGC0000001')).rejects.toThrow(
      /tidak masuk ke mode ONU/
    );
    expect(olt.received).not.toContain('reboot');
  });

  it.each([
    ['another modem is at that position', zteDetail('ZTEGC9999999'), /bukan ZTEGC0000001/],
    ['the modem is down', zteDetail('ZTEGC0000001', 'LOS'), /tidak online/],
    ['the serial number is missing', zteDetail(''), /tidak bisa dipastikan/],
    ['the ONU cannot be read', '%Code 1: no such onu\r\n', /tidak terbaca/]
  ])('sends nothing when %s', async (_name, detail, error) => {
    const olt = await fakeOlt(zte({ detail }));
    await expect(new ZteDriver(config('zte', olt.port)).restartOnu('1/2/3:4', 'ZTEGC0000001')).rejects.toThrow(error);
    expect(olt.received).not.toContain('reboot');
  });

  it('traces every line sent, with its prompt and without credentials', async () => {
    const olt = await fakeOlt(zte());
    const commands: string[] = [];
    const cfg = { ...config('zte', olt.port), telnetUsername: 'rahasia-user', telnetPassword: 'rahasia-pass' };
    await traceCommands(commands, () => new ZteDriver(cfg).restartOnu('1/2/3:4', 'ZTEGC0000001'));
    expect(commands).toEqual([
      '(login Telnet, username dan password tidak dicatat)',
      'OLT# terminal length 0',
      'OLT# show gpon onu detail-info gpon-onu_1/2/3:4',
      'OLT# configure terminal',
      'OLT(config)# pon-onu-mng gpon-onu_1/2/3:4',
      'OLT(gpon-onu-mng 1/2/3:4)# reboot',
      'Confirm to reboot? [yes/no]: yes',
      'quit'
    ]);
    expect(commands.join()).not.toContain('rahasia');
  });

  it('reports a restart the OLT refuses', async () => {
    const olt = await fakeOlt(zte({ afterYes: '%Error 1: ONU is busy\r\nOLT(gpon-onu-mng 1/2/3:4)#' }));
    await expect(new ZteDriver(config('zte', olt.port)).restartOnu('1/2/3:4', 'ZTEGC0000001')).rejects.toThrow(
      /menolak/
    );
  });
});

describe('Huawei modem restart', () => {
  const huawei = (iface = 'OLT(config-if-gpon-0/1)#') => (line: string) => {
    if (line === 'config') return 'OLT(config)#';
    if (line.startsWith('display ont info'))
      return '  F/S/P : 0/1/2\r\n  ONT-ID : 5\r\n  Run state : online\r\n  SN : 48575443E3454AB3 (HWTC-E3454AB3)\r\nOLT(config)#';
    if (line.startsWith('interface gpon')) return iface;
    if (line.startsWith('ont reset')) return '  Are you sure to reset the ONT(s)? (y/n)[n]:';
    return 'OLT(config-if-gpon-0/1)#';
  };

  it('resets one ONT by port and ID', async () => {
    const olt = await fakeOlt(huawei());
    await new HuaweiDriver(config('huawei', olt.port)).restartOnu('0/1/2:5', 'HWTC-E3454AB3');
    expect(olt.received.slice(-2)).toEqual(expect.arrayContaining(['ont reset 2 5', 'y']));
    expect(olt.received.some((l) => /^(reboot|reset)/.test(l))).toBe(false);
  });

  it('sends nothing outside that slot', async () => {
    const olt = await fakeOlt(huawei('OLT(config)#'));
    await expect(new HuaweiDriver(config('huawei', olt.port)).restartOnu('0/1/2:5', 'HWTC-E3454AB3')).rejects.toThrow(
      /mode GPON/
    );
    expect(olt.received.join()).not.toMatch(/reset/);
  });
});
