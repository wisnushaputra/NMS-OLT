import { createOltSchema, updateOltSchema } from '@nms-olt/shared';
import type { FastifyInstance } from 'fastify';
import type { OltRepository } from '../services/olt-repository.js';
import type { SyncService } from '../services/sync-service.js';
import type { UnconfiguredService } from '../services/unconfigured-service.js';

export function registerOltRoutes(
  app: FastifyInstance,
  oltRepo: OltRepository,
  syncService: SyncService,
  unconfiguredService: UnconfiguredService
): void {
  app.get('/api/olts', async () => {
    const items = await oltRepo.listSummaries();
    return { items };
  });

  app.post('/api/olts', async (request, reply) => {
    const parsed = createOltSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: 'Data OLT tidak valid',
        issues: parsed.error.issues
      });
    }
    const created = await oltRepo.create(parsed.data);
    return reply.status(201).send({ item: created });
  });

  app.patch('/api/olts/:id', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    if (!Number.isInteger(id) || id <= 0) {
      return reply.status(400).send({ error: 'ID OLT tidak valid' });
    }
    const parsed = updateOltSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: 'Data pembaruan OLT tidak valid',
        issues: parsed.error.issues
      });
    }
    const updated = await oltRepo.update(id, parsed.data);
    if (!updated) {
      return reply.status(404).send({ error: 'OLT tidak ditemukan' });
    }
    return { item: updated };
  });

  app.delete('/api/olts/:id', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    if (!Number.isInteger(id) || id <= 0) {
      return reply.status(400).send({ error: 'ID OLT tidak valid' });
    }
    const ok = await oltRepo.delete(id);
    if (!ok) {
      return reply.status(404).send({ error: 'OLT tidak ditemukan' });
    }
    return { ok: true };
  });

  app.post('/api/olts/:id/test', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    if (!Number.isInteger(id) || id <= 0) {
      return reply.status(400).send({ error: 'ID OLT tidak valid' });
    }
    try {
      const result = await syncService.testConnection(id);
      return result;
    } catch (err) {
      return reply.status(404).send({ error: (err as Error).message });
    }
  });

  app.post('/api/olts/:id/sync', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    if (!Number.isInteger(id) || id <= 0) {
      return reply.status(400).send({ error: 'ID OLT tidak valid' });
    }
    try {
      const result = await syncService.syncOltInventory(id);
      // The scheduler never uses Telnet, so a manual sync is what reads the Telnet-only data.
      if (result.ok && result.protocolUsed !== 'skipped') {
        await unconfiguredService.scanOlt(id);
        await syncService.runWanIpBatch(id);
      }
      return result;
    } catch (err) {
      return reply.status(404).send({ error: (err as Error).message });
    }
  });

  app.post('/api/olts/seed-mock', async () => {
    const result = await syncService.seedMockOlts();
    return result;
  });
}
