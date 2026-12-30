import { syncLogQuerySchema, type OltBrand, type SyncJobStatus, type SyncLogRecord, type SyncType } from '@nms-olt/shared';
import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { AppDb } from '../db/client.js';
import { olts, onus, syncLogs } from '../db/schema.js';

export function registerSyncLogRoutes(
  app: FastifyInstance,
  db: AppDb,
  dbDriver: 'postgres' | 'pglite',
  syncConcurrency = 4
): void {
  app.get('/api/health', async () => {
    const [[oltCountRow], [onuCountRow]] = await Promise.all([
      db.select({ count: sql<number>`count(*)::int` }).from(olts),
      db.select({ count: sql<number>`count(*)::int` }).from(onus)
    ]);

    return {
      ok: true,
      dbDriver,
      syncConcurrency,
      totalOlts: oltCountRow?.count ?? 0,
      totalOnus: onuCountRow?.count ?? 0,
      timestamp: new Date().toISOString()
    };
  });

  app.get('/api/sync-logs', async (request, reply) => {
    const parsed = syncLogQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.status(400).send({
        error: 'Parameter query log tidak valid',
        issues: parsed.error.issues
      });
    }

    const q = parsed.data;
    const pattern = q.search ? `%${q.search.replace(/[\\%_]/g, '\\$&')}%` : null;
    const rows = await db
      .select({
        log: syncLogs,
        oltName: olts.name,
        oltBrand: olts.brand
      })
      .from(syncLogs)
      .innerJoin(olts, eq(syncLogs.oltId, olts.id))
      .where(
        and(
          q.oltId ? eq(syncLogs.oltId, q.oltId) : undefined,
          q.syncType ? eq(syncLogs.syncType, q.syncType) : undefined,
          q.status ? eq(syncLogs.status, q.status) : undefined,
          pattern ? or(ilike(syncLogs.message, pattern), ilike(syncLogs.commands, pattern)) : undefined
        )
      )
      .orderBy(desc(syncLogs.startedAt), desc(syncLogs.id))
      .limit(q.limit);

    const items: SyncLogRecord[] = rows.map(({ log, oltName, oltBrand }) => ({
      id: log.id,
      oltId: log.oltId,
      oltName,
      oltBrand: oltBrand as OltBrand,
      syncType: log.syncType as SyncType,
      protocolUsed: log.protocolUsed,
      status: log.status as SyncJobStatus,
      onuCount: log.onuCount,
      durationMs: log.durationMs ?? null,
      message: log.message ?? null,
      commands: log.commands ? log.commands.split('\n') : [],
      startedAt: log.startedAt.toISOString(),
      finishedAt: log.finishedAt ? log.finishedAt.toISOString() : null
    }));

    return { items };
  });
}
