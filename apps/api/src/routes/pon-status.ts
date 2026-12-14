import {
  classifyOltHealth,
  classifyPonPortHealth,
  ponStatusQuerySchema,
  type OltBrand,
  type OltModelProfile,
  type OltPonHealthRecord,
  type OltPonOverviewResponse,
  type PonPortHealth,
  type PonPortStatusRecord,
  type SyncJobStatus,
  type SyncMode
} from '@nms-olt/shared';
import { and, asc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { AppDb } from '../db/client.js';
import { olts, onus } from '../db/schema.js';

const HEALTH_ORDER: Record<PonPortHealth, number> = {
  PON_DOWN: 0,
  DEGRADED: 1,
  HEALTHY: 2
};

export function registerPonStatusRoutes(app: FastifyInstance, db: AppDb): void {
  app.get('/api/olts/pon-status', async (request, reply): Promise<OltPonOverviewResponse | void> => {
    const parsed = ponStatusQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.status(400).send({
        error: 'Parameter query status PON tidak valid',
        issues: parsed.error.issues
      });
    }

    const q = parsed.data;
    const oltFilters: SQL[] = [];
    if (q.oltId) oltFilters.push(eq(olts.id, q.oltId));
    if (q.brand) oltFilters.push(eq(olts.brand, q.brand));

    const oltRows = await db
      .select()
      .from(olts)
      .where(oltFilters.length > 0 ? and(...oltFilters) : undefined)
      .orderBy(asc(olts.id));

    if (oltRows.length === 0) {
      return {
        summary: {
          totalOlts: 0,
          oltDownCount: 0,
          oltDegradedCount: 0,
          totalPons: 0,
          downPons: 0,
          degradedPons: 0,
          healthyPons: 0
        },
        olts: []
      };
    }

    const oltIds = oltRows.map((o) => o.id);
    const ponAggRows = await db
      .select({
        oltId: onus.oltId,
        frame: onus.frame,
        slot: onus.slot,
        port: onus.port,
        totalOnus: sql<number>`count(*)::int`,
        onlineCount: sql<number>`count(*) filter (where ${onus.status} = 'ONLINE')::int`,
        losCount: sql<number>`count(*) filter (where ${onus.status} = 'LOS')::int`,
        dyingGaspCount: sql<number>`count(*) filter (where ${onus.status} = 'DYING_GASP')::int`,
        offlineCount: sql<number>`count(*) filter (where ${onus.status} = 'OFFLINE')::int`,
        criticalOpticalCount: sql<number>`count(*) filter (where ${onus.rxPowerDbm} is not null and ${onus.rxPowerDbm} <= -28.0)::int`,
        avgRxPowerDbm: sql<number | null>`avg(${onus.rxPowerDbm})`
      })
      .from(onus)
      .where(inArray(onus.oltId, oltIds))
      .groupBy(onus.oltId, onus.frame, onus.slot, onus.port)
      .orderBy(asc(onus.oltId), asc(onus.frame), asc(onus.slot), asc(onus.port));

    const ponsByOlt = new Map<number, PonPortStatusRecord[]>();
    for (const row of ponAggRows) {
      const ponKey = `${row.frame}/${row.slot}/${row.port}`;
      const classified = classifyPonPortHealth({
        totalOnus: row.totalOnus,
        onlineCount: row.onlineCount,
        losCount: row.losCount,
        dyingGaspCount: row.dyingGaspCount,
        offlineCount: row.offlineCount,
        criticalOpticalCount: row.criticalOpticalCount
      });

      const avgRx =
        row.avgRxPowerDbm !== null && Number.isFinite(Number(row.avgRxPowerDbm))
          ? Number(Number(row.avgRxPowerDbm).toFixed(2))
          : null;

      const list = ponsByOlt.get(row.oltId) ?? [];
      list.push({
        oltId: row.oltId,
        ponKey,
        frame: row.frame,
        slot: row.slot,
        port: row.port,
        totalOnus: row.totalOnus,
        onlineCount: row.onlineCount,
        losCount: row.losCount,
        dyingGaspCount: row.dyingGaspCount,
        offlineCount: row.offlineCount,
        criticalOpticalCount: row.criticalOpticalCount,
        avgRxPowerDbm: avgRx,
        health: classified.health,
        downIndication: classified.downIndication
      });
      ponsByOlt.set(row.oltId, list);
    }

    let oltDownCount = 0;
    let oltDegradedCount = 0;
    let totalPons = 0;
    let downPons = 0;
    let degradedPons = 0;
    let healthyPons = 0;

    const allOltRecords: OltPonHealthRecord[] = oltRows.map((olt) => {
      const pons = (ponsByOlt.get(olt.id) ?? []).sort((a, b) => {
        const hDiff = HEALTH_ORDER[a.health] - HEALTH_ORDER[b.health];
        if (hDiff !== 0) return hDiff;
        if (a.frame !== b.frame) return a.frame - b.frame;
        if (a.slot !== b.slot) return a.slot - b.slot;
        return a.port - b.port;
      });

      let oltTotalOnus = 0;
      let oltOnlineCount = 0;
      let oltDownPons = 0;
      let oltDegradedPons = 0;
      let oltHealthyPons = 0;

      for (const p of pons) {
        oltTotalOnus += p.totalOnus;
        oltOnlineCount += p.onlineCount;
        if (p.health === 'PON_DOWN') oltDownPons += 1;
        else if (p.health === 'DEGRADED') oltDegradedPons += 1;
        else oltHealthyPons += 1;
      }

      const lastSyncStatus = (olt.lastSyncStatus as SyncJobStatus | null) ?? null;
      const oltHealth = classifyOltHealth({
        lastSyncStatus,
        totalPons: pons.length,
        downPons: oltDownPons,
        degradedPons: oltDegradedPons,
        totalOnus: oltTotalOnus,
        onlineCount: oltOnlineCount
      });

      if (oltHealth === 'DOWN') oltDownCount += 1;
      else if (oltHealth === 'DEGRADED') oltDegradedCount += 1;

      totalPons += pons.length;
      downPons += oltDownPons;
      degradedPons += oltDegradedPons;
      healthyPons += oltHealthyPons;

      return {
        oltId: olt.id,
        oltName: olt.name,
        brand: olt.brand as OltBrand,
        modelProfile: olt.modelProfile as OltModelProfile,
        host: olt.host,
        syncMode: olt.syncMode as SyncMode,
        enabled: olt.enabled,
        lastSyncAt: olt.lastSyncAt ? olt.lastSyncAt.toISOString() : null,
        lastSyncStatus,
        lastSyncError: olt.lastSyncError ?? null,
        oltHealth,
        totalOnus: oltTotalOnus,
        onlineCount: oltOnlineCount,
        totalPons: pons.length,
        downPons: oltDownPons,
        degradedPons: oltDegradedPons,
        healthyPons: oltHealthyPons,
        pons
      };
    });

    const filteredOlts = allOltRecords
      .map((olt) => {
        if (!q.ponHealth) return olt;
        return {
          ...olt,
          pons: olt.pons.filter((p) => p.health === q.ponHealth)
        };
      })
      .filter((olt) => (!q.ponHealth ? true : olt.pons.length > 0))
      .sort((a, b) => {
        if (a.oltHealth === 'DOWN' && b.oltHealth !== 'DOWN') return -1;
        if (b.oltHealth === 'DOWN' && a.oltHealth !== 'DOWN') return 1;
        if (b.downPons !== a.downPons) return b.downPons - a.downPons;
        if (b.degradedPons !== a.degradedPons) return b.degradedPons - a.degradedPons;
        return a.oltId - b.oltId;
      });

    return {
      summary: {
        totalOlts: allOltRecords.length,
        oltDownCount,
        oltDegradedCount,
        totalPons,
        downPons,
        degradedPons,
        healthyPons
      },
      olts: filteredOlts
    };
  });
}
