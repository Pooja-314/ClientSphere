import { Pool, QueryResultRow } from 'pg';
import { PGlite } from '@electric-sql/pglite';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

export interface DbQueryResult<T extends QueryResultRow = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

export interface DbClient {
  query<T extends QueryResultRow = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<DbQueryResult<T>>;
  exec(sql: string): Promise<void>;
  transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T>;
  close(): Promise<void>;
  mode: 'postgres' | 'pglite';
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));

class PgAdapter implements DbClient {
  public mode: 'postgres' = 'postgres';
  constructor(private pool: Pool) {}

  async query<T extends QueryResultRow = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<DbQueryResult<T>> {
    const res = await this.pool.query<T>(sql, params);
    return { rows: res.rows, rowCount: res.rowCount ?? res.rows.length };
  }

  async exec(sql: string): Promise<void> {
    await this.pool.query(sql);
  }

  async transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const txWrapper: DbClient = {
        mode: 'postgres',
        query: async <R extends QueryResultRow = Record<string, unknown>>(sql: string, params?: unknown[]) => {
          const res = await client.query<R>(sql, params);
          return { rows: res.rows, rowCount: res.rowCount ?? res.rows.length };
        },
        exec: async (sql: string) => {
          await client.query(sql);
        },
        transaction: async <R>(nested: (t: DbClient) => Promise<R>) => nested(txWrapper),
        close: async () => {},
      };
      const result = await fn(txWrapper);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

class PGliteAdapter implements DbClient {
  public mode: 'pglite' = 'pglite';
  constructor(private pg: PGlite) {}

  async query<T extends QueryResultRow = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<DbQueryResult<T>> {
    const res = await this.pg.query<T>(sql, params);
    return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
  }

  async exec(sql: string): Promise<void> {
    await this.pg.exec(sql);
  }

  async transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
    return this.pg.transaction(async (tx) => {
      const txWrapper: DbClient = {
        mode: 'pglite',
        query: async <R extends QueryResultRow = Record<string, unknown>>(sql: string, params?: unknown[]) => {
          const res = await tx.query<R>(sql, params);
          return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
        },
        exec: async (sql: string) => {
          await tx.exec(sql);
        },
        transaction: async <R>(nested: (t: DbClient) => Promise<R>) => nested(txWrapper),
        close: async () => {},
      };
      return fn(txWrapper);
    });
  }

  async close(): Promise<void> {
    await this.pg.close();
  }
}

let dbInstance: DbClient | null = null;

export async function getDb(): Promise<DbClient> {
  if (dbInstance) return dbInstance;

  if (env.databaseUrl.startsWith('postgresql://') || env.databaseUrl.startsWith('postgres://')) {
    const useSsl =
      env.databaseUrl.includes('sslmode=require') ||
      env.databaseUrl.includes('neon.tech') ||
      process.env.PGSSLMODE === 'require';

    const pool = new Pool({
      connectionString: env.databaseUrl,
      max: env.pgPoolMax,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: env.pgConnectTimeoutMs,
      ...(useSsl ? { ssl: { rejectUnauthorized: process.env.PG_SSL_REJECT_UNAUTHORIZED !== 'false' } } : {}),
    });
    try {
      await pool.query('SELECT 1');
      logger.info('Connected to PostgreSQL database', { ssl: useSsl, poolMax: env.pgPoolMax });
      dbInstance = new PgAdapter(pool);
      return dbInstance;
    } catch (err) {
      await pool.end().catch(() => {});
      if (env.requirePostgres) {
        logger.error('PostgreSQL connection failed and REQUIRE_POSTGRES=true; refusing PGlite fallback', {
          error: err instanceof Error ? err.message : String(err),
        });
        throw err;
      }
      logger.warn('PostgreSQL unreachable, falling back to local PGlite PostgreSQL engine', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const dataDir =
    env.nodeEnv === 'test' || env.databaseUrl === 'pglite://memory'
      ? undefined
      : path.resolve(__dirname, '../../../../.pglite/clientsphere');

  if (dataDir) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  const pg = dataDir ? new PGlite(dataDir) : new PGlite();
  await pg.waitReady;
  logger.info('Initialized embedded PGlite PostgreSQL engine', { persistent: Boolean(dataDir) });
  dbInstance = new PGliteAdapter(pg);
  return dbInstance;
}

export async function resetDbForTests(): Promise<DbClient> {
  if (dbInstance) {
    await dbInstance.close().catch(() => {});
    dbInstance = null;
  }
  const pg = new PGlite();
  await pg.waitReady;
  dbInstance = new PGliteAdapter(pg);
  return dbInstance;
}
