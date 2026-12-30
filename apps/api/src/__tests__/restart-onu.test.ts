import type { SyncLogRecord } from '@nms-olt/shared';
import { afterEach, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../app.js';
import { onus } from '../db/schema.js';

let built: BuiltApp;
afterEach(() => built.close());

async function setup(status: 'ONLINE' | 'LOS' = 'ONLINE', syncMode: 'mock' | 'snmp_only' = 'mock') {
  built = await buildApp({ pgliteDataDir: 'memory://', disableScheduler: true });
  const olt = await built.oltRepo.create({
    name: 'OLT', brand: 'zte', modelProfile: 'zte_c3xx', host: '10.0.0.1', syncMode, snmpPort: 161,
    snmpVersion: '2c', telnetPort: 23, pollIntervalSec: 300, enableBgWanIp: true, enabled: true
  });
  const [onu] = await built.dbCtx.db
    .insert(onus)
    .values({
      oltId: olt.id, onuKey: '1/1/1:1', frame: 1, slot: 1, port: 1, onuNumber: 1, name: 'BUDI',
      serialNumber: 'ZTEG00000001', status
    })
    .returning();
  return (payload: object = { onuKey: '1/1/1:1' }, headers: Record<string, string> = {}) =>
    built.app.inject({ method: 'POST', url: `/api/onus/${onu!.id}/restart`, payload, headers });
}

it('restarts once, records who was restarted, and blocks an immediate repeat', async () => {
  const restart = await setup();
  expect((await restart()).statusCode).toBe(200);
  expect((await restart()).statusCode).toBe(409);
  const logs = JSON.parse((await built.app.inject({ url: '/api/sync-logs' })).body) as { items: SyncLogRecord[] };
  expect(logs.items).toHaveLength(1);
  expect(logs.items[0]).toMatchObject({ syncType: 'onu_restart', status: 'success' });
  expect(logs.items[0]!.message).toContain('BUDI');
});

it('refuses other websites, a different confirmed ONU, and a missing confirmation', async () => {
  const restart = await setup();
  const key = { onuKey: '1/1/1:1' };
  expect((await restart(key, { host: 'nms.lan', origin: 'https://evil.example' })).statusCode).toBe(403);
  expect((await restart({ onuKey: '1/1/1:2' })).statusCode).toBe(409);
  expect((await restart({})).statusCode).toBe(400);
  expect((await restart(key, { host: 'nms.lan', origin: 'http://nms.lan' })).statusCode).toBe(200);
});

it('refuses modems that are down', async () => {
  expect((await (await setup('LOS'))()).statusCode).toBe(409);
});

it('refuses OLTs without Telnet', async () => {
  expect((await (await setup('ONLINE', 'snmp_only'))()).statusCode).toBe(409);
});
