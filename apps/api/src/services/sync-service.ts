import { createOltDriver, TelnetAuthError, traceCommands, type DriverOnuRecord, type DriverSyncResult, type OltDriver, type OltDriverConfig } from '@nms-olt/olt-drivers';
import {
  classifyOpticalPower,
  shouldRecordOpticalSample,
  type ConnectionTestResult,
  type OltBrand,
  type OltSyncTriggerResult,
  type OnuRecord,
  type OnuStatus,
  type SyncMode,
  type SyncType,
  type WanInterfaceInfo
} from '@nms-olt/shared';
import { and, asc, desc, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import type { AppDb } from '../db/client.js';
import { olts, onus, syncLogs } from '../db/schema.js';
import { HistoryService, type OpticalSampleInsert, type StatusEventInsert } from './history-service.js';
import { OltPriorityQueue } from './olt-queue.js';
import { OltRepository } from './olt-repository.js';

/** Drops live session values but keeps identity (PPPoE username, VLAN) of a down ONU. */
function disconnectWans(wans: WanInterfaceInfo[]): WanInterfaceInfo[] {
  return wans.map((w) => ({ ...w, ...DISCONNECTED_WAN }));
}

const DISCONNECTED_WAN = {
  status: 'disconnected',
  currentIp: null,
  currentMask: null,
  currentGateway: null
};

/** A down ONU has no optical signal or IP; some OLTs keep reporting the last known values. */
function withoutLiveDataIfDown(item: DriverOnuRecord): DriverOnuRecord {
  if (item.status === 'ONLINE') return item;
  return {
    ...item,
    rxPowerDbm: null,
    txPowerDbm: null,
    oltRxPowerDbm: null,
    remoteIp: null,
    wanInterfaces: disconnectWans(item.wanInterfaces ?? [])
  };
}

const LIVE_REFRESH_QUIET_MS = 60_000;
/** Long enough for a modem to come back before anyone can restart it again. */
const RESTART_COOLDOWN_MS = 3 * 60_000;
const NO_IP_RECHECK_MS = 60 * 60 * 1000;

/** The restart was turned down before anything was sent to the OLT. */
export class RestartRefusedError extends Error {
  constructor(
    message: string,
    readonly statusCode = 409
  ) {
    super(message);
  }
}

type OltRow = typeof olts.$inferSelect;

const joinCommands = (commands: string[]): string | null =>
  commands.length > 0 ? commands.map((c) => c.replace(/\s*\n\s*/g, ' ')).join('\n') : null;

/** Encrypted values are re-salted on every save, so re-entering credentials also changes the key. */
function telnetCredentialKey(row: OltRow): string {
  return [row.telnetUsernameEnc, row.telnetPasswordEnc, row.telnetEnablePasswordEnc].join('|');
}

export class SyncService {
  private readonly activeSyncs = new Set<number>();
  private readonly lastFullSyncMs = new Map<number, number>();
  private readonly failedFullSyncs = new Set<number>();
  /** OLT id -> last Cek Live activity. */
  private readonly lastLiveRefreshMs = new Map<number, number>();
  private readonly lastRestartMs = new Map<number, number>();
  /** OLT id -> credentials the OLT rejected; unattended Telnet stays off until they change. */
  private readonly rejectedTelnetCreds = new Map<number, string>();

  constructor(
    private readonly db: AppDb,
    private readonly oltRepo: OltRepository,
    public readonly queue: OltPriorityQueue,
    private readonly historyService: HistoryService,
    private readonly driverFactory: (cfg: OltDriverConfig) => OltDriver = createOltDriver
  ) {}

  /** True when an operator used Cek Live on this OLT within the last minute. */
  hasRecentLiveRefresh(oltId: number, nowMs = Date.now()): boolean {
    return nowMs - (this.lastLiveRefreshMs.get(oltId) ?? -Infinity) < LIVE_REFRESH_QUIET_MS;
  }

  private isTelnetRejected(row: OltRow): boolean {
    return this.rejectedTelnetCreds.get(row.id) === telnetCredentialKey(row);
  }

  /** Turns an error into a log message, pausing unattended Telnet if the login was rejected. */
  noteTelnetError(row: OltRow, err: unknown): string {
    const message = (err as Error).message;
    if (!(err instanceof TelnetAuthError)) return message;
    this.rejectedTelnetCreds.set(row.id, telnetCredentialKey(row));
    return `${message}. Telnet otomatis dijeda agar akun tidak dikunci OLT; perbarui kredensial Telnet atau jalankan Uji Koneksi.`;
  }

  /** True when unattended Telnet logins must not be attempted for this OLT. */
  async isTelnetPaused(oltId: number): Promise<boolean> {
    const row = await this.oltRepo.getRowById(oltId);
    return row !== null && this.isTelnetRejected(row);
  }

  async testConnection(oltId: number): Promise<ConnectionTestResult> {
    const row = await this.oltRepo.getRowById(oltId);
    if (!row) {
      throw new Error('OLT tidak ditemukan');
    }
    const driver = this.driverFactory(this.oltRepo.toDriverConfig(row));
    const startedAt = new Date();
    const commands: string[] = [];
    const result = await this.queue.enqueue(oltId, 'HIGH', () =>
      traceCommands(commands, () => driver.testConnection())
    );
    if (result.telnetOk) this.rejectedTelnetCreds.delete(oltId);
    await this.logActivity({
      oltId,
      syncType: 'connection_test',
      protocolUsed: row.syncMode,
      failed: !result.ok,
      message: result.details.join(' '),
      commands,
      startedAt
    });
    return result;
  }

  /** Logs one finished activity on an OLT together with the commands it sent. */
  async logActivity(entry: {
    oltId: number;
    syncType: SyncType;
    protocolUsed: string;
    failed?: boolean;
    onuCount?: number;
    message: string;
    commands: string[];
    startedAt: Date;
  }): Promise<void> {
    const { failed, commands, startedAt, ...values } = entry;
    const finishedAt = new Date();
    await this.db.insert(syncLogs).values({
      ...values,
      status: failed ? 'failed' : 'success',
      commands: joinCommands(commands),
      durationMs: finishedAt.getTime() - startedAt.getTime(),
      startedAt,
      finishedAt
    });
  }

  /**
   * Scheduled sync: a light status sync, or a full one (inventory + optical) once per
   * `fullIntervalMs`. Each OLT has its own phase so full syncs do not bunch up across OLTs.
   */
  async syncOltScheduled(
    oltId: number,
    fullIntervalMs: number,
    nowMs = Date.now()
  ): Promise<OltSyncTriggerResult> {
    let lastFullMs = this.lastFullSyncMs.get(oltId);
    if (lastFullMs === undefined) {
      const [last] = await this.db
        .select({ finishedAt: syncLogs.finishedAt })
        .from(syncLogs)
        .where(
          and(
            eq(syncLogs.oltId, oltId),
            eq(syncLogs.syncType, 'full'),
            inArray(syncLogs.status, ['success', 'partial'])
          )
        )
        .orderBy(desc(syncLogs.startedAt))
        .limit(1);
      lastFullMs = last?.finishedAt?.getTime();
      if (lastFullMs !== undefined) this.lastFullSyncMs.set(oltId, lastFullMs);
    }

    const phaseMs = ((oltId * 0.618034) % 1) * fullIntervalMs;
    const slot = (ms: number) => Math.floor((ms + phaseMs) / fullIntervalMs);
    const fullDue = lastFullMs === undefined || slot(nowMs) > slot(lastFullMs);
    // After a failed full sync take one status sync first, so status keeps updating meanwhile.
    const retryLater = lastFullMs !== undefined && this.failedFullSyncs.delete(oltId);
    return fullDue && !retryLater ? this.syncOltInventory(oltId) : this.runSync(oltId, 'status');
  }

  /** Full sync: inventory, status and optical levels of every ONU. */
  async syncOltInventory(oltId: number): Promise<OltSyncTriggerResult> {
    return this.runSync(oltId, 'full');
  }

  /** Reads status only; optical just for ONUs that came back online since the previous sync. */
  private async fetchKnownStatus(
    oltId: number,
    driver: Required<Pick<OltDriver, 'fetchStatus'>>
  ): Promise<DriverSyncResult> {
    const known = await this.db
      .select({ onuKey: onus.onuKey, status: onus.status })
      .from(onus)
      .where(eq(onus.oltId, oltId));
    const previousStatus = new Map(known.map((r) => [r.onuKey, r.status]));
    const result = await driver.fetchStatus((onuKey) => {
      const previous = previousStatus.get(onuKey);
      return previous !== undefined && previous !== 'ONLINE';
    });
    // New ONUs have no name or serial here; the next full sync adds them.
    return { ...result, onus: result.onus.filter((o) => previousStatus.has(o.onuKey)) };
  }

  private async runSync(
    oltId: number,
    requestedType: 'full' | 'status'
  ): Promise<OltSyncTriggerResult> {
    if (this.activeSyncs.has(oltId)) {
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

    this.activeSyncs.add(oltId);
    const startedAt = new Date();
    let syncType = requestedType;
    let logRow: { id: number } | undefined;
    const commands: string[] = [];

    try {
      const driver = this.driverFactory(this.oltRepo.toDriverConfig(row));
      const { fetchStatus } = driver;
      const usesSnmp = row.syncMode === 'hybrid' || row.syncMode === 'snmp_only';
      if (!fetchStatus || !usesSnmp) syncType = 'full';

      [logRow] = await this.db
        .insert(syncLogs)
        .values({
          oltId,
          syncType,
          protocolUsed: row.syncMode,
          status: 'running',
          onuCount: 0,
          startedAt
        })
        .returning({ id: syncLogs.id });

      const execSync = () =>
        traceCommands(commands, () =>
          syncType === 'status' && fetchStatus
            ? this.fetchKnownStatus(oltId, { fetchStatus: fetchStatus.bind(driver) })
            : driver.fetchInventory()
        );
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
        pruneMissing: syncType === 'full' && result.onus.length > 0 && !hasIncompleteInventoryWarning
      });

      if (syncType === 'full') {
        this.lastFullSyncMs.set(oltId, now.getTime());
        this.failedFullSyncs.delete(oltId);
      }

      const durationMs = Date.now() - startedAt.getTime();
      const label = syncType === 'full' ? 'Sinkronisasi' : 'Sinkronisasi status';
      const status = result.warnings.length > 0 ? 'partial' : 'success';
      const cleanupNote =
        removedCount > 0 ? `, ${removedCount} ONU terhapus di OLT dibersihkan` : '';
      const message =
        result.warnings.length > 0
          ? `${label} selesai (${result.onus.length} ONU${cleanupNote}) dengan catatan: ${result.warnings.join('; ')}`
          : `${label} selesai (${result.onus.length} ONU${cleanupNote}).`;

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
            commands: joinCommands(commands),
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
      if (syncType === 'full') this.failedFullSyncs.add(oltId);
      const finishedAt = new Date();
      const durationMs = finishedAt.getTime() - startedAt.getTime();
      const errorMsg = this.noteTelnetError(row, err);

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
            commands: joinCommands(commands),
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
      this.activeSyncs.delete(oltId);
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
    const dedupedItems = Array.from(dedupedMap.values(), withoutLiveDataIfDown);
    for (const item of dedupedItems) dedupedMap.set(item.onuKey, item);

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
    // Scans a month of history, so skip it when this sync carries no optical readings.
    const latestSamples: Awaited<ReturnType<HistoryService['getLatestOpticalSamplesByOlt']>> =
      dedupedItems.some((item) => item.rxPowerDbm !== null)
        ? await this.historyService.getLatestOpticalSamplesByOlt(oltId)
        : new Map();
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
            rxPowerDbm: sql`CASE WHEN excluded.status = 'ONLINE' THEN COALESCE(excluded.rx_power_dbm, ${onus.rxPowerDbm}) END`,
            txPowerDbm: sql`CASE WHEN excluded.status = 'ONLINE' THEN COALESCE(excluded.tx_power_dbm, ${onus.txPowerDbm}) END`,
            oltRxPowerDbm: sql`CASE WHEN excluded.status = 'ONLINE' THEN COALESCE(excluded.olt_rx_power_dbm, ${onus.oltRxPowerDbm}) END`,
            remoteIp: sql`CASE
              WHEN excluded.status <> 'ONLINE' THEN NULL
              WHEN excluded.remote_ip IS NOT NULL THEN excluded.remote_ip
              WHEN ${onus.serialNumber} <> '' AND excluded.serial_number <> '' AND UPPER(REPLACE(excluded.serial_number, '-', '')) <> UPPER(REPLACE(${onus.serialNumber}, '-', '')) THEN NULL
              ELSE ${onus.remoteIp}
            END`,
            wanInterfacesJson: sql`CASE
              WHEN jsonb_array_length(excluded.wan_interfaces_json) > 0 THEN excluded.wan_interfaces_json
              WHEN ${onus.serialNumber} <> '' AND excluded.serial_number <> '' AND UPPER(REPLACE(excluded.serial_number, '-', '')) <> UPPER(REPLACE(${onus.serialNumber}, '-', '')) THEN '[]'::jsonb
              WHEN excluded.status <> 'ONLINE' THEN (
                SELECT COALESCE(jsonb_agg(wan || ${JSON.stringify(DISCONNECTED_WAN)}::jsonb ORDER BY ord), '[]'::jsonb)
                FROM jsonb_array_elements(${onus.wanInterfacesJson}) WITH ORDINALITY AS t(wan, ord)
              )
              ELSE ${onus.wanInterfacesJson}
            END`,
            wanIpUpdatedAt: sql`CASE
              WHEN excluded.status <> 'ONLINE' THEN NULL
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
    if (!row || !row.enabled || !row.enableBgWanIp || row.syncMode === 'snmp_only' || this.isTelnetRejected(row)) {
      return 0;
    }

    const candidates = await this.db
      .select({ id: onus.id, onuKey: onus.onuKey })
      .from(onus)
      .where(
        and(
          eq(onus.oltId, oltId),
          eq(onus.status, 'ONLINE'),
          or(
            isNull(onus.wanIpUpdatedAt),
            // Bridge-mode ONUs never have an IP; asking every tick only costs OLT logins.
            and(
              isNull(onus.remoteIp),
              lt(onus.wanIpUpdatedAt, new Date(Date.now() - NO_IP_RECHECK_MS))
            )
          )
        )
      )
      .orderBy(sql`${onus.wanIpUpdatedAt} ASC NULLS FIRST`, asc(onus.id))
      .limit(batchSize);

    if (candidates.length === 0) return 0;

    const driver = this.driverFactory(this.oltRepo.toDriverConfig(row));
    const startedAt = new Date();
    let updatedCount = 0;
    const commands: string[] = [];

    try {
      // Run small batch inside ONE serialized Telnet session so OLT VTY slots are not churned per ONU.
      const resultMap = await this.queue.enqueue(oltId, 'LOW', () =>
        traceCommands(commands, () => driver.fetchWanIpBatch(candidates.map((c) => c.onuKey)))
      );

      for (const candidate of candidates) {
        const wan = resultMap.get(candidate.onuKey);
        if (!wan) continue;
        const now = new Date();
        // The ONU may have gone down (concurrent full sync) while this batch was running.
        await this.db
          .update(onus)
          .set({
            remoteIp: wan.remoteIp ?? sql`${onus.remoteIp}`,
            wanInterfacesJson:
              wan.wanInterfaces.length > 0 ? wan.wanInterfaces : sql`${onus.wanInterfacesJson}`,
            wanIpUpdatedAt: now,
            updatedAt: now
          })
          .where(and(eq(onus.id, candidate.id), eq(onus.status, 'ONLINE')));
        updatedCount += 1;
      }

      await this.logActivity({
        oltId,
        syncType: 'wan_ip_batch',
        protocolUsed: row.syncMode === 'mock' ? 'mock' : 'telnet',
        onuCount: updatedCount,
        message: `IP remote dibaca untuk ${updatedCount} ONU online.`,
        commands,
        startedAt
      });

      return updatedCount;
    } catch (err) {
      await this.logActivity({
        oltId,
        syncType: 'wan_ip_batch',
        protocolUsed: row.syncMode === 'mock' ? 'mock' : 'telnet',
        failed: true,
        onuCount: updatedCount,
        message: this.noteTelnetError(row, err),
        commands,
        startedAt
      });
      return updatedCount;
    }
  }

  /** Restarts one customer modem. Never retried: a second attempt could cut the customer off twice. */
  async restartOnu(onuId: number, confirmedKey: string): Promise<void> {
    const [row] = await this.db
      .select({ onu: onus, olt: olts })
      .from(onus)
      .innerJoin(olts, eq(onus.oltId, olts.id))
      .where(eq(onus.id, onuId))
      .limit(1);
    if (!row) throw new RestartRefusedError('ONU tidak ditemukan', 404);

    const { onu, olt } = row;
    if (onu.onuKey !== confirmedKey) {
      throw new RestartRefusedError('Data ONU sudah berubah. Muat ulang halaman lalu coba lagi.');
    }
    if (olt.syncMode === 'snmp_only') {
      throw new RestartRefusedError('Restart modem memerlukan Telnet, sedangkan OLT ini memakai mode SNMP saja');
    }
    if (onu.status !== 'ONLINE') {
      throw new RestartRefusedError('Modem sedang tidak online, jadi tidak bisa di-restart dari OLT');
    }
    const driver = this.driverFactory(this.oltRepo.toDriverConfig(olt));
    if (!driver.restartOnu) throw new RestartRefusedError('OLT ini belum mendukung restart modem');

    const waitMs = (this.lastRestartMs.get(onuId) ?? 0) + RESTART_COOLDOWN_MS - Date.now();
    if (waitMs > 0) {
      throw new RestartRefusedError(
        `Modem ini baru saja di-restart. Tunggu ${Math.ceil(waitMs / 1000)} detik lagi.`
      );
    }
    this.lastRestartMs.set(onuId, Date.now());

    const startedAt = new Date();
    const target = `${onu.onuKey} ${onu.name} (${onu.serialNumber})`;
    let failure: string | null = null;
    const commands: string[] = [];
    try {
      await this.queue.enqueue(olt.id, 'HIGH', () =>
        traceCommands(commands, () => driver.restartOnu!(onu.onuKey, onu.serialNumber))
      );
    } catch (err) {
      failure = this.noteTelnetError(olt, err);
    }
    await this.logActivity({
      oltId: olt.id,
      syncType: 'onu_restart',
      protocolUsed: olt.syncMode === 'mock' ? 'mock' : 'telnet',
      failed: failure !== null,
      onuCount: 1,
      message: failure ? `${target}: ${failure}` : target,
      commands,
      startedAt
    });
    if (failure) throw new Error(failure);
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

    this.lastLiveRefreshMs.set(olt.id, Date.now());
    const commands: string[] = [];
    const single = await this.queue
      .enqueue(olt.id, 'HIGH', () => traceCommands(commands, () => driver.fetchSingleOnu(onu.onuKey)))
      .catch(async (err: unknown) => {
        await this.logActivity({
          oltId: olt.id,
          syncType: 'single_onu',
          protocolUsed: olt.syncMode,
          failed: true,
          onuCount: 1,
          message: `${onu.onuKey} ${onu.name}: ${(err as Error).message}`,
          commands,
          startedAt
        });
        throw err;
      });

    const now = new Date();
    const patch = single.onu;
    const nextStatus = (patch.status ?? onu.status) as OnuStatus;
    const isOnline = nextStatus === 'ONLINE';
    const nextRx = !isOnline ? null : patch.rxPowerDbm !== undefined ? patch.rxPowerDbm : onu.rxPowerDbm;
    const nextTx = !isOnline ? null : patch.txPowerDbm !== undefined ? patch.txPowerDbm : onu.txPowerDbm;
    const nextOltRx = !isOnline ? null : patch.oltRxPowerDbm !== undefined ? patch.oltRxPowerDbm : onu.oltRxPowerDbm;
    const nextRemoteIp = !isOnline
      ? null
      : patch.remoteIp !== undefined
        ? patch.remoteIp
        : onu.remoteIp;
    const knownWans =
      patch.wanInterfaces && patch.wanInterfaces.length > 0
        ? patch.wanInterfaces
        : onu.wanInterfacesJson;
    const nextWans = isOnline ? knownWans : disconnectWans(knownWans);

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
        wanIpUpdatedAt: !isOnline ? null : nextRemoteIp ? now : onu.wanIpUpdatedAt,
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

    await this.logActivity({
      oltId: olt.id,
      syncType: 'single_onu',
      protocolUsed: single.protocolUsed,
      onuCount: 1,
      message: `${onu.onuKey} ${patch.name ?? onu.name}: ${nextStatus}`,
      commands,
      startedAt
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
