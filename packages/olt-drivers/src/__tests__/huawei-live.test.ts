import { afterEach, describe, expect, it, vi } from 'vitest';
import { HuaweiDriver } from '../drivers/huawei-driver.js';
import { TelnetClient } from '../telnet/telnet-client.js';
import type { OltDriverConfig } from '../types.js';

afterEach(() => vi.restoreAllMocks());

const config: OltDriverConfig = {
  id: 1,
  name: 'HW',
  brand: 'huawei',
  modelProfile: 'huawei_ma5800',
  host: '127.0.0.1',
  syncMode: 'hybrid',
  snmpPort: 161,
  snmpVersion: '2c',
  telnetPort: 23,
  telnetUsername: 'u',
  telnetPassword: 'p'
};

async function liveCheck(infoOutput: string) {
  vi.spyOn(TelnetClient.prototype, 'connect').mockResolvedValue();
  vi.spyOn(TelnetClient.prototype, 'login').mockResolvedValue();
  const exec = vi.spyOn(TelnetClient.prototype, 'exec').mockImplementation(async (cmd) => {
    if (cmd.startsWith('display ont info')) return infoOutput;
    if (cmd.startsWith('display ont optical-info')) return 'Rx optical power(dBm) : -20.50';
    return '';
  });
  const result = await new HuaweiDriver(config).fetchSingleOnu('0/1/0:105');
  return { onu: result.onu, commands: exec.mock.calls.map((c) => c[0]).join('\n') };
}

const info = (state: string, cause: string) =>
  `F/S/P : 0/1/0\nONT-ID : 105\nRun state : ${state}\nLast down cause : ${cause}\n`;

describe('Huawei live check', () => {
  it('skips optical and WAN queries for a down ONT, which cannot answer them', async () => {
    const { onu, commands } = await liveCheck(info('offline', 'LOSi'));
    expect(onu.status).toBe('LOS');
    expect(commands).not.toMatch(/interface gpon|optical-info|wan-info/);
  });

  it.each([
    ['online', info('online', '-')],
    ['unreadable', '']
  ])('still queries optical and WAN data when the state is %s', async (_n, output) => {
    const { onu, commands } = await liveCheck(output);
    expect(onu.rxPowerDbm).toBe(-20.5);
    expect(commands).toMatch(/wan-info/);
  });
});

describe('Huawei WAN IP batch', () => {
  const block = (index: number, service: string, access: string, ip: string) =>
    `  Index                      : ${index}
  Service type               : ${service}
  Connection type            : IP routed
  IPv4 Connection status     : Connected
  IPv4 access type           : ${access}
  IPv4 address               : ${ip}
  Manage VLAN                : 81
`;

  async function batch(keys: string[], reply: (cmd: string) => string, overrides = {}) {
    vi.spyOn(TelnetClient.prototype, 'connect').mockResolvedValue();
    vi.spyOn(TelnetClient.prototype, 'login').mockResolvedValue();
    const exec = vi.spyOn(TelnetClient.prototype, 'exec').mockImplementation(async (cmd) => reply(cmd));
    const result = await new HuaweiDriver({ ...config, ...overrides }).fetchWanIpBatch(keys);
    return { result, commands: exec.mock.calls.map((c) => c[0]) };
  }

  it('prefers the Internet WAN over TR-069 and enters each slot once', async () => {
    const { result, commands } = await batch(['0/1/0:6', '0/1/2:29'], (cmd) =>
      cmd.includes('wan-info')
        ? block(1, 'Tr069', 'DHCP', '10.81.0.5') + block(2, 'Internet', 'PPPoE', '10.253.1.2')
        : ''
    );
    expect(result.get('0/1/0:6')).toMatchObject({
      remoteIp: '10.253.1.2',
      wanInterfaces: [{ mode: 'DHCP' }, { mode: 'PPPoE', status: 'connected' }]
    });
    expect(commands.filter((c) => c.startsWith('interface'))).toEqual(['interface gpon 0/1']);
    expect(commands.join()).not.toMatch(/display ont info/);
  });

  it.each([
    ['the ONT has no wan-info', (cmd: string) => (cmd.includes('wan-info') ? 'Failure: not supported' : ''), {}],
    ['interface mode is not permitted', (cmd: string) => (cmd.startsWith('interface') ? '% Unknown command' : ''), {}],
    ['a custom command is configured', () => '', { wanIpCommandTemplate: 'display ont info {f} {s} {p} {onu} ' + 'x' }]
  ])('falls back to the ONT IP when %s', async (_n, reply, overrides) => {
    const { result } = await batch(
      ['0/1/0:6'],
      (cmd) => (cmd.startsWith('display ont info') ? `${info('online', '-')}ONT IP 0 address/mask : 10.253.9.9/32` : reply(cmd)),
      overrides
    );
    expect(result.get('0/1/0:6')?.remoteIp).toBe('10.253.9.9');
  });
});
