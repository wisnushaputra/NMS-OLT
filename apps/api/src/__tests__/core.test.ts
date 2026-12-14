import { afterAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../config.js';
import { createDbContext } from '../db/client.js';
import { ensureSchema } from '../db/migrate.js';
import { onus, syncLogs } from '../db/schema.js';
import { decryptSecret, encryptSecret } from '../security/crypto.js';
import { HistoryService } from '../services/history-service.js';
import { OltPriorityQueue } from '../services/olt-queue.js';
import { OltRepository } from '../services/olt-repository.js';
import { SyncService } from '../services/sync-service.js';

const dbContexts: Array<Awaited<ReturnType<typeof createDbContext>>> = [];

afterAll(async () => {
  for (const ctx of dbContexts) {
    await ctx.close();
  }
});

describe('AES-256-GCM credential crypto', () => {
  it('encrypts and decrypts secrets and rejects tampered payloads', () => {
    const secret = 'test-secret-key-at-least-32-characters-long';
    const enc = encryptSecret('passnetro-secret', secret);
    expect(enc).not.toContain('passnetro-secret');
    expect(decryptSecret(enc, secret)).toBe('passnetro-secret');

    const tampered = enc.slice(0, -2) + 'AA';
    expect(() => decryptSecret(tampered, secret)).toThrow();
    expect(() => decryptSecret(enc, 'wrong-secret')).toThrow();
  });
});

describe('OltPriorityQueue', () => {
  it('enforces max 1 active job per OLT and preempts LOW batch with HIGH Live Refresh', async () => {
    const queue = new OltPriorityQueue();
    const order: string[] = [];
    let concurrent = 0;
    let maxConcurrent = 0;

    const makeTask = (label: string, delayMs: number) => async () => {
      concurrent += 1;
      maxConcurrent = Math.max(maxConcurrent, concurrent);
      order.push(`start:${label}`);
      await new Promise((r) => setTimeout(r, delayMs));
      order.push(`end:${label}`);
      concurrent -= 1;
    };

    const p1 = queue.enqueue(1, 'LOW', makeTask('low-1', 25));
    const p2 = queue.enqueue(1, 'LOW', makeTask('low-2', 10));
    const p3 = queue.enqueue(1, 'HIGH', makeTask('high-live', 10));

    await Promise.all([p1, p2, p3]);
    expect(maxConcurrent).toBe(1);
    expect(order).toEqual([
      'start:low-1',
      'end:low-1',
      'start:high-live',
      'end:high-live',
      'start:low-2',
      'end:low-2'
    ]);
  });
});

describe('PGlite Drizzle schema & OltRepository', () => {
  it('creates schema, stores encrypted credentials, and omits secrets from summary DTO', async () => {
    const cfg = loadConfig({ pgliteDataDir: 'memory://', disableScheduler: true });
    const ctx = await createDbContext(cfg);
    dbContexts.push(ctx);
    await ensureSchema(ctx);

    const repo = new OltRepository(ctx.db, cfg.appSecret);
    const created = await repo.create({
      name: 'OLT-TEST-01',
      brand: 'zte',
      modelProfile: 'zte_c6xx',
      host: '10.10.10.1',
      syncMode: 'hybrid',
      snmpPort: 161,
      snmpVersion: '2c',
      snmpCommunity: 'passnetro',
      telnetPort: 23,
      telnetUsername: 'nocadmin',
      telnetPassword: 'super-secret-password',
      pollIntervalSec: 300,
      enableBgWanIp: true,
      enabled: true
    });

    expect(created.hasSnmpCommunity).toBe(true);
    expect(created.hasTelnetPassword).toBe(true);
    expect(JSON.stringify(created)).not.toContain('passnetro');
    expect(JSON.stringify(created)).not.toContain('super-secret-password');

    const rawRow = await repo.getRowById(created.id);
    expect(rawRow?.telnetPasswordEnc).not.toBe('super-secret-password');
    const driverCfg = repo.toDriverConfig(rawRow!);
    expect(driverCfg.telnetPassword).toBe('super-secret-password');
    expect(driverCfg.snmpCommunity).toBe('passnetro');
  });

  it('records smart optical samples, status transition durations, and prunes >30d history', async () => {
    const cfg = loadConfig({ pgliteDataDir: 'memory://', disableScheduler: true });
    const ctx = await createDbContext(cfg);
    dbContexts.push(ctx);
    await ensureSchema(ctx);

    const repo = new OltRepository(ctx.db, cfg.appSecret);
    const olt = await repo.create({
      name: 'OLT-HIST-01',
      brand: 'zte',
      modelProfile: 'zte_c6xx',
      host: '10.10.10.50',
      syncMode: 'mock',
      snmpPort: 161,
      snmpVersion: '2c',
      telnetPort: 23,
      pollIntervalSec: 300,
      enableBgWanIp: true,
      enabled: true
    });

    const [onu] = await ctx.db
      .insert(onus)
      .values({
        oltId: olt.id,
        onuKey: '1/1/1:1',
        frame: 1,
        slot: 1,
        port: 1,
        onuNumber: 1,
        name: 'Hist Customer',
        description: 'Desc',
        serialNumber: 'ZTEG00000001',
        status: 'ONLINE'
      })
      .returning();

    const history = new HistoryService(ctx.db);
    const now = new Date('2026-12-15T04:00:00Z');
    const old31d = new Date(now.getTime() - 31 * 24 * 60 * 60 * 1000);
    const recent2d = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000);
    const recent10m = new Date(recent2d.getTime() + 10 * 60 * 1000);
    const recent20m = new Date(recent2d.getTime() + 20 * 60 * 1000);

    expect(
      await history.recordOpticalSampleIfNeeded({
        onuId: onu!.id,
        oltId: olt.id,
        rxPowerDbm: -19.0,
        txPowerDbm: 2.1,
        oltRxPowerDbm: -20.5,
        now: old31d
      })
    ).toBe(true);

    expect(
      await history.recordOpticalSampleIfNeeded({
        onuId: onu!.id,
        oltId: olt.id,
        rxPowerDbm: -19.2,
        txPowerDbm: 2.1,
        oltRxPowerDbm: -20.7,
        now: recent2d
      })
    ).toBe(true);

    // Same level 10m later -> skipped
    expect(
      await history.recordOpticalSampleIfNeeded({
        onuId: onu!.id,
        oltId: olt.id,
        rxPowerDbm: -19.3,
        txPowerDbm: 2.1,
        oltRxPowerDbm: -20.8,
        now: recent10m
      })
    ).toBe(false);

    // >= 1.5 dBm jump 20m later -> recorded immediately
    expect(
      await history.recordOpticalSampleIfNeeded({
        onuId: onu!.id,
        oltId: olt.id,
        rxPowerDbm: -21.2,
        txPowerDbm: 2.1,
        oltRxPowerDbm: -22.7,
        now: recent20m
      })
    ).toBe(true);

    await history.recordStatusTransition({
      onuId: onu!.id,
      oltId: olt.id,
      previousStatus: 'ONLINE',
      newStatus: 'LOS',
      rawStatus: 'LOS',
      lastDownCause: 'LOS',
      now: old31d
    });
    await history.recordStatusTransition({
      onuId: onu!.id,
      oltId: olt.id,
      previousStatus: 'ONLINE',
      newStatus: 'LOS',
      rawStatus: 'LOS',
      lastDownCause: 'LOS',
      previousChangedAt: recent2d,
      now: recent20m
    });

    await ctx.db.insert(syncLogs).values([
      {
        oltId: olt.id,
        syncType: 'full',
        protocolUsed: 'mock',
        status: 'success',
        onuCount: 1,
        startedAt: old31d,
        finishedAt: old31d
      },
      {
        oltId: olt.id,
        syncType: 'full',
        protocolUsed: 'mock',
        status: 'success',
        onuCount: 1,
        startedAt: recent2d,
        finishedAt: recent2d
      }
    ]);

    const latestByOlt = await history.getLatestOpticalSamplesByOlt(olt.id);
    expect(latestByOlt.get(onu!.id)?.rxPowerDbm).toBe(-21.2);

    const pruned = await history.pruneOldHistory(30, now);
    expect(pruned.deletedSamples).toBe(1);
    expect(pruned.deletedEvents).toBe(1);
    expect(pruned.deletedSyncLogs).toBe(1);
  });

  it('bulk upserts ONUs via syncOltInventory cleanly', async () => {
    const cfg = loadConfig({ pgliteDataDir: 'memory://', disableScheduler: true });
    const ctx = await createDbContext(cfg);
    dbContexts.push(ctx);
    await ensureSchema(ctx);

    const repo = new OltRepository(ctx.db, cfg.appSecret);
    const olt = await repo.create({
      name: 'OLT-BULK-01',
      brand: 'zte',
      modelProfile: 'zte_c6xx',
      host: '10.10.10.60',
      syncMode: 'mock',
      snmpPort: 161,
      snmpVersion: '2c',
      telnetPort: 23,
      pollIntervalSec: 300,
      enableBgWanIp: true,
      enabled: true
    });

    const history = new HistoryService(ctx.db);
    const syncService = new SyncService(ctx.db, repo, new OltPriorityQueue(), history);
    const first = await syncService.syncOltInventory(olt.id);
    expect(first.ok).toBe(true);
    expect(first.onuCount).toBeGreaterThan(0);

    const second = await syncService.syncOltInventory(olt.id);
    expect(second.ok).toBe(true);
    expect(second.onuCount).toBe(first.onuCount);
  });
});
