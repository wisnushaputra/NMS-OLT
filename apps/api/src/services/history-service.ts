import {
  shouldRecordOpticalSample,
  summarizeOnuHistory,
  type OnuHistoryResponse,
  type OnuOpticalSampleRecord,
  type OnuStatus,
  type OnuStatusEventRecord
} from '@nms-olt/shared';
import { and, asc, desc, eq, gte, lt } from 'drizzle-orm';
import type { AppDb } from '../db/client.js';
import { onuOpticalSamples, onus, onuStatusEvents, syncLogs } from '../db/schema.js';

export interface OpticalSampleInsert {
  onuId: number;
  oltId: number;
  rxPowerDbm: number;
  txPowerDbm: number | null;
  oltRxPowerDbm: number | null;
  recordedAt: Date;
}

export interface StatusEventInsert {
  onuId: number;
  oltId: number;
  previousStatus: OnuStatus;
  newStatus: OnuStatus;
  rawStatus: string | null;
  lastDownCause: string | null;
  durationSec: number | null;
  occurredAt: Date;
}

export class HistoryService {
  constructor(private readonly db: AppDb) {}

  async getLatestOpticalSamplesByOlt(
    oltId: number
  ): Promise<Map<number, { rxPowerDbm: number; recordedAt: Date }>> {
    const rows = await this.db
      .selectDistinctOn([onuOpticalSamples.onuId], {
        onuId: onuOpticalSamples.onuId,
        rxPowerDbm: onuOpticalSamples.rxPowerDbm,
        recordedAt: onuOpticalSamples.recordedAt
      })
      .from(onuOpticalSamples)
      .where(eq(onuOpticalSamples.oltId, oltId))
      .orderBy(
        asc(onuOpticalSamples.onuId),
        desc(onuOpticalSamples.recordedAt),
        desc(onuOpticalSamples.id)
      );

    return new Map(
      rows.map((row) => [
        row.onuId,
        {
          rxPowerDbm: row.rxPowerDbm,
          recordedAt: row.recordedAt
        }
      ])
    );
  }

  async getLatestStatusEventTime(onuId: number): Promise<Date | null> {
    const [latest] = await this.db
      .select({ occurredAt: onuStatusEvents.occurredAt })
      .from(onuStatusEvents)
      .where(eq(onuStatusEvents.onuId, onuId))
      .orderBy(desc(onuStatusEvents.occurredAt), desc(onuStatusEvents.id))
      .limit(1);
    return latest?.occurredAt ?? null;
  }

  async getLatestOpticalSample(
    onuId: number
  ): Promise<{ rxPowerDbm: number; recordedAt: Date } | null> {
    const [latest] = await this.db
      .select({
        rxPowerDbm: onuOpticalSamples.rxPowerDbm,
        recordedAt: onuOpticalSamples.recordedAt
      })
      .from(onuOpticalSamples)
      .where(eq(onuOpticalSamples.onuId, onuId))
      .orderBy(desc(onuOpticalSamples.recordedAt), desc(onuOpticalSamples.id))
      .limit(1);
    return latest ?? null;
  }

  async recordOpticalSampleIfNeeded(input: {
    onuId: number;
    oltId: number;
    rxPowerDbm: number | null | undefined;
    txPowerDbm: number | null | undefined;
    oltRxPowerDbm: number | null | undefined;
    now: Date;
    force?: boolean;
    lastSample?: { rxPowerDbm: number; recordedAt: Date } | null;
  }): Promise<boolean> {
    if (input.rxPowerDbm === null || input.rxPowerDbm === undefined) return false;
    const latest =
      input.lastSample !== undefined
        ? input.lastSample
        : await this.getLatestOpticalSample(input.onuId);

    const record = shouldRecordOpticalSample({
      rxPowerDbm: input.rxPowerDbm,
      lastSampleRx: latest?.rxPowerDbm ?? null,
      lastSampleAt: latest?.recordedAt ?? null,
      now: input.now,
      force: input.force
    });
    if (!record) return false;

    await this.db.insert(onuOpticalSamples).values({
      onuId: input.onuId,
      oltId: input.oltId,
      rxPowerDbm: input.rxPowerDbm,
      txPowerDbm: input.txPowerDbm ?? null,
      oltRxPowerDbm: input.oltRxPowerDbm ?? null,
      recordedAt: input.now
    });
    return true;
  }

  async recordStatusTransition(input: {
    onuId: number;
    oltId: number;
    previousStatus: OnuStatus;
    newStatus: OnuStatus;
    rawStatus: string | null;
    lastDownCause: string | null;
    previousChangedAt?: Date | null;
    now: Date;
  }): Promise<boolean> {
    if (input.previousStatus === input.newStatus) return false;

    const prevTime =
      input.previousChangedAt ?? (await this.getLatestStatusEventTime(input.onuId));
    const durationSec =
      prevTime && input.now.getTime() >= prevTime.getTime()
        ? Math.round((input.now.getTime() - prevTime.getTime()) / 1000)
        : null;

    await this.db.insert(onuStatusEvents).values({
      onuId: input.onuId,
      oltId: input.oltId,
      previousStatus: input.previousStatus,
      newStatus: input.newStatus,
      rawStatus: input.rawStatus,
      lastDownCause: input.lastDownCause,
      durationSec,
      occurredAt: input.now
    });
    return true;
  }

  async insertBatch(
    samples: OpticalSampleInsert[],
    events: StatusEventInsert[]
  ): Promise<void> {
    const chunkSize = 200;
    for (let i = 0; i < samples.length; i += chunkSize) {
      await this.db.insert(onuOpticalSamples).values(samples.slice(i, i + chunkSize));
    }
    for (let i = 0; i < events.length; i += chunkSize) {
      await this.db.insert(onuStatusEvents).values(events.slice(i, i + chunkSize));
    }
  }

  async getOnuHistory(onuId: number, days: 7 | 14 | 30): Promise<OnuHistoryResponse | null> {
    const [onuRow] = await this.db
      .select({ id: onus.id })
      .from(onus)
      .where(eq(onus.id, onuId))
      .limit(1);

    if (!onuRow) return null;

    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    const [sampleRows, eventRows] = await Promise.all([
      this.db
        .select()
        .from(onuOpticalSamples)
        .where(
          and(
            eq(onuOpticalSamples.onuId, onuId),
            gte(onuOpticalSamples.recordedAt, since)
          )
        )
        .orderBy(asc(onuOpticalSamples.recordedAt), asc(onuOpticalSamples.id)),
      this.db
        .select()
        .from(onuStatusEvents)
        .where(
          and(
            eq(onuStatusEvents.onuId, onuId),
            gte(onuStatusEvents.occurredAt, since)
          )
        )
        .orderBy(desc(onuStatusEvents.occurredAt), desc(onuStatusEvents.id))
    ]);

    const opticalSamples: OnuOpticalSampleRecord[] = sampleRows.map((s) => ({
      id: s.id,
      onuId: s.onuId,
      rxPowerDbm: s.rxPowerDbm,
      txPowerDbm: s.txPowerDbm ?? null,
      oltRxPowerDbm: s.oltRxPowerDbm ?? null,
      recordedAt: s.recordedAt.toISOString()
    }));

    const statusEvents: OnuStatusEventRecord[] = eventRows.map((e) => ({
      id: e.id,
      onuId: e.onuId,
      previousStatus: e.previousStatus as OnuStatus,
      newStatus: e.newStatus as OnuStatus,
      rawStatus: e.rawStatus ?? null,
      lastDownCause: e.lastDownCause ?? null,
      durationSec: e.durationSec ?? null,
      occurredAt: e.occurredAt.toISOString()
    }));

    const summary = summarizeOnuHistory({
      days,
      opticalSamples,
      statusEvents
    });

    return {
      onuId,
      days,
      summary,
      opticalSamples,
      statusEvents
    };
  }

  async pruneOldHistory(
    retentionDays = 30,
    now = new Date()
  ): Promise<{ deletedSamples: number; deletedEvents: number; deletedSyncLogs: number }> {
    const cutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000);

    const deletedSamples = await this.db
      .delete(onuOpticalSamples)
      .where(lt(onuOpticalSamples.recordedAt, cutoff))
      .returning({ id: onuOpticalSamples.id });

    const deletedEvents = await this.db
      .delete(onuStatusEvents)
      .where(lt(onuStatusEvents.occurredAt, cutoff))
      .returning({ id: onuStatusEvents.id });

    const deletedSyncLogs = await this.db
      .delete(syncLogs)
      .where(lt(syncLogs.startedAt, cutoff))
      .returning({ id: syncLogs.id });

    return {
      deletedSamples: deletedSamples.length,
      deletedEvents: deletedEvents.length,
      deletedSyncLogs: deletedSyncLogs.length
    };
  }

  /**
   * Seeds realistic 30-day history for simulator OLTs (only if not yet seeded)
   * so NOC engineers can immediately inspect degrading & flapping ONU patterns.
   */
  async seedMockHistoryForOlt(oltId: number): Promise<void> {
    const [existingSample] = await this.db
      .select({ id: onuOpticalSamples.id })
      .from(onuOpticalSamples)
      .where(eq(onuOpticalSamples.oltId, oltId))
      .limit(1);

    // Check if there are already historical entries older than 2 hours
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const [olderSample] = await this.db
      .select({ id: onuOpticalSamples.id })
      .from(onuOpticalSamples)
      .where(
        and(
          eq(onuOpticalSamples.oltId, oltId),
          lt(onuOpticalSamples.recordedAt, twoHoursAgo)
        )
      )
      .limit(1);

    if (existingSample && olderSample) {
      return;
    }

    const onuRows = await this.db
      .select()
      .from(onus)
      .where(eq(onus.oltId, oltId))
      .orderBy(asc(onus.id))
      .limit(24);

    if (onuRows.length === 0) return;

    const samples: OpticalSampleInsert[] = [];
    const events: StatusEventInsert[] = [];
    const nowMs = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;

    for (let idx = 0; idx < onuRows.length; idx++) {
      const onu = onuRows[idx]!;
      const isDegrading = idx % 4 === 1;
      const isFlapping = idx % 5 === 2;
      const baseRx = onu.rxPowerDbm ?? -20.5;

      // 30-day trend: 1 point every 12 hours (60 points) for top ONUs, ending near current value
      const stepHours = 12;
      const totalSteps = 60;
      for (let step = totalSteps; step >= 1; step--) {
        const recordedAt = new Date(nowMs - step * stepHours * 60 * 60 * 1000);
        const progress = (totalSteps - step) / totalSteps; // 0 (30d ago) -> 1 (now)
        const noise = Math.sin(step * 0.7 + idx) * 0.25;

        let rx = baseRx + noise;
        if (isDegrading) {
          // Gradually worsened by ~4.2 dBm over 30 days
          rx = Number((baseRx + 4.2 * (1 - progress) + noise).toFixed(2));
        } else {
          rx = Number(rx.toFixed(2));
        }

        samples.push({
          onuId: onu.id,
          oltId,
          rxPowerDbm: rx,
          txPowerDbm: onu.txPowerDbm ?? 2.1,
          oltRxPowerDbm: Number((rx - 1.5).toFixed(2)),
          recordedAt
        });
      }

      if (isFlapping) {
        const offsetsDays = [22, 14, 6, 3, 1];
        for (const d of offsetsDays) {
          const downAt = new Date(nowMs - d * dayMs - 40 * 60 * 1000);
          const upAt = new Date(nowMs - d * dayMs);
          events.push({
            onuId: onu.id,
            oltId,
            previousStatus: 'ONLINE',
            newStatus: d % 2 === 0 ? 'LOS' : 'DYING_GASP',
            rawStatus: d % 2 === 0 ? 'LOS' : 'DyingGasp',
            lastDownCause: d % 2 === 0 ? 'LOS' : 'dying-gasp',
            durationSec: 18 * 60 * 60,
            occurredAt: downAt
          });
          events.push({
            onuId: onu.id,
            oltId,
            previousStatus: d % 2 === 0 ? 'LOS' : 'DYING_GASP',
            newStatus: 'ONLINE',
            rawStatus: 'working',
            lastDownCause: null,
            durationSec: 40 * 60,
            occurredAt: upAt
          });
        }
      } else if (onu.status !== 'ONLINE') {
        events.push({
          onuId: onu.id,
          oltId,
          previousStatus: 'ONLINE',
          newStatus: onu.status as OnuStatus,
          rawStatus: onu.rawStatus ?? onu.status,
          lastDownCause: onu.lastDownCause ?? 'LOS',
          durationSec: 5 * dayMs / 1000,
          occurredAt: new Date(nowMs - 2 * 60 * 60 * 1000)
        });
      } else {
        events.push({
          onuId: onu.id,
          oltId,
          previousStatus: 'ONLINE',
          newStatus: 'DYING_GASP',
          rawStatus: 'DyingGasp',
          lastDownCause: 'dying-gasp',
          durationSec: 12 * dayMs / 1000,
          occurredAt: new Date(nowMs - 9 * dayMs - 15 * 60 * 1000)
        });
        events.push({
          onuId: onu.id,
          oltId,
          previousStatus: 'DYING_GASP',
          newStatus: 'ONLINE',
          rawStatus: 'working',
          lastDownCause: null,
          durationSec: 15 * 60,
          occurredAt: new Date(nowMs - 9 * dayMs)
        });
      }
    }

    await this.insertBatch(samples, events);
  }
}
