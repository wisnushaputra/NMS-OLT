import { HistoryService } from './history-service.js';
import { OltRepository } from './olt-repository.js';
import { SyncService } from './sync-service.js';

const PRUNE_INTERVAL_MS = 24 * 60 * 60 * 1000;

export class SyncScheduler {
  private timer: NodeJS.Timeout | null = null;
  private ticking = false;
  private lastPruneMs = 0;

  private readonly workerConcurrency: number;

  constructor(
    private readonly oltRepo: OltRepository,
    private readonly syncService: SyncService,
    private readonly historyService: HistoryService,
    concurrency = 4
  ) {
    this.workerConcurrency = Math.max(1, Math.floor(concurrency));
  }

  start(tickMs = 30000): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, tickMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const olts = await this.oltRepo.listSummaries();
      const enabledOlts = olts.filter((o) => o.enabled);
      const nowMs = Date.now();
      let cursor = 0;

      const workerCount = Math.min(this.workerConcurrency, enabledOlts.length);
      const workers = Array.from({ length: workerCount }, async () => {
        while (cursor < enabledOlts.length) {
          const idx = cursor;
          cursor += 1;
          const olt = enabledOlts[idx];
          if (!olt) continue;

          try {
            const lastMs = olt.lastSyncAt ? new Date(olt.lastSyncAt).getTime() : 0;
            const due = nowMs - lastMs >= olt.pollIntervalSec * 1000;
            let syncOk = true;
            if (due) {
              const syncResult = await this.syncService.syncOltInventory(olt.id);
              syncOk = syncResult.ok;
            }
            if (
              olt.enableBgWanIp &&
              olt.syncMode !== 'snmp_only' &&
              olt.syncMode !== 'mock' &&
              (!due || syncOk)
            ) {
              await this.syncService.runWanIpBatch(olt.id, 5);
            }
          } catch (err) {
            console.error(`[Scheduler] OLT ${olt.name} error:`, (err as Error).message);
          }
        }
      });

      await Promise.all(workers);

      if (nowMs - this.lastPruneMs >= PRUNE_INTERVAL_MS) {
        await this.historyService.pruneOldHistory(30).catch((err) => {
          console.error('[Scheduler] History prune error:', (err as Error).message);
        });
        this.lastPruneMs = nowMs;
      }
    } finally {
      this.ticking = false;
    }
  }
}
