import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, type AppConfig } from './config.js';
import { createDbContext, type DbContext } from './db/client.js';
import { ensureSchema } from './db/migrate.js';
import { registerDuplicateRoutes } from './routes/duplicates.js';
import { registerOltRoutes } from './routes/olts.js';
import { registerOnuRoutes } from './routes/onus.js';
import { registerPonStatusRoutes } from './routes/pon-status.js';
import { registerSyncLogRoutes } from './routes/sync-logs.js';
import { registerUnconfiguredRoutes } from './routes/unconfigured.js';
import { HistoryService } from './services/history-service.js';
import { OltPriorityQueue } from './services/olt-queue.js';
import { OltRepository } from './services/olt-repository.js';
import { SyncScheduler } from './services/scheduler.js';
import { SyncService } from './services/sync-service.js';
import { UnconfiguredService } from './services/unconfigured-service.js';

export interface BuiltApp {
  app: FastifyInstance;
  dbCtx: DbContext;
  oltRepo: OltRepository;
  historyService: HistoryService;
  syncService: SyncService;
  scheduler: SyncScheduler;
  close(): Promise<void>;
}

export async function buildApp(configOverrides: Partial<AppConfig> = {}): Promise<BuiltApp> {
  const config = loadConfig(configOverrides);
  const dbCtx = await createDbContext(config);
  await ensureSchema(dbCtx);

  const oltRepo = new OltRepository(dbCtx.db, config.appSecret);
  const historyService = new HistoryService(dbCtx.db);
  const queue = new OltPriorityQueue();
  const syncService = new SyncService(dbCtx.db, oltRepo, queue, historyService);
  const unconfiguredService = new UnconfiguredService(dbCtx.db, oltRepo, queue, syncService);
  const scheduler = new SyncScheduler(
    oltRepo,
    syncService,
    historyService,
    config.syncConcurrency,
    config.fullSyncIntervalSec * 1000,
    unconfiguredService
  );

  const app = Fastify({ logger: false });
  await app.register(cors, { origin: true });

  registerOltRoutes(app, oltRepo, syncService);
  registerPonStatusRoutes(app, dbCtx.db);
  registerDuplicateRoutes(app, dbCtx.db);
  registerOnuRoutes(app, dbCtx.db, syncService, historyService);
  registerUnconfiguredRoutes(app, unconfiguredService);
  registerSyncLogRoutes(app, dbCtx.db, dbCtx.driver, config.syncConcurrency);

  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const webDistDir = path.resolve(__dirname, '../../web/dist');
  if (fs.existsSync(webDistDir)) {
    await app.register(fastifyStatic, {
      root: webDistDir,
      prefix: '/'
    });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) {
        return reply.status(404).send({ error: 'Endpoint tidak ditemukan' });
      }
      return reply.sendFile('index.html');
    });
  }

  if (!config.disableScheduler) {
    scheduler.start(30000);
  }

  return {
    app,
    dbCtx,
    oltRepo,
    historyService,
    syncService,
    scheduler,
    async close() {
      scheduler.stop();
      await app.close();
      await dbCtx.close();
    }
  };
}
