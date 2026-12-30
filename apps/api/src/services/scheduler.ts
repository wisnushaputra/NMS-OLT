import type { OltSummary } from '@nms-olt/shared';
import { HistoryService } from './history-service.js';
import { OltRepository } from './olt-repository.js';
import { SyncService } from './sync-service.js';

const PRUNE_INTERVAL_MS = 24 * 60 * 60 * 1000;

/**
 * Unattended work is SNMP only. Telnet logins take up the OLT's few sessions and slow down
 * operators' own logins, so they only happen when someone presses a button.
 */
export class SyncScheduler {
  private timer: NodeJS.Timeout | null = null;
  private lastPruneMs = 0;
  /** OLTs queued or running, so a slow OLT only delays itself and never the next tick. */
  private readonly busy = new Set<number>();
  private readonly waiting: Array<() => void> = [];
  private freeWorkers: number;

  constructor(
    private readonly oltRepo: OltRepository,
    private readonly syncService: SyncService,
    private readonly historyService: HistoryService,
    concurrency = 4,
    private readonly fullSyncIntervalMs = 15 * 60 * 1000
  ) {
    this.freeWorkers = Math.max(1, Math.floor(concurrency));
  }

  start(tickMs = 30000): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.tick().catch((err) => {
        console.error('[Scheduler] Tick error:', (err as Error).message);
      });
    }, tickMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** Resolves when the OLTs picked up by this tick are done; ticks may overlap. */
  async tick(): Promise<void> {
    const lastSyncMs = (olt: OltSummary) =>
      olt.lastSyncAt ? new Date(olt.lastSyncAt).getTime() : 0;
    const olts = (await this.oltRepo.listSummaries())
      .filter((olt) => olt.enabled && olt.syncMode !== 'telnet_only' && !this.busy.has(olt.id))
      .sort((a, b) => lastSyncMs(a) - lastSyncMs(b));

    await Promise.all(
      olts.map(async (olt) => {
        this.busy.add(olt.id);
        await this.acquireWorker();
        try {
          await this.processOlt(olt, lastSyncMs(olt));
        } catch (err) {
          console.error(`[Scheduler] OLT ${olt.name} error:`, (err as Error).message);
        } finally {
          this.releaseWorker();
          this.busy.delete(olt.id);
        }
      })
    );

    const nowMs = Date.now();
    if (nowMs - this.lastPruneMs >= PRUNE_INTERVAL_MS) {
      this.lastPruneMs = nowMs;
      await this.historyService.pruneOldHistory(30).catch((err) => {
        console.error('[Scheduler] History prune error:', (err as Error).message);
      });
    }
  }

  private async processOlt(olt: OltSummary, lastMs: number): Promise<void> {
    const sinceLastMs = Date.now() - lastMs;
    const intervalMs = olt.pollIntervalSec * 1000;
    // Give way to an operator using Cek Live, but never skip more than one full interval.
    if (sinceLastMs < 2 * intervalMs && this.syncService.hasRecentLiveRefresh(olt.id)) return;

    if (sinceLastMs >= intervalMs) {
      await this.syncService.syncOltScheduled(olt.id, this.fullSyncIntervalMs);
    }
  }

  private async acquireWorker(): Promise<void> {
    if (this.freeWorkers > 0) {
      this.freeWorkers -= 1;
      return;
    }
    await new Promise<void>((resolve) => this.waiting.push(resolve));
  }

  private releaseWorker(): void {
    const next = this.waiting.shift();
    if (next) next();
    else this.freeWorkers += 1;
  }
}
