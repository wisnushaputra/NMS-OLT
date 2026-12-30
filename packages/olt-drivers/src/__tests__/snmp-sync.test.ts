import dgram from 'node:dgram';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HuaweiDriver } from '../drivers/huawei-driver.js';
import { ZteDriver } from '../drivers/zte-driver.js';
import { HUAWEI_GPON_OIDS } from '../parsers/huawei-parser.js';
import { ZTE_C3XX_OIDS } from '../parsers/zte-parser.js';
import { SnmpClient, type SnmpVarbind } from '../snmp/snmp-client.js';
import type { OltDriverConfig } from '../types.js';

const baseConfig: OltDriverConfig = {
  id: 1,
  name: 'OLT-TEST',
  brand: 'huawei',
  modelProfile: 'huawei_ma5800',
  host: '127.0.0.1',
  syncMode: 'hybrid',
  snmpPort: 161,
  snmpVersion: '2c',
  snmpCommunity: 'public',
  telnetPort: 23
};
const huawei = () => new HuaweiDriver(baseConfig);
const zte = () => new ZteDriver({ ...baseConfig, brand: 'zte', modelProfile: 'zte_c3xx' });

const IDX = '4194312192.1';
const huaweiRows: Record<string, SnmpVarbind['value']> = {
  [HUAWEI_GPON_OIDS.ontSerial]: Buffer.from('48575443E3454AB3', 'hex'),
  [HUAWEI_GPON_OIDS.ontDescription]: Buffer.from('CUSTOMER'),
  [HUAWEI_GPON_OIDS.ontRunStatus]: 1
};
const zteRows: Record<string, SnmpVarbind['value']> = {
  [ZTE_C3XX_OIDS.onuName]: Buffer.from('CUSTOMER'),
  [ZTE_C3XX_OIDS.onuPhaseState]: 3
};

/** Replaces the network walk; returns the highest number of walks in flight at once. */
function stubWalk(rows: Record<string, SnmpVarbind['value']>, failing: string[] = []) {
  const stats = { active: 0, max: 0 };
  vi.spyOn(SnmpClient.prototype, 'getNext').mockResolvedValue([]);
  vi.spyOn(SnmpClient.prototype, 'subtreeWalk').mockImplementation(async (oid) => {
    stats.active += 1;
    stats.max = Math.max(stats.max, stats.active);
    await new Promise((r) => setTimeout(r, 2));
    stats.active -= 1;
    if (failing.includes(oid)) throw new Error('Request timed out');
    const value = rows[oid];
    return value === undefined ? [] : [{ oid: `${oid}.${IDX}`, value }];
  });
  return stats;
}

afterEach(() => vi.restoreAllMocks());

describe('SNMP inventory sync', () => {
  it.each([
    ['huawei', huawei, huaweiRows],
    ['zte', zte, zteRows]
  ] as const)('%s: runs walks one at a time so weak OLT agents do not drop requests', async (_n, make, rows) => {
    const stats = stubWalk(rows);
    const result = await make().fetchInventory();
    expect(result.onus[0]?.status).toBe('ONLINE');
    expect(result.warnings).toEqual([]);
    expect(stats.max).toBe(1);
  });

  it.each([
    ['huawei', huawei, huaweiRows, HUAWEI_GPON_OIDS.ontRunStatus],
    ['zte', zte, zteRows, ZTE_C3XX_OIDS.onuPhaseState]
  ] as const)('%s: fails instead of reporting every ONU OFFLINE when status is unreadable', async (_n, make, rows, oid) => {
    stubWalk(rows, [oid]);
    await expect(make().fetchInventory()).rejects.toThrow(/status/i);
    vi.restoreAllMocks();
    stubWalk({ ...rows, [oid]: undefined as never });
    await expect(make().fetchInventory()).rejects.toThrow(/status/i);
  });

  it('huawei: warns and leaves the name blank when descriptions are unreadable', async () => {
    stubWalk(huaweiRows, [HUAWEI_GPON_OIDS.ontDescription]);
    const result = await huawei().fetchInventory();
    expect(result.onus[0]?.name).toBe('');
    expect(result.warnings.join()).toMatch(/description/i);
  });
});

describe('light status sync', () => {
  it.each([
    ['huawei', huawei, HUAWEI_GPON_OIDS.ontRunStatus, HUAWEI_GPON_OIDS.ontLastDownCause, 2, 1, -2000, ''],
    ['zte', zte, ZTE_C3XX_OIDS.onuPhaseState, ZTE_C3XX_OIDS.onuLastDownCause, 1, 3, 5000, '.1']
  ] as const)('%s: reads two tables and the optical level of requested ONUs only', async (_n, make, statusOid, causeOid, los, up, rx, suffix) => {
    const walk = vi.spyOn(SnmpClient.prototype, 'subtreeWalk').mockImplementation(async (oid) =>
      [1, 2, 3].map((n) => ({
        oid: `${oid}.268501248.${n}`,
        value: oid === statusOid ? (n === 1 ? los : up) : n === 1 ? 2 : 0
      }))
    );
    const get = vi
      .spyOn(SnmpClient.prototype, 'get')
      .mockImplementation(async (oids) =>
        oids.filter((oid) => oid.endsWith(`.268501248.3${suffix}`)).map((oid) => ({ oid, value: rx }))
      );
    vi.spyOn(SnmpClient.prototype, 'getNext').mockImplementation(async ([oid]) => [
      { oid: `${oid}.268501248.1${suffix}`, value: rx }
    ]);
    const { onus } = await make().fetchStatus((key) => key.endsWith(':1') || key.endsWith(':3'));
    expect(walk.mock.calls.map((c) => c[0])).toEqual([statusOid, causeOid]);
    expect(onus.map((o) => [o.status, o.rxPowerDbm, o.name])).toEqual([
      ['LOS', null, ''],
      ['ONLINE', null, ''],
      ['ONLINE', -20, '']
    ]);
    expect(get).toHaveBeenCalledTimes(1);

    walk.mockImplementation(async (oid) => {
      if (oid === causeOid) throw new Error('Request timed out');
      return [{ oid: `${oid}.268501248.1`, value: los }];
    });
    await expect(make().fetchStatus(() => false)).rejects.toThrow(/timed out/);
  });
});

describe('ZTE optical read', () => {
  const onu = (n: number) => `268501248.${n}`;
  /** ONUs 1..count, every third one offline (phase state 6). */
  function stubZte(count: number, onGet: (oids: string[], call: number) => void = () => undefined) {
    vi.spyOn(SnmpClient.prototype, 'subtreeWalk').mockImplementation(async (oid) => {
      const make = (value: (n: number) => SnmpVarbind['value']) =>
        Array.from({ length: count }, (_, i) => ({ oid: `${oid}.${onu(i + 1)}`, value: value(i + 1) }));
      if (oid === ZTE_C3XX_OIDS.onuName) return make((n) => Buffer.from(`C${n}`));
      if (oid === ZTE_C3XX_OIDS.onuPhaseState) return make((n) => (n % 3 === 0 ? 6 : 3));
      return [];
    });
    const stats = { active: 0, max: 0, calls: 0, asked: [] as string[] };
    vi.spyOn(SnmpClient.prototype, 'getNext').mockImplementation(async ([oid]) => [
      { oid: `${oid}.${onu(1)}.1`, value: 5000 }
    ]);
    vi.spyOn(SnmpClient.prototype, 'get').mockImplementation(async (oids) => {
      stats.calls += 1;
      const call = stats.calls;
      stats.active += 1;
      stats.max = Math.max(stats.max, stats.active);
      await new Promise((r) => setTimeout(r, 2));
      stats.active -= 1;
      onGet(oids, call);
      stats.asked.push(...oids);
      return oids.map((oid) => ({ oid, value: 5000 }));
    });
    return stats;
  }

  it('reads only ONLINE ONUs, with bounded parallelism', async () => {
    const stats = stubZte(90);
    const { onus, warnings } = await zte().fetchInventory();
    expect(warnings).toEqual([]);
    expect(stats.asked).toHaveLength(60);
    expect(stats.max).toBe(4);
    for (const o of onus) expect(o.rxPowerDbm).toBe(o.status === 'ONLINE' ? -20 : null);
  });

  it('leaves optical empty when the OLT has no optical table', async () => {
    const stats = stubZte(3);
    vi.spyOn(SnmpClient.prototype, 'getNext').mockResolvedValue([{ oid: '1.3.6.1.9.9', value: 1 }]);
    const { onus, warnings } = await zte().fetchInventory();
    expect(onus.every((o) => o.rxPowerDbm === null)).toBe(true);
    expect(warnings).toEqual([]);
    expect(stats.calls).toBe(0);
  });

  it('keeps what was read and stops asking after a request fails', async () => {
    const stats = stubZte(300, (_oids, call) => {
      if (call === 6) throw new Error('Request timed out');
    });
    const { onus, warnings } = await zte().fetchInventory();
    expect(onus.some((o) => o.rxPowerDbm === -20)).toBe(true);
    expect(stats.calls).toBeLessThan(12);
    // This prefix keeps SyncService treating the inventory itself as complete.
    expect(warnings).toEqual([expect.stringMatching(/^SNMP optical Rx walk skipped: .*timed out/)]);
  });
});

describe('SnmpClient', () => {
  async function withUdp(onMsg: (s: dgram.Socket, r: dgram.RemoteInfo) => void) {
    const sock = dgram.createSocket('udp4');
    sock.on('message', (_m, r) => onMsg(sock, r));
    await new Promise<void>((resolve) => sock.bind(0, '127.0.0.1', resolve));
    return sock;
  }

  it('survives several lost packets and malformed replies without crashing', async () => {
    let attempts = 0;
    const sock = await withUdp((s, r) => {
      attempts += 1;
      s.send(Buffer.from('garbage'), r.port, r.address);
    });
    const client = new SnmpClient({
      host: '127.0.0.1',
      port: sock.address().port,
      community: 'public',
      timeoutMs: 30
    });
    try {
      await expect(client.subtreeWalk('1.3.6.1')).rejects.toThrow(/timed out/i);
      expect(attempts).toBe(4);
    } finally {
      client.close();
      sock.close();
    }
  });
});
