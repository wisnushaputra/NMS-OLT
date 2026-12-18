import { createOltDriver, type DriverOnuRecord, type OltDriver, type OltDriverConfig } from '@nms-olt/olt-drivers';
import {
  classifyOpticalPower,
  shouldRecordOpticalSample,
  type ConnectionTestResult,
  type OltBrand,
  type OltSyncTriggerResult,
  type OnuRecord,
  type OnuStatus,
  type SyncMode
} from '@nms-olt/shared';
import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { AppDb } from '../db/client.js';
import { olts, onus, syncLogs } from '../db/schema.js';
import { HistoryService, type OpticalSampleInsert, type StatusEventInsert } from './history-service.js';
import { OltPriorityQueue } from './olt-queue.js';
import { OltRepository } from './olt-repository.js';

export class SyncService {
  private readonly activeFullSyncs = new Set<number>();

  constructor(
    private readonly db: AppDb,
    private readonly oltRepo: OltRepository,
    public readonly queue: OltPriorityQueue,
    private readonly historyService: HistoryService,
    private readonly driverFactory: (cfg: OltDriverConfig) => OltDriver = createOltDriver
  ) {}

  async testConnection(oltId: number): Promise<ConnectionTestResult> {
    const row = await this.oltRepo.getRowById(oltId);
    if (!row) {
      throw new Error('OLT tidak ditemukan');
    }
    const driver = this.driverFactory(this.oltRepo.toDriverConfig(row));
    return this.queue.enqueue(oltId, 'HIGH', () => driver.testConnection());
  }

  async syncOltInventory(oltId: number): Promise<OltSyncTriggerResult> {
    if (this.activeFullSyncs.has(oltId)) {
      return {
        ok: true,
        onuCount: 0,
        protocolUsed: 'skipped',
        durationMs: 0,
        message: 'Sinkronisasi OLT ini sedang berjalan.'
      };
    }

    const row = await this.oltRepo.getRowById(oltId);
    if (!row) {
      throw new Error('OLT tidak ditemukan');
    }

    this.activeFullSyncs.add(oltId);
    const startedAt = new Date();
    const [logRow] = await this.db
      .insert(syncLogs)
      .values({
        oltId,
        syncType: 'full',
        protocolUsed: row.syncMode,
        status: 'running',
        onuCount: 0,
        startedAt
      })
      .returning({ id: syncLogs.id });

    try {
      const driver = this.driverFactory(this.oltRepo.toDriverConfig(row));
      const execSync = () => driver.fetchInventory();
      const result =
        row.syncMode === 'telnet_only'
          ? await this.queue.enqueue(oltId, 'LOW', execSync)
          : await execSync();

      const now = new Date();
      // Only prune missing ONUs when the inventory scan returned data cleanly without partial/skipped slots.
      const hasIncompleteInventoryWarning = result.warnings.some(
        (w) =>
          !w.startsWith('SNMP optical Rx walk skipped:') &&
          !w.startsWith('Optical power scan warning:')
      );
      const removedCount = await this.upsertOnus(oltId, result.onus, now, {
        pruneMissing: result.onus.length > 0 && !hasIncompleteInventoryWarning
      });

      const durationMs = Date.now() - startedAt.getTime();
      const status = result.warnings.length > 0 ? 'partial' : 'success';
      const cleanupNote =
        removedCount > 0 ? `, ${removedCount} ONU terhapus di OLT dibersihkan` : '';
      const message =
        result.warnings.length > 0
          ? `Sinkronisasi selesai (${result.onus.length} ONU${cleanupNote}) dengan catatan: ${result.warnings.join('; ')}`
          : `Sinkronisasi selesai (${result.onus.length} ONU${cleanupNote}).`;

      await this.db
        .update(olts)
        .set({
          lastSyncAt: now,
          lastSyncStatus: status,
          lastSyncError: result.warnings.length > 0 ? result.warnings.join('; ') : null,
          updatedAt: now
        })
        .where(eq(olts.id, oltId));

      if (logRow) {
        await this.db
          .update(syncLogs)
          .set({
            protocolUsed: result.protocolUsed,
            status,
            onuCount: result.onus.length,
            durationMs,
            message,
            finishedAt: now
          })
          .where(eq(syncLogs.id, logRow.id));
      }

      return {
        ok: true,
        onuCount: result.onus.length,
        protocolUsed: result.protocolUsed,
        durationMs,
        message
      };
    } catch (err) {
      const finishedAt = new Date();
      const durationMs = finishedAt.getTime() - startedAt.getTime();
      const errorMsg = (err as Error).message;

      await this.db
        .update(olts)
        .set({
          lastSyncAt: finishedAt,
          lastSyncStatus: 'failed',
          lastSyncError: errorMsg,
          updatedAt: finishedAt
        })
        .where(eq(olts.id, oltId));

      if (logRow) {
        await this.db
          .update(syncLogs)
          .set({
            status: 'failed',
            durationMs,
            message: errorMsg,
            finishedAt
          })
          .where(eq(syncLogs.id, logRow.id));
      }

      return {
        ok: false,
        onuCount: 0,
        protocolUsed: row.syncMode,
        durationMs,
        message: errorMsg
      };
    } finally {
      this.activeFullSyncs.delete(oltId);
    }
  }

  private async upsertOnus(
    oltId: number,
    items: DriverOnuRecord[],
    now: Date,
    options: { pruneMissing?: boolean } = {}
  ): Promise<number> {
    if (items.length === 0) return 0;

    // PostgreSQL rejects multi-row ON CONFLICT DO UPDATE if two rows in the same batch share (olt_id, onu_key).
    const dedupedMap = new Map<string, DriverOnuRecord>();
    for (const item of items) {
      const prevItem = dedupedMap.get(item.onuKey);
      if (!prevItem) {
        dedupedMap.set(item.onuKey, item);
      } else {
        dedupedMap.set(item.onuKey, {
          ...prevItem,
          ...item,
          name: item.name || prevItem.name,
          description: item.description || prevItem.description,
          serialNumber: item.serialNumber || prevItem.serialNumber,
          rawSnHex: item.rawSnHex ?? prevItem.rawSnHex,
          rxPowerDbm: item.rxPowerDbm !== null ? item.rxPowerDbm : prevItem.rxPowerDbm,
          txPowerDbm: item.txPowerDbm !== null ? item.txPowerDbm : prevItem.txPowerDbm,
          oltRxPowerDbm: item.oltRxPowerDbm !== null ? item.oltRxPowerDbm : prevItem.oltRxPowerDbm,
          remoteIp: item.remoteIp ?? prevItem.remoteIp,
          wanInterfaces:
            item.wanInterfaces && item.wanInterfaces.length > 0
              ? item.wanInterfaces
              : prevItem.wanInterfaces
        });
      }
    }
    const dedupedItems = Array.from(dedupedMap.values());

    const existingRows = await this.db
      .select({
        id: onus.id,
        onuKey: onus.onuKey,
        status: onus.status,
        updatedAt: onus.updatedAt
      })
      .from(onus)
      .where(eq(onus.oltId, oltId));

    const existingMap = new Map(existingRows.map((r) => [r.onuKey, r]));
    const latestSamples = await this.historyService.getLatestOpticalSamplesByOlt(oltId);
    const samplesToInsert: OpticalSampleInsert[] = [];
    const eventsToInsert: StatusEventInsert[] = [];

    const chunkSize = 200;
    for (let i = 0; i < dedupedItems.length; i += chunkSize) {
      const slice = dedupedItems.slice(i, i + chunkSize);
      const values = slice.map((item) => ({
        oltId,
        onuKey: item.onuKey,
        frame: item.frame,
        slot: item.slot,
        port: item.port,
        onuNumber: item.onuNumber,
        name: item.name,
        description: item.description,
        serialNumber: item.serialNumber,
        rawSnHex: item.rawSnHex ?? null,
        rxPowerDbm: item.rxPowerDbm,
        txPowerDbm: item.txPowerDbm,
        oltRxPowerDbm: item.oltRxPowerDbm,
        remoteIp: item.remoteIp ?? null,
        wanInterfacesJson: item.wanInterfaces ?? [],
        status: item.status,
        rawStatus: item.rawStatus,
        lastDownCause: item.lastDownCause,
        wanIpUpdatedAt: item.remoteIp ? now : null,
        lastSeenAt: item.status === 'ONLINE' ? now : null,
        updatedAt: now
      }));

      const upsertedRows = await this.db
        .insert(onus)
        .values(values)
        .onConflictDoUpdate({
          target: [onus.oltId, onus.onuKey],
          set: {
            name: sql`CASE WHEN excluded.name <> '' THEN excluded.name ELSE ${onus.name} END`,
            description: sql`CASE WHEN excluded.description <> '' THEN excluded.description ELSE ${onus.description} END`,
            serialNumber: sql`CASE WHEN excluded.serial_number <> '' THEN excluded.serial_number ELSE ${onus.serialNumber} END`,
            rawSnHex: sql`COALESCE(excluded.raw_sn_hex, ${onus.rawSnHex})`,
            rxPowerDbm: sql`COALESCE(excluded.rx_power_dbm, ${onus.rxPowerDbm})`,
            txPowerDbm: sql`COALESCE(excluded.tx_power_dbm, ${onus.txPowerDbm})`,
            oltRxPowerDbm: sql`COALESCE(excluded.olt_rx_power_dbm, ${onus.oltRxPowerDbm})`,
            remoteIp: sql`CASE
              WHEN excluded.remote_ip IS NOT NULL THEN excluded.remote_ip
              WHEN ${onus.serialNumber} <> '' AND excluded.serial_number <> '' AND UPPER(REPLACE(excluded.serial_number, '-', '')) <> UPPER(REPLACE(${onus.serialNumber}, '-', '')) THEN NULL
              ELSE ${onus.remoteIp}
            END`,
            wanInterfacesJson: sql`CASE
              WHEN jsonb_array_length(excluded.wan_interfaces_json) > 0 THEN excluded.wan_interfaces_json
              WHEN ${onus.serialNumber} <> '' AND excluded.serial_number <> '' AND UPPER(REPLACE(excluded.serial_number, '-', '')) <> UPPER(REPLACE(${onus.serialNumber}, '-', '')) THEN '[]'::jsonb
              ELSE ${onus.wanInterfacesJson}
            END`,
            wanIpUpdatedAt: sql`CASE
              WHEN excluded.wan_ip_updated_at IS NOT NULL THEN excluded.wan_ip_updated_at
              WHEN ${onus.serialNumber} <> '' AND excluded.serial_number <> '' AND UPPER(REPLACE(excluded.serial_number, '-', '')) <> UPPER(REPLACE(${onus.serialNumber}, '-', '')) THEN NULL
              ELSE ${onus.wanIpUpdatedAt}
            END`,
            status: sql`excluded.status`,
            rawStatus: sql`excluded.raw_status`,
            lastDownCause: sql`excluded.last_down_cause`,
            lastSeenAt: sql`COALESCE(excluded.last_seen_at, ${onus.lastSeenAt})`,
            updatedAt: sql`excluded.updated_at`
          }
        })
        .returning({ id: onus.id, onuKey: onus.onuKey });

      for (const upserted of upsertedRows) {
        const item = dedupedMap.get(upserted.onuKey);
        if (!item) continue;

        const prev = existingMap.get(item.onuKey);
        if (prev && prev.status !== item.status) {
          const durationSec = Math.max(
            0,
            Math.round((now.getTime() - prev.updatedAt.getTime()) / 1000)
          );
          eventsToInsert.push({
            onuId: upserted.id,
            oltId,
            previousStatus: prev.status as OnuStatus,
            newStatus: item.status,
            rawStatus: item.rawStatus,
            lastDownCause: item.lastDownCause,
            durationSec,
            occurredAt: now
          });
        }

        const lastSample = latestSamples.get(upserted.id);
        if (
          item.rxPowerDbm !== null &&
          shouldRecordOpticalSample({
            rxPowerDbm: item.rxPowerDbm,
            lastSampleRx: lastSample?.rxPowerDbm ?? null,
            lastSampleAt: lastSample?.recordedAt ?? null,
            now
          })
        ) {
          samplesToInsert.push({
            onuId: upserted.id,
            oltId,
            rxPowerDbm: item.rxPowerDbm,
            txPowerDbm: item.txPowerDbm,
            oltRxPowerDbm: item.oltRxPowerDbm,
            recordedAt: now
          });
        }
      }
    }

    await this.historyService.insertBatch(samplesToInsert, eventsToInsert);

    let removedCount = 0;
    if (options.pruneMissing) {
      const staleIds = existingRows
        .filter((r) => !dedupedMap.has(r.onuKey))
        .map((r) => r.id);

      for (let i = 0; i < staleIds.length; i += chunkSize) {
        const idChunk = staleIds.slice(i, i + chunkSize);
        await this.db
          .delete(onus)
          .where(and(eq(onus.oltId, oltId), inArray(onus.id, idChunk)));
      }
      removedCount = staleIds.length;
    }

    return removedCount;
  }

  async runWanIpBatch(oltId: number, batchSize = 10): Promise<number> {
    const row = await this.oltRepo.getRowById(oltId);
    if (!row || !row.enabled || !row.enableBgWanIp || row.syncMode === 'snmp_only') {
      return 0;
    }

    const candidates = await this.db
      .select({ id: onus.id, onuKey: onus.onuKey })
      .from(onus)
      .where(
        and(
          eq(onus.oltId, oltId),
          eq(onus.status, 'ONLINE'),
          or(isNull(onus.remoteIp), isNull(onus.wanIpUpdatedAt))
        )
      )
      .orderBy(asc(onus.wanIpUpdatedAt), asc(onus.id))
      .limit(batchSize);

    if (candidates.length === 0) return 0;

    const driver = this.driverFactory(this.oltRepo.toDriverConfig(row));
    const startedAt = new Date();
    let updatedCount = 0;

    try {
      // Run small batch inside ONE serialized Telnet session so OLT VTY slots are not churned per ONU.
      const resultMap = await this.queue.enqueue(oltId, 'LOW', () =>
        driver.fetchWanIpBatch(candidates.map((c) => c.onuKey))
      );

      for (const candidate of candidates) {
        const wan = resultMap.get(candidate.onuKey);
        if (!wan) continue;
        const now = new Date();
        await this.db
          .update(onus)
          .set({
            remoteIp: wan.remoteIp ?? sql`${onus.remoteIp}`,
            wanInterfacesJson:
              wan.wanInterfaces.length > 0 ? wan.wanInterfaces : sql`${onus.wanInterfacesJson}`,
            wanIpUpdatedAt: now,
            updatedAt: now
          })
          .where(eq(onus.id, candidate.id));
        updatedCount += 1;
      }

      await this.db.insert(syncLogs).values({
        oltId,
        syncType: 'wan_ip_batch',
        protocolUsed: row.syncMode === 'mock' ? 'mock' : 'telnet',
        status: 'success',
        onuCount: updatedCount,
        durationMs: Date.now() - startedAt.getTime(),
        message: `Enrichment WAN IP selesai (${updatedCount} ONU ONLINE).`,
        startedAt,
        finishedAt: new Date()
      });

      return updatedCount;
    } catch (err) {
      await this.db.insert(syncLogs).values({
        oltId,
        syncType: 'wan_ip_batch',
        protocolUsed: row.syncMode === 'mock' ? 'mock' : 'telnet',
        status: 'failed',
        onuCount: updatedCount,
        durationMs: Date.now() - startedAt.getTime(),
        message: (err as Error).message,
        startedAt,
        finishedAt: new Date()
      });
      return updatedCount;
    }
  }

  async refreshSingleOnu(onuId: number): Promise<OnuRecord> {
    const [existingRow] = await this.db
      .select({
        onu: onus,
        olt: olts
      })
      .from(onus)
      .innerJoin(olts, eq(onus.oltId, olts.id))
      .where(eq(onus.id, onuId))
      .limit(1);

    if (!existingRow) {
      throw new Error('ONU tidak ditemukan');
    }

    const { onu, olt } = existingRow;
    const driver = this.driverFactory(this.oltRepo.toDriverConfig(olt));
    const startedAt = new Date();

    const single = await this.queue.enqueue(olt.id, 'HIGH', () =>
      driver.fetchSingleOnu(onu.onuKey)
    );

    const now = new Date();
    const patch = single.onu;
    const nextStatus = (patch.status ?? onu.status) as OnuStatus;
    const nextRx = patch.rxPowerDbm !== undefined ? patch.rxPowerDbm : onu.rxPowerDbm;
    const nextTx = patch.txPowerDbm !== undefined ? patch.txPowerDbm : onu.txPowerDbm;
    const nextOltRx = patch.oltRxPowerDbm !== undefined ? patch.oltRxPowerDbm : onu.oltRxPowerDbm;
    const nextRemoteIp = patch.remoteIp !== undefined ? patch.remoteIp : onu.remoteIp;
    const nextWans =
      patch.wanInterfaces && patch.wanInterfaces.length > 0
        ? patch.wanInterfaces
        : onu.wanInterfacesJson;

    const [updated] = await this.db
      .update(onus)
      .set({
        name: patch.name ?? onu.name,
        description: patch.description ?? onu.description,
        serialNumber: patch.serialNumber ?? onu.serialNumber,
        rawSnHex: patch.rawSnHex ?? onu.rawSnHex,
        rxPowerDbm: nextRx,
        txPowerDbm: nextTx,
        oltRxPowerDbm: nextOltRx,
        remoteIp: nextRemoteIp,
        wanInterfacesJson: nextWans,
        status: nextStatus,
        rawStatus: patch.rawStatus ?? onu.rawStatus,
        lastDownCause:
          patch.lastDownCause !== undefined ? patch.lastDownCause : onu.lastDownCause,
        wanIpUpdatedAt: nextRemoteIp ? now : onu.wanIpUpdatedAt,
        lastSeenAt: nextStatus === 'ONLINE' ? now : onu.lastSeenAt,
        updatedAt: now
      })
      .where(eq(onus.id, onu.id))
      .returning();

    if (onu.status !== nextStatus) {
      await this.historyService.recordStatusTransition({
        onuId: onu.id,
        oltId: olt.id,
        previousStatus: onu.status as OnuStatus,
        newStatus: nextStatus,
        rawStatus: patch.rawStatus ?? onu.rawStatus,
        lastDownCause:
          patch.lastDownCause !== undefined ? patch.lastDownCause : onu.lastDownCause,
        now
      });
    }

    if (nextRx !== null && nextRx !== undefined) {
      await this.historyService.recordOpticalSampleIfNeeded({
        onuId: onu.id,
        oltId: olt.id,
        rxPowerDbm: nextRx,
        txPowerDbm: nextTx,
        oltRxPowerDbm: nextOltRx,
        now,
        force: true
      });
    }

    await this.db.insert(syncLogs).values({
      oltId: olt.id,
      syncType: 'single_onu',
      protocolUsed: single.protocolUsed,
      status: 'success',
      onuCount: 1,
      durationMs: Date.now() - startedAt.getTime(),
      message: `Live refresh ONU ${onu.onuKey} (${nextStatus}).`,
      startedAt,
      finishedAt: now
    });

    const finalRow = updated ?? onu;
    return {
      id: finalRow.id,
      oltId: finalRow.oltId,
      oltName: olt.name,
      oltBrand: olt.brand as OltBrand,
      oltSyncMode: olt.syncMode as SyncMode,
      onuKey: finalRow.onuKey,
      frame: finalRow.frame,
      slot: finalRow.slot,
      port: finalRow.port,
      onuNumber: finalRow.onuNumber,
      name: finalRow.name,
      description: finalRow.description,
      serialNumber: finalRow.serialNumber,
      rawSnHex: finalRow.rawSnHex ?? null,
      rxPowerDbm: finalRow.rxPowerDbm ?? null,
      txPowerDbm: finalRow.txPowerDbm ?? null,
      oltRxPowerDbm: finalRow.oltRxPowerDbm ?? null,
      opticalHealth: classifyOpticalPower(finalRow.rxPowerDbm),
      remoteIp: finalRow.remoteIp ?? null,
      wanInterfaces: finalRow.wanInterfacesJson ?? [],
      status: finalRow.status as OnuStatus,
      rawStatus: finalRow.rawStatus ?? null,
      lastDownCause: finalRow.lastDownCause ?? null,
      wanIpUpdatedAt: finalRow.wanIpUpdatedAt ? finalRow.wanIpUpdatedAt.toISOString() : null,
      lastSeenAt: finalRow.lastSeenAt ? finalRow.lastSeenAt.toISOString() : null,
      updatedAt: finalRow.updatedAt.toISOString()
    };
  }

  async seedMockOlts(): Promise<{ createdCount: number; syncedOnus: number }> {
    const existing = await this.oltRepo.listSummaries();
    const mockTargets = [
      {
        name: 'OLT-ANTAPANI-01 (SIMULATOR ZTE C6xx)',
        brand: 'zte' as const,
        modelProfile: 'zte_c6xx' as const,
        host: '10.10.10.11',
        syncMode: 'mock' as const,
        snmpPort: 161,
        snmpVersion: '2c' as const,
        snmpCommunity: 'passnetro',
        telnetPort: 23,
        telnetUsername: 'simulator',
        telnetPassword: 'simulator-password',
        wanIpCommandTemplate: 'show gpon remote-onu wan-ip gpon-onu_{pon}:{onu}',
        pollIntervalSec: 300,
        enableBgWanIp: true,
        enabled: true
      },
      {
        name: 'OLT-BUAHBATU-02 (SIMULATOR ZTE C3xx)',
        brand: 'zte' as const,
        modelProfile: 'zte_c3xx' as const,
        host: '10.10.10.12',
        syncMode: 'mock' as const,
        snmpPort: 161,
        snmpVersion: '2c' as const,
        snmpCommunity: 'passnetro',
        telnetPort: 23,
        telnetUsername: 'simulator',
        telnetPassword: 'simulator-password',
        wanIpCommandTemplate: 'show gpon remote onu wan-ip gpon-onu_{pon}:{onu}',
        pollIntervalSec: 300,
        enableBgWanIp: true,
        enabled: true
      },
      {
        name: 'OLT-DAGO-HUA01 (SIMULATOR Huawei MA5801)',
        brand: 'huawei' as const,
        modelProfile: 'huawei_ma5800' as const,
        host: '10.10.20.11',
        syncMode: 'mock' as const,
        snmpPort: 161,
        snmpVersion: '2c' as const,
        telnetPort: 23,
        telnetUsername: 'simulator',
        telnetPassword: 'simulator-password',
        wanIpCommandTemplate: 'display ont info {f} {s} {p} {onu}',
        pollIntervalSec: 300,
        enableBgWanIp: true,
        enabled: true
      }
    ];

    let createdCount = 0;
    let syncedOnus = 0;

    for (const target of mockTargets) {
      let found = existing.find((e) => e.name === target.name);
      if (!found) {
        found = await this.oltRepo.create(target);
        createdCount += 1;
      }
      const res = await this.syncOltInventory(found.id);
      await this.historyService.seedMockHistoryForOlt(found.id);
      syncedOnus += res.onuCount;
    }

    return { createdCount, syncedOnus };
  }
}
