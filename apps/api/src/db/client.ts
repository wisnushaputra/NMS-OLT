import { PGlite } from '@electric-sql/pglite';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import type { AppConfig } from '../config.js';
import * as schema from './schema.js';

export type AppDb = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface DbContext {
  db: AppDb;
  driver: 'postgres' | 'pglite';
  execRaw(sql: string): Promise<void>;
  close(): Promise<void>;
}

export async function createDbContext(config: AppConfig): Promise<DbContext> {
  if (
    config.databaseUrl &&
    (config.databaseUrl.startsWith('postgres://') || config.databaseUrl.startsWith('postgresql://'))
  ) {
    const pool = new Pool({
      connectionString: config.databaseUrl,
      max: config.dbPoolMax,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000
    });
    const db = drizzlePg(pool, { schema }) as unknown as AppDb;
    return {
      db,
      driver: 'postgres',
      async execRaw(sql: string) {
        await pool.query(sql);
      },
      async close() {
        await pool.end();
      }
    };
  }

  const isMemory = config.pgliteDataDir === 'memory://';
  if (!isMemory) {
    fs.mkdirSync(path.dirname(config.pgliteDataDir), { recursive: true });
  }

  const pglite = isMemory ? new PGlite() : new PGlite(config.pgliteDataDir);
  await pglite.waitReady;
  const db = drizzlePglite(pglite, { schema }) as unknown as AppDb;

  return {
    db,
    driver: 'pglite',
    async execRaw(sql: string) {
      await pglite.exec(sql);
    },
    async close() {
      await pglite.close();
    }
  };
}
