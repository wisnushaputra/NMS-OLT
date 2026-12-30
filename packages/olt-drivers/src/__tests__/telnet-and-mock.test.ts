import net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import {
  MockOltDriver,
  TelnetAuthError,
  TelnetClient,
  createOltDriver,
  parseHuaweiOntInfoOutput
} from '../index.js';

const servers: net.Server[] = [];

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (srv) =>
        new Promise<void>((resolve) => {
          srv.close(() => resolve());
        })
    )
  );
});

describe('TelnetClient', () => {
  it('negotiates IAC, logs in, handles --More-- pagination, and returns command output', async () => {
    const server = net.createServer((socket) => {
      // Send Telnet IAC DO ECHO + Username prompt
      socket.write(Buffer.from([255, 253, 1]));
      socket.write('Username: ');

      let stage = 0;
      let acc = '';
      socket.on('data', (data) => {
        if (stage === 3 && data.includes(0x20)) {
          stage = 2;
          socket.write(
            '\r\nCurrent IP:            10.251.3.74\r\n' +
              'OLT-ANTAPANI-01(config)# '
          );
          return;
        }

        const filtered: number[] = [];
        for (let i = 0; i < data.length; i++) {
          if (data[i] === 255 && i + 2 < data.length) {
            i += 2;
            continue;
          }
          filtered.push(data[i]!);
        }

        acc += Buffer.from(filtered).toString('utf8');
        if (!acc.includes('\n')) return;
        const line = acc.trim();
        acc = '';

        if (stage === 0 && line === 'nocuser') {
          stage = 1;
          socket.write('Password: ');
        } else if (stage === 1 && line === 'secret123') {
          stage = 2;
          socket.write('OLT-ANTAPANI-01(config)# ');
        } else if (stage === 2 && line.startsWith('show gpon remote-onu wan-ip')) {
          stage = 3;
          socket.write(
            'show gpon remote-onu wan-ip gpon-onu_1/1/1:16\r\n' +
              'WAN index:             1\r\n' +
              'Mode:                  PPPoE\r\n' +
              'Status:                connected\r\n' +
              ' --More-- '
          );
        } else if (line === 'quit') {
          socket.end();
        }
      });
    });
    servers.push(server);

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as net.AddressInfo;

    const client = new TelnetClient({ host: '127.0.0.1', port: addr.port });
    try {
      await client.connect();
      await client.login('nocuser', 'secret123');
      const output = await client.exec('show gpon remote-onu wan-ip gpon-onu_1/1/1:16', 5000);
      expect(output).toContain('WAN index:             1');
      expect(output).toContain('Current IP:            10.251.3.74');
      expect(output).not.toContain('--More--');
    } finally {
      client.close();
    }
  });

  it('fails fast when ZTE reports "% Logged-on user with the same name is full"', async () => {
    const server = net.createServer((socket) => {
      socket.write('Username:');
      let acc = '';
      socket.on('data', (data) => {
        acc += data.toString('utf8');
        if (acc.includes('\n')) {
          socket.write('\r\n% Logged-on user with the same name is full.Please input another username.\r\nUsername:');
        }
      });
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as net.AddressInfo;

    const client = new TelnetClient({ host: '127.0.0.1', port: addr.port });
    try {
      await client.connect();
      await expect(client.login('nocuser', 'secret123')).rejects.toThrow(/Sesi Telnet OLT penuh/i);
    } finally {
      client.close();
    }
  });

  it.each([
    'Username or password invalid.',
    'The user has been locked and you cannot log on it.'
  ])('reports a Huawei login rejection as TelnetAuthError without waiting: %s', async (reply) => {
    const server = net.createServer((socket) => {
      socket.write('>>User name:');
      let lines = 0;
      socket.on('data', () => {
        lines += 1;
        socket.write(lines === 1 ? '>>User password:' : `\r\n  ${reply}\r\n>>User name:`);
      });
      socket.on('error', () => undefined);
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const client = new TelnetClient({
      host: '127.0.0.1',
      port: (server.address() as net.AddressInfo).port
    });
    try {
      await client.connect();
      await expect(client.login('huauser', 'wrong')).rejects.toBeInstanceOf(TelnetAuthError);
    } finally {
      client.close();
    }
  }, 3000);

  it('explains a per-account session limit right away and does not treat it as bad credentials', async () => {
    const server = net.createServer((socket) => {
      socket.write('>>User name:');
      let lines = 0;
      socket.on('data', () => {
        lines += 1;
        socket.write(
          lines === 1
            ? '>>User password:'
            : '\r\n  Reenter times have reached the upper limit.\r\n>>User name:'
        );
      });
      socket.on('error', () => undefined);
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const client = new TelnetClient({
      host: '127.0.0.1',
      port: (server.address() as net.AddressInfo).port
    });
    try {
      await client.connect();
      const err = await client.login('huauser', 'huapass').catch((e: unknown) => e);
      expect(err).not.toBeInstanceOf(TelnetAuthError);
      expect((err as Error).message).toMatch(/sesi lain/);
    } finally {
      client.close();
    }
  }, 3000);

  it('handles Huawei { <cr>||<K> }: confirmation prompt and parses ONT IP', async () => {
    const server = net.createServer((socket) => {
      socket.write('>>User name:');
      let stage = 0;
      let acc = '';

      socket.on('data', (data) => {
        acc += data.toString('utf8');
        if (!acc.includes('\n')) return;
        const line = acc.trim();
        acc = '';

        if (stage === 0 && line === 'huauser') {
          stage = 1;
          socket.write('>>User password:');
        } else if (stage === 1 && line === 'huapass') {
          stage = 2;
          socket.write('\r\nMA5801>');
        } else if (stage === 2 && line === 'enable') {
          stage = 3;
          socket.write('\r\nMA5801#');
        } else if (stage === 3 && line === 'config') {
          stage = 4;
          socket.write('\r\nMA5801(config)#');
        } else if (stage === 4 && line.startsWith('display ont info 0 1 1 3')) {
          stage = 5;
          socket.write('display ont info 0 1 1 3\r\n{ <cr>||<K> }:\r\n');
        } else if (stage === 5 && line === '') {
          stage = 4;
          socket.write(
            '  F/S/P                   : 0/1/1\r\n' +
              '  ONT-ID                  : 3\r\n' +
              '  Run state               : online\r\n' +
              '  SN                      : 48575443B7998DB4 (HWTC-B7998DB4)\r\n' +
              '  ONT IP 0 address/mask   : 10.253.6.101/32\r\n' +
              '  Description             : Widi_haryati_110152215382\r\n' +
              'MA5801(config)#'
          );
        } else if (line === 'quit') {
          socket.end();
        }
      });
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as net.AddressInfo;

    const client = new TelnetClient({ host: '127.0.0.1', port: addr.port });
    try {
      await client.connect();
      await client.login('huauser', 'huapass');
      await client.exec('config', 5000);
      const out = await client.exec('display ont info 0 1 1 3', 5000);
      const parsed = parseHuaweiOntInfoOutput(out);
      expect(parsed.parsedValid).toBe(true);
      expect(parsed.status).toBe('ONLINE');
      expect(parsed.remoteIp).toBe('10.253.6.101');
    } finally {
      client.close();
    }
  });
});

describe('MockOltDriver', () => {
  it('generates realistic ZTE & Huawei ONUs with ONLINE/LOS/DYING_GASP/OFFLINE and supports single refresh', async () => {
    const zteDriver = createOltDriver({
      id: 1,
      name: 'OLT-ANTAPANI-01 (Simulasi ZTE)',
      brand: 'zte',
      modelProfile: 'zte_c6xx',
      host: '10.10.10.1',
      syncMode: 'mock',
      snmpPort: 161,
      snmpVersion: '2c',
      telnetPort: 23
    });

    expect(zteDriver).toBeInstanceOf(MockOltDriver);
    const inv = await zteDriver.fetchInventory();
    expect(inv.protocolUsed).toBe('mock');
    expect(inv.onus.length).toBe(120);
    const statuses = new Set(inv.onus.map((o) => o.status));
    expect(statuses.has('ONLINE')).toBe(true);
    expect(statuses.has('LOS')).toBe(true);
    expect(statuses.has('DYING_GASP')).toBe(true);
    expect(statuses.has('OFFLINE')).toBe(true);

    const single = await zteDriver.fetchSingleOnu(inv.onus[0]!.onuKey);
    expect(single.onu.onuKey).toBe(inv.onus[0]!.onuKey);
  });
});
