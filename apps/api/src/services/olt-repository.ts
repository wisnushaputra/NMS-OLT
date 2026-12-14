import type { OltDriverConfig } from '@nms-olt/olt-drivers';
import type {
  CreateOltInput,
  OltBrand,
  OltModelProfile,
  OltSummary,
  SyncJobStatus,
  SyncMode,
  UpdateOltInput
} from '@nms-olt/shared';
import { asc, eq, sql } from 'drizzle-orm';
import type { AppDb } from '../db/client.js';
import { olts, onus } from '../db/schema.js';
import { decryptSecret, encryptSecret } from '../security/crypto.js';

type OltRow = typeof olts.$inferSelect;

export class OltRepository {
  constructor(
    private readonly db: AppDb,
    private readonly appSecret: string
  ) {}

  private toSummary(
    row: OltRow,
    stats: {
      onuCount: number;
      onlineCount: number;
      losCount: number;
      dyingGaspCount: number;
      offlineCount: number;
    }
  ): OltSummary {
    return {
      id: row.id,
      name: row.name,
      brand: row.brand as OltBrand,
      modelProfile: row.modelProfile as OltModelProfile,
      host: row.host,
      syncMode: row.syncMode as SyncMode,
      snmpPort: row.snmpPort,
      snmpVersion: row.snmpVersion,
      hasSnmpCommunity: Boolean(row.snmpCommunityEnc),
      telnetPort: row.telnetPort,
      hasTelnetUsername: Boolean(row.telnetUsernameEnc),
      hasTelnetPassword: Boolean(row.telnetPasswordEnc),
      hasTelnetEnablePassword: Boolean(row.telnetEnablePasswordEnc),
      wanIpCommandTemplate: row.wanIpCommandTemplate ?? null,
      pollIntervalSec: row.pollIntervalSec,
      enableBgWanIp: row.enableBgWanIp,
      enabled: row.enabled,
      lastSyncAt: row.lastSyncAt ? row.lastSyncAt.toISOString() : null,
      lastSyncStatus: (row.lastSyncStatus as SyncJobStatus | null) ?? null,
      lastSyncError: row.lastSyncError ?? null,
      onuCount: stats.onuCount,
      onlineCount: stats.onlineCount,
      losCount: stats.losCount,
      dyingGaspCount: stats.dyingGaspCount,
      offlineCount: stats.offlineCount,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString()
    };
  }

  async listSummaries(): Promise<OltSummary[]> {
    const rows = await this.db.select().from(olts).orderBy(asc(olts.id));
    const countsRows = await this.db
      .select({
        oltId: onus.oltId,
        total: sql<number>`count(*)::int`,
        online: sql<number>`count(*) filter (where ${onus.status} = 'ONLINE')::int`,
        los: sql<number>`count(*) filter (where ${onus.status} = 'LOS')::int`,
        dyingGasp: sql<number>`count(*) filter (where ${onus.status} = 'DYING_GASP')::int`,
        offline: sql<number>`count(*) filter (where ${onus.status} = 'OFFLINE')::int`
      })
      .from(onus)
      .groupBy(onus.oltId);

    const statsMap = new Map(
      countsRows.map((c) => [
        c.oltId,
        {
          onuCount: c.total,
          onlineCount: c.online,
          losCount: c.los,
          dyingGaspCount: c.dyingGasp,
          offlineCount: c.offline
        }
      ])
    );

    return rows.map((row) =>
      this.toSummary(
        row,
        statsMap.get(row.id) ?? {
          onuCount: 0,
          onlineCount: 0,
          losCount: 0,
          dyingGaspCount: 0,
          offlineCount: 0
        }
      )
    );
  }

  async getSummaryById(id: number): Promise<OltSummary | null> {
    const [row] = await this.db.select().from(olts).where(eq(olts.id, id)).limit(1);
    if (!row) return null;

    const [countsRow] = await this.db
      .select({
        total: sql<number>`count(*)::int`,
        online: sql<number>`count(*) filter (where ${onus.status} = 'ONLINE')::int`,
        los: sql<number>`count(*) filter (where ${onus.status} = 'LOS')::int`,
        dyingGasp: sql<number>`count(*) filter (where ${onus.status} = 'DYING_GASP')::int`,
        offline: sql<number>`count(*) filter (where ${onus.status} = 'OFFLINE')::int`
      })
      .from(onus)
      .where(eq(onus.oltId, id));

    return this.toSummary(row, {
      onuCount: countsRow?.total ?? 0,
      onlineCount: countsRow?.online ?? 0,
      losCount: countsRow?.los ?? 0,
      dyingGaspCount: countsRow?.dyingGasp ?? 0,
      offlineCount: countsRow?.offline ?? 0
    });
  }

  async getRowById(id: number): Promise<OltRow | null> {
    const [row] = await this.db.select().from(olts).where(eq(olts.id, id)).limit(1);
    return row ?? null;
  }

  toDriverConfig(row: OltRow): OltDriverConfig {
    return {
      id: row.id,
      name: row.name,
      brand: row.brand as OltBrand,
      modelProfile: row.modelProfile as OltModelProfile,
      host: row.host,
      syncMode: row.syncMode as SyncMode,
      snmpPort: row.snmpPort,
      snmpVersion: row.snmpVersion,
      snmpCommunity: row.snmpCommunityEnc
        ? decryptSecret(row.snmpCommunityEnc, this.appSecret)
        : null,
      telnetPort: row.telnetPort,
      telnetUsername: row.telnetUsernameEnc
        ? decryptSecret(row.telnetUsernameEnc, this.appSecret)
        : null,
      telnetPassword: row.telnetPasswordEnc
        ? decryptSecret(row.telnetPasswordEnc, this.appSecret)
        : null,
      telnetEnablePassword: row.telnetEnablePasswordEnc
        ? decryptSecret(row.telnetEnablePasswordEnc, this.appSecret)
        : null,
      wanIpCommandTemplate: row.wanIpCommandTemplate ?? null
    };
  }

  async create(input: CreateOltInput): Promise<OltSummary> {
    const enc = (val: string | null | undefined): string | null =>
      val && val.length > 0 ? encryptSecret(val, this.appSecret) : null;

    const [inserted] = await this.db
      .insert(olts)
      .values({
        name: input.name,
        brand: input.brand,
        modelProfile: input.modelProfile,
        host: input.host,
        syncMode: input.syncMode,
        snmpPort: input.snmpPort,
        snmpVersion: input.snmpVersion,
        snmpCommunityEnc: enc(input.snmpCommunity),
        telnetPort: input.telnetPort,
        telnetUsernameEnc: enc(input.telnetUsername),
        telnetPasswordEnc: enc(input.telnetPassword),
        telnetEnablePasswordEnc: enc(input.telnetEnablePassword),
        wanIpCommandTemplate: input.wanIpCommandTemplate || null,
        pollIntervalSec: input.pollIntervalSec,
        enableBgWanIp: input.enableBgWanIp,
        enabled: input.enabled
      })
      .returning();

    if (!inserted) {
      throw new Error('Failed to insert OLT');
    }

    return this.toSummary(inserted, {
      onuCount: 0,
      onlineCount: 0,
      losCount: 0,
      dyingGaspCount: 0,
      offlineCount: 0
    });
  }

  async update(id: number, input: UpdateOltInput): Promise<OltSummary | null> {
    const existing = await this.getRowById(id);
    if (!existing) return null;

    const updateValues: Partial<typeof olts.$inferInsert> = {
      updatedAt: new Date()
    };

    if (input.name !== undefined) updateValues.name = input.name;
    if (input.brand !== undefined) updateValues.brand = input.brand;
    if (input.modelProfile !== undefined) updateValues.modelProfile = input.modelProfile;
    if (input.host !== undefined) updateValues.host = input.host;
    if (input.syncMode !== undefined) updateValues.syncMode = input.syncMode;
    if (input.snmpPort !== undefined) updateValues.snmpPort = input.snmpPort;
    if (input.snmpVersion !== undefined) updateValues.snmpVersion = input.snmpVersion;
    if (input.telnetPort !== undefined) updateValues.telnetPort = input.telnetPort;
    if (input.wanIpCommandTemplate !== undefined) {
      updateValues.wanIpCommandTemplate = input.wanIpCommandTemplate || null;
    }
    if (input.pollIntervalSec !== undefined) updateValues.pollIntervalSec = input.pollIntervalSec;
    if (input.enableBgWanIp !== undefined) updateValues.enableBgWanIp = input.enableBgWanIp;
    if (input.enabled !== undefined) updateValues.enabled = input.enabled;

    if (input.snmpCommunity !== undefined && input.snmpCommunity !== null && input.snmpCommunity !== '') {
      updateValues.snmpCommunityEnc = encryptSecret(input.snmpCommunity, this.appSecret);
    }
    if (input.telnetUsername !== undefined && input.telnetUsername !== null && input.telnetUsername !== '') {
      updateValues.telnetUsernameEnc = encryptSecret(input.telnetUsername, this.appSecret);
    }
    if (input.telnetPassword !== undefined && input.telnetPassword !== null && input.telnetPassword !== '') {
      updateValues.telnetPasswordEnc = encryptSecret(input.telnetPassword, this.appSecret);
    }
    if (
      input.telnetEnablePassword !== undefined &&
      input.telnetEnablePassword !== null &&
      input.telnetEnablePassword !== ''
    ) {
      updateValues.telnetEnablePasswordEnc = encryptSecret(input.telnetEnablePassword, this.appSecret);
    }

    await this.db.update(olts).set(updateValues).where(eq(olts.id, id));
    return this.getSummaryById(id);
  }

  async delete(id: number): Promise<boolean> {
    const deleted = await this.db.delete(olts).where(eq(olts.id, id)).returning({ id: olts.id });
    return deleted.length > 0;
  }
}
