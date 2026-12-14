import {
  detectDuplicates,
  duplicateQuerySchema,
  extractEffectivePppoeUsername,
  type DuplicateDetectionResponse,
  type DuplicateOnuMember,
  type OltBrand,
  type OnuStatus
} from '@nms-olt/shared';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { AppDb } from '../db/client.js';
import { olts, onus } from '../db/schema.js';

export function registerDuplicateRoutes(app: FastifyInstance, db: AppDb): void {
  app.get('/api/duplicates', async (request, reply): Promise<DuplicateDetectionResponse | void> => {
    const parsed = duplicateQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.status(400).send({
        error: 'Parameter query duplikat tidak valid',
        issues: parsed.error.issues
      });
    }

    const rows = await db
      .select({
        id: onus.id,
        oltId: onus.oltId,
        oltName: olts.name,
        oltBrand: olts.brand,
        onuKey: onus.onuKey,
        name: onus.name,
        description: onus.description,
        serialNumber: onus.serialNumber,
        wanInterfacesJson: onus.wanInterfacesJson,
        remoteIp: onus.remoteIp,
        rxPowerDbm: onus.rxPowerDbm,
        status: onus.status
      })
      .from(onus)
      .innerJoin(olts, eq(onus.oltId, olts.id));

    const members: DuplicateOnuMember[] = rows.map((row) => ({
      id: row.id,
      oltId: row.oltId,
      oltName: row.oltName,
      oltBrand: row.oltBrand as OltBrand,
      onuKey: row.onuKey,
      name: row.name || null,
      description: row.description || null,
      serialNumber: row.serialNumber || null,
      pppoeUsername: extractEffectivePppoeUsername(row.wanInterfacesJson, row.description),
      remoteIp: row.remoteIp,
      rxPowerDbm: row.rxPowerDbm,
      status: row.status as OnuStatus
    }));

    return detectDuplicates(members, parsed.data);
  });
}
