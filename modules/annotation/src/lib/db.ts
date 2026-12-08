import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { config as loadConfig, type AppConfig } from './config.ts';

const { Pool } = pg;

let pool: pg.Pool | null = null;
let ready: Promise<void> | null = null;

function sqlFile(): string {
  const candidates = [
    join(dirname(fileURLToPath(import.meta.url)), '../../sql/001_init.sql'),
    join(process.cwd(), 'sql/001_init.sql'),
    join(process.cwd(), 'modules/annotation/sql/001_init.sql'),
  ];
  const found = candidates.find((p) => existsSync(p));
  if (!found) throw new Error(`migration not found (looked in ${candidates.join(', ')})`);
  return found;
}

export function getPool(cfg: AppConfig = loadConfig()): pg.Pool {
  if (!pool) {
    pool = new Pool({ connectionString: cfg.databaseUrl });
  }
  return pool;
}

export async function migrate(cfg: AppConfig = loadConfig()): Promise<void> {
  const db = getPool(cfg);
  const sql = readFileSync(sqlFile(), 'utf8');
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query(sql);
    await client.query(
      `INSERT INTO annotation.schema_migrations (id) VALUES ('001_init') ON CONFLICT DO NOTHING`,
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function ensureReady(cfg: AppConfig = loadConfig()): Promise<void> {
  if (!ready) ready = migrate(cfg);
  await ready;
}

export async function resetDatabase(cfg: AppConfig = loadConfig()): Promise<void> {
  const db = getPool(cfg);
  await db.query('DROP SCHEMA IF EXISTS annotation CASCADE');
  ready = null;
  await migrate(cfg);
}

export async function closePool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
    ready = null;
  }
}

export async function withTx<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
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
