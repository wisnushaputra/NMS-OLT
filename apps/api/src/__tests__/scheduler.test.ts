import { describe, expect, it, vi } from 'vitest';
import type { HistoryService } from '../services/history-service.js';
import type { OltRepository } from '../services/olt-repository.js';
import { SyncScheduler } from '../services/scheduler.js';
import type { SyncService } from '../services/sync-service.js';

async function tick(opts: { live: boolean; lastSyncAgoSec: number; syncMode?: string }) {
  const sync = {
    hasRecentLiveRefresh: () => opts.live,
    syncOltScheduled: vi.fn().mockResolvedValue({ ok: true }),
    runWanIpBatch: vi.fn().mockResolvedValue(0)
  };
  const olt = {
    id: 1,
    name: 'OLT',
    enabled: true,
    syncMode: opts.syncMode ?? 'hybrid',
    enableBgWanIp: true,
    pollIntervalSec: 300,
    lastSyncAt: new Date(Date.now() - opts.lastSyncAgoSec * 1000).toISOString()
  };
  await new SyncScheduler(
    { listSummaries: async () => [olt] } as unknown as OltRepository,
    sync as unknown as SyncService,
    { pruneOldHistory: async () => undefined } as unknown as HistoryService
  ).tick();
  return { full: sync.syncOltScheduled.mock.calls.length, wan: sync.runWanIpBatch.mock.calls.length };
}

describe('SyncScheduler', () => {
  it('leaves an OLT alone while someone is using Cek Live on it', async () => {
    expect(await tick({ live: true, lastSyncAgoSec: 310 })).toEqual({ full: 0, wan: 0 });
    expect(await tick({ live: false, lastSyncAgoSec: 310 })).toEqual({ full: 1, wan: 0 });
  });

  it('never uses Telnet on its own', async () => {
    expect(await tick({ live: false, lastSyncAgoSec: 30 })).toEqual({ full: 0, wan: 0 });
    expect(await tick({ live: false, lastSyncAgoSec: 9999, syncMode: 'telnet_only' })).toEqual({ full: 0, wan: 0 });
  });

  it('does not postpone a sync beyond twice the poll interval', async () => {
    expect((await tick({ live: true, lastSyncAgoSec: 610 })).full).toBe(1);
  });

  it('keeps syncing other OLTs while one is stuck, without exceeding the concurrency', async () => {
    const calls: number[] = [];
    let release = () => {};
    const stuck = new Promise<void>((r) => (release = r));
    let active = 0;
    let max = 0;
    const olts = [1, 2, 3].map((id) => ({
      id,
      name: `OLT-${id}`,
      enabled: true,
      syncMode: 'snmp_only',
      pollIntervalSec: 300,
      lastSyncAt: null
    }));
    const scheduler = new SyncScheduler(
      { listSummaries: async () => olts } as unknown as OltRepository,
      {
        hasRecentLiveRefresh: () => false,
        syncOltScheduled: async (id: number) => {
          calls.push(id);
          max = Math.max(max, ++active);
          await (id === 1 ? stuck : new Promise((r) => setTimeout(r, 2)));
          active -= 1;
          return { ok: true };
        }
      } as unknown as SyncService,
      { pruneOldHistory: async () => undefined } as unknown as HistoryService,
      2
    );
    const first = scheduler.tick();
    await new Promise((r) => setTimeout(r, 30));
    await scheduler.tick();
    expect(calls).toEqual([1, 2, 3, 2, 3]);
    expect(max).toBe(2);
    release();
    await first;
  });
});
