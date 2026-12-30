import type { OnuListResponse } from '@nms-olt/shared';
import { afterEach, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../app.js';
import { onus } from '../db/schema.js';

let built: BuiltApp;
afterEach(() => built.close());

it('lists ONUs in port order, not alphabetically', async () => {
  built = await buildApp({ pgliteDataDir: 'memory://', disableScheduler: true });
  const olt = await built.oltRepo.create({
    name: 'OLT', brand: 'huawei', modelProfile: 'huawei_ma5800', host: '10.0.0.1', syncMode: 'mock',
    snmpPort: 161, snmpVersion: '2c', telnetPort: 23, pollIntervalSec: 300, enableBgWanIp: true, enabled: true
  });
  await built.dbCtx.db.insert(onus).values(
    [[0, 10], [0, 2], [10, 1], [2, 1]].map(([port, onuNumber]) => ({
      oltId: olt.id, onuKey: `0/1/${port}:${onuNumber}`, frame: 0, slot: 1, port: port!, onuNumber: onuNumber!,
      name: 'x', serialNumber: `SN${port}-${onuNumber}`, status: 'ONLINE' as const
    }))
  );
  const list = async (qs: string) =>
    (JSON.parse((await built.app.inject({ url: `/api/onus${qs}` })).body) as OnuListResponse).items.map((i) => i.onuKey);
  const expected = ['0/1/0:2', '0/1/0:10', '0/1/2:1', '0/1/10:1'];
  expect(await list('')).toEqual(expected);
  expect(await list('?sortDir=desc')).toEqual([...expected].reverse());
});
