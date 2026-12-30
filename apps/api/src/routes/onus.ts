import {
  classifyOpticalPower,
  onuHistoryQuerySchema,
  onuQuerySchema,
  onuRestartSchema,
  type OltBrand,
  type OnuListResponse,
  type OnuRecord,
  type OnuStatus,
  type SyncMode
} from '@nms-olt/shared';
import { and, asc, desc, eq, ilike, isNotNull, isNull, lte, or, sql, type SQL } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { AppDb } from '../db/client.js';
import { olts, onus } from '../db/schema.js';
import type { HistoryService } from '../services/history-service.js';
import { RestartRefusedError, type SyncService } from '../services/sync-service.js';

export function registerOnuRoutes(
  app: FastifyInstance,
  db: AppDb,
  syncService: SyncService,
  historyService: HistoryService
): void {
  app.get('/api/onus', async (request, reply): Promise<OnuListResponse | void> => {
    const parsed = onuQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.status(400).send({
        error: 'Parameter query ONU tidak valid',
        issues: parsed.error.issues
      });
    }

    const q = parsed.data;
    const baseFilters: SQL[] = [];

    if (q.oltId) {
      baseFilters.push(eq(onus.oltId, q.oltId));
    }
    if (q.brand) {
      baseFilters.push(eq(olts.brand, q.brand));
    }
    if (q.search && q.search.length > 0) {
      const pattern = `%${q.search}%`;
      const searchExpr = or(
        ilike(onus.name, pattern),
        ilike(onus.description, pattern),
        ilike(onus.serialNumber, pattern),
        ilike(onus.rawSnHex, pattern),
        ilike(onus.onuKey, pattern),
        ilike(onus.remoteIp, pattern),
        ilike(olts.name, pattern)
      );
      if (searchExpr) baseFilters.push(searchExpr);
    }

    const fullFilters: SQL[] = [...baseFilters];
    if (q.status) {
      fullFilters.push(eq(onus.status, q.status));
    }
    if (q.opticalHealth === 'critical') {
      fullFilters.push(lte(onus.rxPowerDbm, -28.0));
    } else if (q.opticalHealth === 'warning') {
      const warnExpr = or(
        and(sql`${onus.rxPowerDbm} <= -25.0`, sql`${onus.rxPowerDbm} > -28.0`),
        sql`${onus.rxPowerDbm} > -8.0`
      );
      if (warnExpr) fullFilters.push(warnExpr);
    } else if (q.opticalHealth === 'normal') {
      fullFilters.push(and(sql`${onus.rxPowerDbm} > -25.0`, sql`${onus.rxPowerDbm} <= -8.0`)!);
    } else if (q.opticalHealth === 'unknown') {
      fullFilters.push(isNull(onus.rxPowerDbm));
    }

    const baseWhere = baseFilters.length > 0 ? and(...baseFilters) : undefined;
    const fullWhere = fullFilters.length > 0 ? and(...fullFilters) : undefined;

    const [countsRow] = await db
      .select({
        total: sql<number>`count(*)::int`,
        online: sql<number>`count(*) filter (where ${onus.status} = 'ONLINE')::int`,
        los: sql<number>`count(*) filter (where ${onus.status} = 'LOS')::int`,
        dyingGasp: sql<number>`count(*) filter (where ${onus.status} = 'DYING_GASP')::int`,
        offline: sql<number>`count(*) filter (where ${onus.status} = 'OFFLINE')::int`,
        criticalOptical: sql<number>`count(*) filter (where ${onus.rxPowerDbm} is not null and ${onus.rxPowerDbm} <= -28.0)::int`
      })
      .from(onus)
      .innerJoin(olts, eq(onus.oltId, olts.id))
      .where(baseWhere);

    const hasFilteredCriteria = Boolean(q.status || q.opticalHealth);
    let total = countsRow?.total ?? 0;
    if (hasFilteredCriteria) {
      const [filteredTotalRow] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(onus)
        .innerJoin(olts, eq(onus.oltId, olts.id))
        .where(fullWhere);
      total = filteredTotalRow?.count ?? 0;
    }
    const totalPages = Math.max(1, Math.ceil(total / q.pageSize));
    const offset = (q.page - 1) * q.pageSize;

    const sortCol =
      q.sortBy === 'name'
        ? onus.name
        : q.sortBy === 'rxPowerDbm'
          ? onus.rxPowerDbm
          : q.sortBy === 'status'
            ? onus.status
            : q.sortBy === 'updatedAt'
              ? onus.updatedAt
              : onus.onuKey;
    const dir = q.sortDir === 'desc' ? desc : asc;
    // ONU keys are text; order by their numeric parts so 0/1/0:2 comes before 0/1/0:10.
    const orderBy =
      sortCol === onus.onuKey
        ? [olts.name, onus.frame, onus.slot, onus.port, onus.onuNumber].map((col) => dir(col))
        : [dir(sortCol)];

    const rows = await db
      .select({
        onu: onus,
        oltName: olts.name,
        oltBrand: olts.brand,
        oltSyncMode: olts.syncMode
      })
      .from(onus)
      .innerJoin(olts, eq(onus.oltId, olts.id))
      .where(fullWhere)
      .orderBy(...orderBy, asc(onus.id))
      .limit(q.pageSize)
      .offset(offset);

    const items: OnuRecord[] = rows.map(({ onu, oltName, oltBrand, oltSyncMode }) => ({
      id: onu.id,
      oltId: onu.oltId,
      oltName,
      oltBrand: oltBrand as OltBrand,
      oltSyncMode: oltSyncMode as SyncMode,
      onuKey: onu.onuKey,
      frame: onu.frame,
      slot: onu.slot,
      port: onu.port,
      onuNumber: onu.onuNumber,
      name: onu.name,
      description: onu.description,
      serialNumber: onu.serialNumber,
      rawSnHex: onu.rawSnHex ?? null,
      rxPowerDbm: onu.rxPowerDbm ?? null,
      txPowerDbm: onu.txPowerDbm ?? null,
      oltRxPowerDbm: onu.oltRxPowerDbm ?? null,
      opticalHealth: classifyOpticalPower(onu.rxPowerDbm),
      remoteIp: onu.remoteIp ?? null,
      wanInterfaces: onu.wanInterfacesJson ?? [],
      status: onu.status as OnuStatus,
      rawStatus: onu.rawStatus ?? null,
      lastDownCause: onu.lastDownCause ?? null,
      wanIpUpdatedAt: onu.wanIpUpdatedAt ? onu.wanIpUpdatedAt.toISOString() : null,
      lastSeenAt: onu.lastSeenAt ? onu.lastSeenAt.toISOString() : null,
      updatedAt: onu.updatedAt.toISOString()
    }));

    return {
      items,
      total,
      page: q.page,
      pageSize: q.pageSize,
      totalPages,
      counts: {
        total: countsRow?.total ?? 0,
        online: countsRow?.online ?? 0,
        los: countsRow?.los ?? 0,
        dyingGasp: countsRow?.dyingGasp ?? 0,
        offline: countsRow?.offline ?? 0,
        criticalOptical: countsRow?.criticalOptical ?? 0
      }
    };
  });

  app.get('/api/onus/:id', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    if (!Number.isInteger(id) || id <= 0) {
      return reply.status(400).send({ error: 'ID ONU tidak valid' });
    }

    const [row] = await db
      .select({
        onu: onus,
        oltName: olts.name,
        oltBrand: olts.brand,
        oltSyncMode: olts.syncMode
      })
      .from(onus)
      .innerJoin(olts, eq(onus.oltId, olts.id))
      .where(eq(onus.id, id))
      .limit(1);

    if (!row) {
      return reply.status(404).send({ error: 'ONU tidak ditemukan' });
    }

    const { onu, oltName, oltBrand, oltSyncMode } = row;
    const item: OnuRecord = {
      id: onu.id,
      oltId: onu.oltId,
      oltName,
      oltBrand: oltBrand as OltBrand,
      oltSyncMode: oltSyncMode as SyncMode,
      onuKey: onu.onuKey,
      frame: onu.frame,
      slot: onu.slot,
      port: onu.port,
      onuNumber: onu.onuNumber,
      name: onu.name,
      description: onu.description,
      serialNumber: onu.serialNumber,
      rawSnHex: onu.rawSnHex ?? null,
      rxPowerDbm: onu.rxPowerDbm ?? null,
      txPowerDbm: onu.txPowerDbm ?? null,
      oltRxPowerDbm: onu.oltRxPowerDbm ?? null,
      opticalHealth: classifyOpticalPower(onu.rxPowerDbm),
      remoteIp: onu.remoteIp ?? null,
      wanInterfaces: onu.wanInterfacesJson ?? [],
      status: onu.status as OnuStatus,
      rawStatus: onu.rawStatus ?? null,
      lastDownCause: onu.lastDownCause ?? null,
      wanIpUpdatedAt: onu.wanIpUpdatedAt ? onu.wanIpUpdatedAt.toISOString() : null,
      lastSeenAt: onu.lastSeenAt ? onu.lastSeenAt.toISOString() : null,
      updatedAt: onu.updatedAt.toISOString()
    };

    return { item };
  });

  app.post('/api/onus/:id/refresh', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    if (!Number.isInteger(id) || id <= 0) {
      return reply.status(400).send({ error: 'ID ONU tidak valid' });
    }
    try {
      const item = await syncService.refreshSingleOnu(id);
      return { item };
    } catch (err) {
      const msg = (err as Error).message;
      const statusCode = msg.includes('tidak ditemukan') ? 404 : 502;
      return reply.status(statusCode).send({ error: msg });
    }
  });

  app.post('/api/onus/:id/restart', async (request, reply) => {
    // CORS is open for reads; without this any website an operator visits could restart modems.
    const { origin, host } = request.headers;
    const allowedHosts = [host, request.headers['x-forwarded-host']];
    if (origin && !allowedHosts.includes(origin.replace(/^https?:\/\//, ''))) {
      return reply.status(403).send({ error: 'Restart hanya bisa dilakukan dari halaman NMS' });
    }
    const id = Number((request.params as { id: string }).id);
    const parsed = onuRestartSchema.safeParse(request.body);
    if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
      return reply.status(400).send({ error: 'Permintaan restart tidak valid' });
    }
    try {
      await syncService.restartOnu(id, parsed.data.onuKey);
      return { ok: true };
    } catch (err) {
      const statusCode = err instanceof RestartRefusedError ? err.statusCode : 502;
      return reply.status(statusCode).send({ error: (err as Error).message });
    }
  });

  app.get('/api/onus/:id/history', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    if (!Number.isInteger(id) || id <= 0) {
      return reply.status(400).send({ error: 'ID ONU tidak valid' });
    }

    const parsedQuery = onuHistoryQuerySchema.safeParse(request.query);
    if (!parsedQuery.success) {
      return reply.status(400).send({
        error: 'Parameter rentang hari tidak valid',
        issues: parsedQuery.error.issues
      });
    }

    const history = await historyService.getOnuHistory(id, parsedQuery.data.days);
    if (!history) {
      return reply.status(404).send({ error: 'ONU tidak ditemukan' });
    }
    return history;
  });
}
