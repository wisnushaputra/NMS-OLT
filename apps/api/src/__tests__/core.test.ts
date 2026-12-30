import type { DriverOnuRecord, DriverSyncResult, OltDriver } from '@nms-olt/olt-drivers';
import { TelnetAuthError } from '@nms-olt/olt-drivers';
import { detectDuplicates, extractEffectivePppoeUsername, type OltBrand, type OnuStatus } from '@nms-olt/shared';
import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, it, vi } from 'vitest';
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

  it('prunes ONUs deleted on OLT (clearing duplicate SN), resets WAN on SN swap, and skips prune on partial scan', async () => {
    const cfg = loadConfig({ pgliteDataDir: 'memory://', disableScheduler: true });
    const ctx = await createDbContext(cfg);
    dbContexts.push(ctx);
    await ensureSchema(ctx);

    const repo = new OltRepository(ctx.db, cfg.appSecret);
    const olt = await repo.create({
      name: 'OLT-PRUNE-01',
      brand: 'zte',
      modelProfile: 'zte_c6xx',
      host: '10.10.10.61',
      syncMode: 'hybrid',
      snmpPort: 161,
      snmpVersion: '2c',
      snmpCommunity: 'passnetro',
      telnetPort: 23,
      pollIntervalSec: 300,
      enableBgWanIp: true,
      enabled: true
    });

    let nextResult: DriverSyncResult = {
      protocolUsed: 'snmp',
      warnings: [],
      onus: [
        {
          onuKey: '1/1/1:1',
          frame: 1,
          slot: 1,
          port: 1,
          onuNumber: 1,
          name: 'Customer A',
          description: 'cust-a',
          serialNumber: 'ZTEGDUPSN001',
          rxPowerDbm: -19.5,
          txPowerDbm: 2.0,
          oltRxPowerDbm: -20.5,
          remoteIp: '10.251.0.10',
          wanInterfaces: [
            {
              wanIndex: 1,
              mode: 'PPPoE',
              username: 'olduser@pass.net.id',
              password: 'pw',
              serviceName: null,
              status: 'connected',
              cvlan: 100,
              svlan: null,
              currentIp: '10.251.0.10',
              currentMask: '255.255.255.255',
              currentGateway: null,
              hostName: null,
              macAddress: null,
              ipHostId: 1
            }
          ],
          status: 'ONLINE',
          rawStatus: 'working',
          lastDownCause: null
        },
        {
          onuKey: '1/1/2:2',
          frame: 1,
          slot: 2,
          port: 2,
          onuNumber: 2,
          name: 'Customer Duplicate Old',
          description: 'cust-old',
          serialNumber: 'ZTEGDUPSN001',
          rxPowerDbm: null,
          txPowerDbm: null,
          oltRxPowerDbm: null,
          status: 'OFFLINE',
          rawStatus: 'offline',
          lastDownCause: 'LOSi'
        }
      ]
    };

    const fakeDriver: OltDriver = {
      testConnection: async () => ({
        ok: true,
        snmpOk: true,
        telnetOk: true,
        details: ['OK'],
        durationMs: 1
      }),
      fetchInventory: async () => nextResult,
      fetchSingleOnu: async (onuKey) => ({ protocolUsed: 'telnet', onu: { onuKey } }),
      fetchWanIpBatch: async () => new Map()
    };

    const syncService = new SyncService(
      ctx.db,
      repo,
      new OltPriorityQueue(),
      new HistoryService(ctx.db),
      () => fakeDriver
    );

    const checkDuplicatesCount = async () => {
      const rows = await ctx.db.select().from(onus).where(eq(onus.oltId, olt.id));
      return detectDuplicates(
        rows.map((r) => ({
          id: r.id,
          oltId: r.oltId,
          oltName: olt.name,
          oltBrand: olt.brand as OltBrand,
          onuKey: r.onuKey,
          name: r.name || null,
          description: r.description || null,
          serialNumber: r.serialNumber || null,
          pppoeUsername: extractEffectivePppoeUsername(r.wanInterfacesJson, r.description),
          remoteIp: r.remoteIp,
          rxPowerDbm: r.rxPowerDbm,
          status: r.status as OnuStatus
        }))
      );
    };

    // 1. Initial sync has 2 ONUs sharing SN ZTEGDUPSN001
    await syncService.syncOltInventory(olt.id);
    const dupBefore = await checkDuplicatesCount();
    expect(dupBefore.summary.byField.serial_number).toBe(1);

    // 2. Manual deletion of 1/1/2:2 on OLT, re-sync (even with optical Rx walk warning) -> duplicate clears!
    nextResult = {
      protocolUsed: 'snmp',
      warnings: ['SNMP optical Rx walk skipped: timeout'],
      onus: [nextResult.onus[0]!]
    };
    const syncAfterDelete = await syncService.syncOltInventory(olt.id);
    expect(syncAfterDelete.ok).toBe(true);
    expect(syncAfterDelete.message).toContain('1 ONU terhapus di OLT dibersihkan');

    const rowsAfterDelete = await ctx.db.select().from(onus).where(eq(onus.oltId, olt.id));
    expect(rowsAfterDelete).toHaveLength(1);
    expect(rowsAfterDelete[0]?.onuKey).toBe('1/1/1:1');

    const dupAfter = await checkDuplicatesCount();
    expect(dupAfter.summary.byField.serial_number).toBe(0);

    // 3. Partial scan warning (e.g. Slot skip) or empty scan must NOT prune remaining ONUs
    nextResult = {
      protocolUsed: 'telnet',
      warnings: ['Slot 0/1 skip: timeout'],
      onus: [
        {
          onuKey: '1/1/3:1',
          frame: 1,
          slot: 3,
          port: 1,
          onuNumber: 1,
          name: 'Other Slot ONU',
          description: '',
          serialNumber: 'ZTEGOTHER01',
          rxPowerDbm: -20.0,
          txPowerDbm: null,
          oltRxPowerDbm: null,
          status: 'ONLINE',
          rawStatus: 'working',
          lastDownCause: null
        }
      ]
    };
    await syncService.syncOltInventory(olt.id);
    const rowsAfterPartial = await ctx.db.select().from(onus).where(eq(onus.oltId, olt.id));
    expect(rowsAfterPartial.map((r) => r.onuKey).sort()).toEqual(['1/1/1:1', '1/1/3:1']);

    // 4. Replacing modem SN at 1/1/1:1 without explicit WAN clears old remoteIp & PPPoE credentials
    nextResult = {
      protocolUsed: 'snmp',
      warnings: [],
      onus: [
        {
          onuKey: '1/1/1:1',
          frame: 1,
          slot: 1,
          port: 1,
          onuNumber: 1,
          name: 'Customer A New Modem',
          description: 'cust-a-new',
          serialNumber: 'ZTEGNEW0002',
          rxPowerDbm: -18.2,
          txPowerDbm: null,
          oltRxPowerDbm: null,
          status: 'ONLINE',
          rawStatus: 'working',
          lastDownCause: null
        },
        nextResult.onus[0]!
      ]
    };
    await syncService.syncOltInventory(olt.id);
    const swapped = (await ctx.db.select().from(onus).where(eq(onus.oltId, olt.id))).find(
      (r) => r.onuKey === '1/1/1:1'
    );
    expect(swapped?.serialNumber).toBe('ZTEGNEW0002');
    expect(swapped?.remoteIp).toBeNull();
    expect(swapped?.wanInterfacesJson).toEqual([]);
  });

  describe('ONU that goes down', () => {
    const wan = {
      wanIndex: 1,
      mode: 'PPPoE',
      username: 'user@pass.net.id',
      password: 'pw',
      serviceName: null,
      status: 'connected',
      cvlan: 100,
      svlan: null,
      currentIp: '10.253.26.194',
      currentMask: '255.255.255.255',
      currentGateway: '10.253.0.1',
      hostName: null,
      macAddress: null,
      ipHostId: 1
    };
    const online: DriverOnuRecord = {
      onuKey: '0/1/0:105',
      frame: 0,
      slot: 1,
      port: 0,
      onuNumber: 105,
      name: 'SAKINAH',
      description: '',
      serialNumber: 'HWTC-E3454AB3',
      rxPowerDbm: -25.68,
      txPowerDbm: 2.1,
      oltRxPowerDbm: -27,
      remoteIp: wan.currentIp,
      wanInterfaces: [wan],
      status: 'ONLINE',
      rawStatus: 'online',
      lastDownCause: null
    };
    const down = { status: 'LOS' as const, rawStatus: 'offline', lastDownCause: 'LOSi' };

    async function setup() {
      const cfg = loadConfig({ pgliteDataDir: 'memory://', disableScheduler: true });
      const ctx = await createDbContext(cfg);
      dbContexts.push(ctx);
      await ensureSchema(ctx);
      const repo = new OltRepository(ctx.db, cfg.appSecret);
      const olt = await repo.create({
        name: 'OLT-DOWN',
        brand: 'huawei',
        modelProfile: 'huawei_ma5800',
        host: '10.10.10.70',
        syncMode: 'hybrid',
        snmpPort: 161,
        snmpVersion: '2c',
        telnetPort: 23,
        pollIntervalSec: 300,
        enableBgWanIp: true,
        enabled: true
      });
      const driver = {
        testConnection: vi.fn(),
        fetchInventory: vi.fn(),
        fetchSingleOnu: vi.fn(),
        fetchWanIpBatch: vi.fn()
      };
      const service = new SyncService(
        ctx.db,
        repo,
        new OltPriorityQueue(),
        new HistoryService(ctx.db),
        () => driver as unknown as OltDriver
      );
      const sync = (...items: DriverOnuRecord[]) => {
        driver.fetchInventory.mockResolvedValueOnce({ protocolUsed: 'snmp', warnings: [], onus: items });
        return service.syncOltInventory(olt.id);
      };
      const rows = () => ctx.db.select().from(onus).orderBy(onus.id);
      return { ctx, repo, olt, driver, service, sync, rows };
    }

    function expectCleared(row: typeof onus.$inferSelect | undefined) {
      expect(row).toMatchObject({
        status: 'LOS',
        rxPowerDbm: null,
        txPowerDbm: null,
        oltRxPowerDbm: null,
        remoteIp: null,
        wanIpUpdatedAt: null
      });
      // PPPoE identity stays available (duplicate detection), only live values are dropped.
      expect(row?.wanInterfacesJson).toMatchObject([
        { username: 'user@pass.net.id', currentIp: null, status: 'disconnected' }
      ]);
    }

    it('clears stale optical power and remote IP on full sync', async () => {
      const t = await setup();
      await t.sync(online);
      await t.sync({
        ...online,
        ...down,
        rxPowerDbm: null,
        txPowerDbm: null,
        oltRxPowerDbm: null,
        remoteIp: null,
        wanInterfaces: undefined
      });
      expectCleared((await t.rows())[0]);
    });

    it('ignores leftover values the OLT still reports for a down ONU', async () => {
      const t = await setup();
      await t.sync({ ...online, ...down });
      expectCleared((await t.rows())[0]);
    });

    it('keeps last optical power and IP for an ONLINE ONU when a scan misses them', async () => {
      const t = await setup();
      await t.sync(online);
      await t.sync({ ...online, rxPowerDbm: null, remoteIp: null, wanInterfaces: undefined });
      expect((await t.rows())[0]).toMatchObject({ rxPowerDbm: -25.68, remoteIp: '10.253.26.194' });
    });

    it('clears them on live refresh', async () => {
      const t = await setup();
      await t.sync(online);
      const row = (await t.rows())[0]!;
      t.driver.fetchSingleOnu.mockResolvedValue({
        protocolUsed: 'telnet',
        onu: { onuKey: online.onuKey, ...down, remoteIp: wan.currentIp }
      });
      const item = await t.service.refreshSingleOnu(row.id);
      expect(item).toMatchObject({ rxPowerDbm: null, remoteIp: null });
      expect(t.service.hasRecentLiveRefresh(t.olt.id)).toBe(true);
      expect(t.service.hasRecentLiveRefresh(t.olt.id, Date.now() + 61_000)).toBe(false);
      expectCleared((await t.rows())[0]);
    });

    it('does not write an IP from a WAN batch that finishes after the ONU went down', async () => {
      const t = await setup();
      await t.sync({ ...online, remoteIp: null, wanInterfaces: [] });
      t.driver.fetchWanIpBatch.mockImplementation(async () => {
        await t.ctx.db.update(onus).set({ status: 'LOS' });
        return new Map([[online.onuKey, { remoteIp: wan.currentIp, wanInterfaces: [wan] }]]);
      });
      await t.service.runWanIpBatch(t.olt.id, 5);
      expect((await t.rows())[0]?.remoteIp).toBeNull();
    });

    it('stops background Telnet after a rejected login until credentials change or a test succeeds', async () => {
      const t = await setup();
      await t.sync({ ...online, remoteIp: null, wanInterfaces: [] });
      const batch = t.driver.fetchWanIpBatch;
      batch.mockRejectedValue(new TelnetAuthError('Telnet authentication failed'));
      const run = () => t.service.runWanIpBatch(t.olt.id, 5);

      await run();
      await run();
      expect(batch).toHaveBeenCalledTimes(1);
      expect(await t.service.isTelnetPaused(t.olt.id)).toBe(true);
      const logs = await t.ctx.db.select().from(syncLogs).where(eq(syncLogs.status, 'failed'));
      expect(logs).toHaveLength(1);
      expect(logs[0]?.message).toMatch(/dijeda/);

      await t.repo.update(t.olt.id, { telnetPassword: 'new-password' });
      await run();
      expect(batch).toHaveBeenCalledTimes(2);

      t.driver.testConnection.mockResolvedValue({ ok: true, snmpOk: true, telnetOk: true, details: [], durationMs: 1 });
      await t.service.testConnection(t.olt.id);
      await run();
      expect(batch).toHaveBeenCalledTimes(3);
    });

    it('keeps retrying background Telnet after a non-login failure', async () => {
      const t = await setup();
      await t.sync({ ...online, remoteIp: null, wanInterfaces: [] });
      t.driver.fetchWanIpBatch.mockRejectedValue(new Error('Telnet connection timeout'));
      await t.service.runWanIpBatch(t.olt.id, 5);
      await t.service.runWanIpBatch(t.olt.id, 5);
      expect(t.driver.fetchWanIpBatch).toHaveBeenCalledTimes(2);
    });

    it('schedules light status syncs between full ones and reads optical only for recovered ONUs', async () => {
      const t = await setup();
      const second = { ...online, onuKey: '0/1/0:106', onuNumber: 106, serialNumber: 'HWTC-2' };
      const statusItem = (o: DriverOnuRecord) => ({
        ...o, name: '', description: '', serialNumber: '', rxPowerDbm: null, remoteIp: null, wanInterfaces: undefined
      });
      const wanted: string[] = [];
      const fetchStatus = vi.fn(async (needs: (k: string) => boolean) => {
        const keys = [online.onuKey, second.onuKey, '0/1/0:200'];
        wanted.push(...keys.filter(needs));
        return {
          protocolUsed: 'snmp',
          warnings: [],
          onus: [
            { ...statusItem(online), ...down },
            { ...statusItem(second), rxPowerDbm: -19 },
            { ...statusItem(online), onuKey: '0/1/0:200', onuNumber: 200 }
          ]
        };
      });
      Object.assign(t.driver, { fetchStatus });
      const inventory = { protocolUsed: 'snmp', warnings: [], onus: [online, { ...second, ...down }] };
      t.driver.fetchInventory.mockResolvedValue(inventory);
      const hour = 3_600_000;
      const run = (ms: number) => t.service.syncOltScheduled(t.olt.id, hour, ms);

      await run(Date.now()); // never synced -> full
      expect(t.driver.fetchInventory).toHaveBeenCalledTimes(1);
      const phase = ((t.olt.id * 0.618034) % 1) * hour;
      const nextSlot = (Math.floor((Date.now() + phase) / hour) + 1) * hour - phase;

      await run(nextSlot - 1);
      expect(fetchStatus).toHaveBeenCalledTimes(1);
      expect(wanted).toEqual([second.onuKey]);
      const rows = await t.rows();
      expect(rows).toHaveLength(2); // unknown ONU waits for the full sync, nothing is pruned
      expect(rows[0]).toMatchObject({ name: 'SAKINAH', serialNumber: 'HWTC-E3454AB3', status: 'LOS', rxPowerDbm: null });
      expect(rows[1]).toMatchObject({ status: 'ONLINE', rxPowerDbm: -19, serialNumber: 'HWTC-2' });

      // A failing full sync alternates with status syncs instead of blocking them.
      t.driver.fetchInventory.mockRejectedValue(new Error('timeout'));
      expect((await run(nextSlot + 1)).ok).toBe(false);
      expect((await run(nextSlot + 1)).ok).toBe(true);
      expect(fetchStatus).toHaveBeenCalledTimes(2);
      await run(nextSlot + 1);
      expect(t.driver.fetchInventory).toHaveBeenCalledTimes(3);
    });

    it('checks never-scanned ONUs before rechecking ones known to have no IP', async () => {
      const t = await setup();
      const noIp = { ...online, remoteIp: null, wanInterfaces: [] };
      await t.sync(noIp, { ...noIp, onuKey: '0/1/0:106', onuNumber: 106, serialNumber: 'HWTC-2' });
      t.driver.fetchWanIpBatch.mockImplementation(
        async (keys: string[]) => new Map(keys.map((k) => [k, { remoteIp: null, wanInterfaces: [] }]))
      );
      await t.service.runWanIpBatch(t.olt.id, 1);
      await t.service.runWanIpBatch(t.olt.id, 1);
      const asked = t.driver.fetchWanIpBatch.mock.calls.flatMap((c) => c[0] as string[]);
      expect(asked.sort()).toEqual(['0/1/0:105', '0/1/0:106']);

      // Both are known to have no IP now: leave the OLT alone until the hourly recheck.
      await t.service.runWanIpBatch(t.olt.id, 5);
      expect(t.driver.fetchWanIpBatch).toHaveBeenCalledTimes(2);
      await t.ctx.db.update(onus).set({ wanIpUpdatedAt: new Date(Date.now() - 61 * 60_000) });
      await t.service.runWanIpBatch(t.olt.id, 5);
      expect(t.driver.fetchWanIpBatch).toHaveBeenCalledTimes(3);
    });
  });
});
