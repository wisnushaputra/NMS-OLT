import { recordCommand, type OltDriver } from '@nms-olt/olt-drivers';
import type { SyncLogRecord } from '@nms-olt/shared';
import { afterEach, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../app.js';
import { onus } from '../db/schema.js';
import { HistoryService } from '../services/history-service.js';
import { OltPriorityQueue } from '../services/olt-queue.js';
import { SyncService } from '../services/sync-service.js';

let built: BuiltApp;
afterEach(() => built.close());

const logs = async (query = '') =>
  (JSON.parse((await built.app.inject({ url: `/api/sync-logs${query}` })).body) as { items: SyncLogRecord[] }).items;

it('logs the commands of each queued activity separately, also when it fails', async () => {
  built = await buildApp({ pgliteDataDir: 'memory://', disableScheduler: true });
  const olt = await built.oltRepo.create({
    name: 'OLT', brand: 'zte', modelProfile: 'zte_c3xx', host: '10.0.0.1', syncMode: 'hybrid', snmpPort: 161,
    snmpVersion: '2c', telnetPort: 23, pollIntervalSec: 300, enableBgWanIp: true, enabled: true
  });
  const rows = await built.dbCtx.db
    .insert(onus)
    .values(
      [1, 2].map((n) => ({
        oltId: olt.id, onuKey: `1/1/1:${n}`, frame: 1, slot: 1, port: 1, onuNumber: n, name: `N${n}`,
        serialNumber: `ZTEG0000000${n}`, status: 'ONLINE'
      }))
    )
    .returning();
  const driver = {
    fetchSingleOnu: async (key: string) => {
      recordCommand(`show ${key}`);
      await new Promise((r) => setTimeout(r, 5));
      recordCommand(`show 100%_${key}`);
      if (key === '1/1/1:2') throw new Error('putus');
      return { protocolUsed: 'telnet', onu: { status: 'ONLINE' } };
    }
  } as unknown as OltDriver;
  const service = new SyncService(built.dbCtx.db, built.oltRepo, new OltPriorityQueue(), new HistoryService(built.dbCtx.db), () => driver);

  // Started together, so the second one is launched from the first one's context.
  await Promise.allSettled(rows.map((r) => service.refreshSingleOnu(r.id)));

  const byStatus = Object.fromEntries((await logs()).map((l) => [l.status, l]));
  expect(byStatus.success!.commands).toEqual(['show 1/1/1:1', 'show 100%_1/1/1:1']);
  expect(byStatus.failed!.commands).toEqual(['show 1/1/1:2', 'show 100%_1/1/1:2']);
  expect(byStatus.failed!.message).toContain('putus');

  expect(await logs('?search=SHOW%201/1/1:2')).toHaveLength(1);
  expect(await logs('?search=100%25_')).toHaveLength(2);
  expect(await logs('?search=1%25_1')).toHaveLength(0);
  expect(await logs('?status=failed&syncType=single_onu')).toHaveLength(1);
  expect(await logs('?syncType=onu_restart')).toHaveLength(0);
});
