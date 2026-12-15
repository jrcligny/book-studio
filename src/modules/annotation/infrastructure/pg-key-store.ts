import type pg from 'pg';
import type { AppConfig } from '../../../config/config.ts';
import { getPool } from './db.ts';
import type { KeyStore } from '../application/ports.ts';
import type { ApiKeyPublic, ApiKeyRole, StoredApiKey } from '../domain/api-key.ts';
import { asHash } from './tokens.ts';

const PUBLIC_COLUMNS = 'id, prefix, name, role, created_at, last_used_at, revoked_at';

function stamp(value: Date | string | null): string | null {
  if (!value) return null;
  return new Date(value).toISOString();
}

function publicKey(row: Record<string, unknown>): ApiKeyPublic {
  return {
    id: Number(row.id),
    prefix: String(row.prefix),
    name: String(row.name),
    role: row.role as ApiKeyRole,
    created_at: stamp(row.created_at as Date) || '',
    last_used_at: stamp(row.last_used_at as Date | null),
    revoked_at: stamp(row.revoked_at as Date | null),
  };
}

async function insertKey(pool: pg.Pool, input: { prefix: string; hash: Uint8Array; name: string; role: ApiKeyRole }): Promise<ApiKeyPublic | 'duplicate'> {
  try {
    const res = await pool.query(
      `INSERT INTO annotation.api_keys (prefix, key_hash, name, role) VALUES ($1, $2, $3, $4)
       RETURNING ${PUBLIC_COLUMNS}`,
      [input.prefix, input.hash, input.name, input.role],
    );
    return publicKey(res.rows[0]);
  } catch (err) {
    if ((err as { code?: string }).code === '23505') return 'duplicate';
    throw err;
  }
}

export function pgKeyStore(cfg: AppConfig): KeyStore {
  const pool = () => getPool(cfg);
  return {
    async list() {
      const res = await pool().query(
        `SELECT ${PUBLIC_COLUMNS} FROM annotation.api_keys ORDER BY created_at DESC, id DESC`,
      );
      return res.rows.map(publicKey);
    },
    async insert(input) {
      return insertKey(pool(), input);
    },
    async revoke(id) {
      const res = await pool().query(
        `UPDATE annotation.api_keys SET revoked_at = coalesce(revoked_at, now()) WHERE id = $1 RETURNING ${PUBLIC_COLUMNS}`,
        [id],
      );
      return res.rows[0] ? publicKey(res.rows[0]) : null;
    },
    async findByPrefix(prefix) {
      const res = await pool().query(
        `SELECT id, prefix, key_hash, role, revoked_at FROM annotation.api_keys WHERE prefix = $1`,
        [prefix],
      );
      const row = res.rows[0] as Record<string, unknown> | undefined;
      if (!row) return null;
      return storedKey(row);
    },
    async markUsed(id) {
      await pool().query(`UPDATE annotation.api_keys SET last_used_at = now() WHERE id = $1 AND revoked_at IS NULL`, [id]);
    },
  };
}

function storedKey(row: Record<string, unknown>): StoredApiKey {
  return {
    id: Number(row.id),
    prefix: String(row.prefix),
    keyHash: asHash(row.key_hash),
    role: row.role as ApiKeyRole,
    revokedAt: (row.revoked_at as Date | string | null) ?? null,
  };
}
