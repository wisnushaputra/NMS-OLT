import { createOltDriver, traceCommands, type OltDriver, type OltDriverConfig } from '@nms-olt/olt-drivers';
import type { OltBrand, OnuStatus, UnconfiguredOnuResponse } from '@nms-olt/shared';
import { and, asc, desc, eq, inArray, notInArray, sql } from 'drizzle-orm';
import type { AppDb } from '../db/client.js';
import { olts, onus, unconfiguredOnus, unconfiguredScans } from '../db/schema.js';
import type { OltPriorityQueue, QueuePriority } from './olt-queue.js';
import type { OltRepository } from './olt-repository.js';
import type { SyncService } from './sync-service.js';

const MANUAL_SCAN_CONCURRENCY = 4;

/** Huawei OLTs print `HWTC-12345678`, ZTE ones `HWTC12345678` for the same modem. */
const normalizeSn = (sn: string) => sn.replace(/-/g, '').toUpperCase();

export class UnconfiguredService {
  private readonly activeScans = new Map<number, Promise<void>>();

  constructor(
    private readonly db: AppDb,
    private readonly oltRepo: OltRepository,
    private readonly queue: OltPriorityQueue,
    private readonly syncService: SyncService,
    private readonly driverFactory: (cfg: OltDriverConfig) => OltDriver = createOltDriver
  ) {}

  /** Scans one OLT. Failures are stored for display and keep the previous list. */
  scanOlt(oltId: number, priority: QueuePriority = 'LOW'): Promise<void> {
    const running = this.activeScans.get(oltId);
    if (running) return running;
    const scan = this.runScan(oltId, priority).finally(() => this.activeScans.delete(oltId));
    this.activeScans.set(oltId, scan);
    return scan;
  }

  /** Operator-triggered scan of one OLT, or of every enabled one. */
  async scanNow(oltId?: number): Promise<void> {
    const targets = oltId
      ? [oltId]
      : (await this.oltRepo.listSummaries()).filter((o) => o.enabled).map((o) => o.id);
    const worker = async () => {
      for (let id = targets.shift(); id !== undefined; id = targets.shift()) {
        await this.scanOlt(id, 'HIGH');
      }
    };
    await Promise.all(Array.from({ length: MANUAL_SCAN_CONCURRENCY }, worker));
  }

  private async runScan(oltId: number, priority: QueuePriority): Promise<void> {
    const row = await this.oltRepo.getRowById(oltId);
    if (!row || row.syncMode === 'snmp_only') return;
    // The scheduler must not keep retrying credentials the OLT rejected; an operator may.
    if (priority === 'LOW' && (await this.syncService.isTelnetPaused(oltId))) return;

    const startedAt = new Date();
    const commands: string[] = [];
    const activity = {
      oltId,
      syncType: 'unconfigured_scan' as const,
      protocolUsed: row.syncMode === 'mock' ? 'mock' : 'telnet',
      commands,
      startedAt
    };
    try {
      const driver = this.driverFactory(this.oltRepo.toDriverConfig(row));
      if (!driver.fetchUnconfiguredOnus) return;
      const found = await this.queue.enqueue(oltId, priority, () =>
        traceCommands(commands, () => driver.fetchUnconfiguredOnus!())
      );
      const now = new Date();
      const bySn = new Map(found.map((f) => [f.serialNumber, f]));

      await this.db
        .delete(unconfiguredOnus)
        .where(
          and(
            eq(unconfiguredOnus.oltId, oltId),
            bySn.size > 0 ? notInArray(unconfiguredOnus.serialNumber, [...bySn.keys()]) : undefined
          )
        );
      if (bySn.size > 0) {
        await this.db
          .insert(unconfiguredOnus)
          .values(
            Array.from(bySn.values(), (f) => ({
              oltId,
              ponKey: `${f.frame}/${f.slot}/${f.port}`,
              serialNumber: f.serialNumber,
              model: f.model,
              firstSeenAt: now,
              lastSeenAt: now
            }))
          )
          .onConflictDoUpdate({
            target: [unconfiguredOnus.oltId, unconfiguredOnus.serialNumber],
            set: {
              ponKey: sql`excluded.pon_key`,
              model: sql`excluded.model`,
              lastSeenAt: sql`excluded.last_seen_at`
            }
          });
      }
      await this.saveScan(oltId, { scannedAt: now, error: null });
      await this.syncService.logActivity({
        ...activity,
        onuCount: bySn.size,
        message: `${bySn.size} modem belum terkonfigurasi ditemukan.`
      });
    } catch (err) {
      const error = this.syncService.noteTelnetError(row, err);
      await this.saveScan(oltId, { error });
      await this.syncService.logActivity({ ...activity, failed: true, message: error });
    }
  }

  private async saveScan(
    oltId: number,
    values: { scannedAt?: Date; error: string | null }
  ): Promise<void> {
    await this.db
      .insert(unconfiguredScans)
      .values({ oltId, ...values })
      .onConflictDoUpdate({ target: unconfiguredScans.oltId, set: values });
  }

  async list(): Promise<UnconfiguredOnuResponse> {
    const [rows, scanRows] = await Promise.all([
      this.db
        .select({ modem: unconfiguredOnus, oltName: olts.name, oltBrand: olts.brand })
        .from(unconfiguredOnus)
        .innerJoin(olts, eq(unconfiguredOnus.oltId, olts.id))
        .orderBy(desc(unconfiguredOnus.firstSeenAt), asc(unconfiguredOnus.id)),
      this.db
        .select({
          oltId: olts.id,
          oltName: olts.name,
          syncMode: olts.syncMode,
          scannedAt: unconfiguredScans.scannedAt,
          error: unconfiguredScans.error
        })
        .from(olts)
        .leftJoin(unconfiguredScans, eq(unconfiguredScans.oltId, olts.id))
        .where(eq(olts.enabled, true))
        .orderBy(asc(olts.name))
    ]);

    const serials = [...new Set(rows.map((r) => normalizeSn(r.modem.serialNumber)))];
    const registered =
      serials.length === 0
        ? []
        : await this.db
            .select({
              serialNumber: onus.serialNumber,
              oltId: onus.oltId,
              oltName: olts.name,
              onuKey: onus.onuKey,
              name: onus.name,
              status: onus.status
            })
            .from(onus)
            .innerJoin(olts, eq(onus.oltId, olts.id))
            .where(inArray(sql`UPPER(REPLACE(${onus.serialNumber}, '-', ''))`, serials));

    return {
      items: rows.map(({ modem, oltName, oltBrand }) => ({
        id: modem.id,
        oltId: modem.oltId,
        oltName,
        oltBrand: oltBrand as OltBrand,
        ponKey: modem.ponKey,
        serialNumber: modem.serialNumber,
        model: modem.model,
        firstSeenAt: modem.firstSeenAt.toISOString(),
        lastSeenAt: modem.lastSeenAt.toISOString(),
        registeredAt: registered
          .filter((r) => normalizeSn(r.serialNumber) === normalizeSn(modem.serialNumber))
          .map(({ serialNumber: _sn, status, ...rest }) => ({ ...rest, status: status as OnuStatus }))
      })),
      scans: scanRows.map(({ syncMode, scannedAt, ...rest }) => ({
        ...rest,
        supported: syncMode !== 'snmp_only',
        scannedAt: scannedAt ? scannedAt.toISOString() : null
      }))
    };
  }
}
