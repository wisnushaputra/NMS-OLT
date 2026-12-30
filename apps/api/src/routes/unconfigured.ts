import { unconfiguredScanSchema, type UnconfiguredOnuResponse } from '@nms-olt/shared';
import type { FastifyInstance } from 'fastify';
import type { UnconfiguredService } from '../services/unconfigured-service.js';

export function registerUnconfiguredRoutes(
  app: FastifyInstance,
  service: UnconfiguredService
): void {
  app.get('/api/unconfigured-onus', async (): Promise<UnconfiguredOnuResponse> => service.list());

  app.post(
    '/api/unconfigured-onus/scan',
    async (request, reply): Promise<UnconfiguredOnuResponse | void> => {
      const parsed = unconfiguredScanSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.status(400).send({
          error: 'Parameter pemindaian tidak valid',
          issues: parsed.error.issues
        });
      }
      await service.scanNow(parsed.data.oltId);
      return service.list();
    }
  );
}
