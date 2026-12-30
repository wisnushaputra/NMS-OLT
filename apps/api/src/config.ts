import dotenv from 'dotenv';
import path from 'node:path';

dotenv.config();

export interface AppConfig {
  port: number;
  host: string;
  databaseUrl: string | null;
  pgliteDataDir: string;
  appSecret: string;
  disableScheduler: boolean;
  syncConcurrency: number;
  dbPoolMax: number;
  /** How often inventory and optical levels are read; status is read every OLT poll interval. */
  fullSyncIntervalSec: number;
}

function clampInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const databaseUrlRaw = overrides.databaseUrl ?? process.env.DATABASE_URL ?? '';
  const databaseUrl = databaseUrlRaw.trim().length > 0 ? databaseUrlRaw.trim() : null;

  return {
    port: overrides.port ?? Number(process.env.PORT || 3001),
    host: overrides.host ?? (process.env.HOST || '0.0.0.0'),
    databaseUrl,
    pgliteDataDir:
      overrides.pgliteDataDir ??
      path.resolve(process.cwd(), process.env.PGLITE_DATA_DIR || './data/pgdata'),
    appSecret:
      overrides.appSecret ??
      (process.env.APP_SECRET || 'dev-only-nms-olt-secret-key-change-in-production-32b'),
    disableScheduler:
      overrides.disableScheduler ?? process.env.DISABLE_SCHEDULER === 'true',
    syncConcurrency:
      overrides.syncConcurrency ?? clampInt(process.env.SYNC_CONCURRENCY, 4, 1, 10),
    dbPoolMax: overrides.dbPoolMax ?? clampInt(process.env.DB_POOL_MAX, 20, 2, 50),
    fullSyncIntervalSec:
      overrides.fullSyncIntervalSec ??
      clampInt(process.env.FULL_SYNC_INTERVAL_SEC, 900, 300, 86400)
  };
}
