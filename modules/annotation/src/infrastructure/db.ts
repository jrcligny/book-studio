import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import type { AppConfig } from '../config/config.ts';

const { Pool } = pg;

let pool: pg.Pool | null = null;
let ready: Promise<void> | null = null;

function sqlDir(): string {
  const candidates = [
    join(dirname(fileURLToPath(import.meta.url)), '../../sql'),
    join(process.cwd(), 'sql'),
    join(process.cwd(), 'modules/annotation/sql'),
  ];
  const found = candidates.find((dir) => existsSync(join(dir, '001_init.sql')));
  if (!found) throw new Error(`migration directory not found (looked in ${candidates.join(', ')})`);
  return found;
}

function migrationFiles(dir: string): string[] {
  return readdirSync(dir)
    .filter((name) => /^\d+.+\.sql$/.test(name))
    .sort();
}

export function getPool(cfg: AppConfig): pg.Pool {
  if (!pool) {
    pool = new Pool({ connectionString: cfg.databaseUrl });
  }
  return pool;
}

export async function migrate(cfg: AppConfig): Promise<void> {
  const db = getPool(cfg);
  const dir = sqlDir();
  const files = migrationFiles(dir);
  const client = await db.connect();
  try {
    await client.query(`SELECT pg_advisory_lock(hashtext('annotation.schema_migrations')::bigint)`);
    await client.query('BEGIN');
    for (const name of files) {
      await client.query(readFileSync(join(dir, name), 'utf8'));
      const id = name.replace(/\.sql$/, '');
      await client.query(`INSERT INTO annotation.schema_migrations (id) VALUES ($1) ON CONFLICT DO NOTHING`, [id]);
    }
    await client.query('COMMIT');
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      /* the failure may have happened before BEGIN */
    }
    throw err;
  } finally {
    try {
      await client.query(`SELECT pg_advisory_unlock(hashtext('annotation.schema_migrations')::bigint)`);
    } catch {
      /* the session is gone; the lock dies with it */
    }
    client.release();
  }
}

export async function ensureReady(cfg: AppConfig): Promise<void> {
  if (!ready) ready = migrate(cfg);
  await ready;
}

export async function resetDatabase(cfg: AppConfig): Promise<void> {
  const db = getPool(cfg);
  await db.query('DROP SCHEMA IF EXISTS annotation CASCADE');
  ready = null;
  await migrate(cfg);
}

export async function ping(cfg: AppConfig): Promise<void> {
  await getPool(cfg).query('SELECT 1');
}

export async function closePool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
    ready = null;
  }
}

export async function withTx<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  if (!pool) throw new Error('database pool is not initialised');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
