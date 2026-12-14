import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { AppConfig } from './config.ts';
import { getPool } from './db.ts';
import { HttpError } from './errors.ts';

export type ApiKeyRole = 'mcp' | 'ci';

export interface ApiKeyPublic {
  id: number;
  prefix: string;
  name: string;
  role: ApiKeyRole;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

export interface ApiKeyAuth {
  id: number;
  prefix: string;
  role: ApiKeyRole;
}

const TOKEN_RE = /^bks_[A-Za-z0-9_-]{43,}$/;
const PREFIX_LENGTH = 12;
const ZERO_HASH = Buffer.alloc(32);

function sha256(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

function asHash(value: unknown): Buffer {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value);
  return ZERO_HASH;
}

function sameHash(computed: Buffer, stored: Buffer): boolean {
  const other = stored.length === computed.length ? stored : ZERO_HASH;
  return stored.length === computed.length && timingSafeEqual(computed, other);
}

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

export async function listApiKeys(cfg: AppConfig): Promise<ApiKeyPublic[]> {
  const res = await getPool(cfg).query(
    `SELECT id, prefix, name, role, created_at, last_used_at, revoked_at
     FROM annotation.api_keys ORDER BY created_at DESC, id DESC`,
  );
  return res.rows.map(publicKey);
}

export async function createApiKey(cfg: AppConfig, input: { name?: string; role?: string }): Promise<{ key: ApiKeyPublic; token: string }> {
  const name = (input.name || '').trim();
  const role = input.role;
  if (!name || name.length > 80) throw new HttpError(422, 'invalid_input', 'name is required (80 characters at most)');
  if (role !== 'mcp' && role !== 'ci') throw new HttpError(422, 'invalid_input', 'role must be mcp or ci');
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const token = `bks_${randomBytes(32).toString('base64url')}`;
    const prefix = token.slice(0, PREFIX_LENGTH);
    const hash = sha256(token);
    try {
      const res = await getPool(cfg).query(
        `INSERT INTO annotation.api_keys (prefix, key_hash, name, role) VALUES ($1, $2, $3, $4)
         RETURNING id, prefix, name, role, created_at, last_used_at, revoked_at`,
        [prefix, hash, name, role],
      );
      return { key: publicKey(res.rows[0]), token };
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === '23505') continue;
      throw err;
    }
  }
  throw new HttpError(500, 'internal', 'could not allocate a key prefix');
}

export async function revokeApiKey(cfg: AppConfig, id: number): Promise<ApiKeyPublic> {
  const res = await getPool(cfg).query(
    `UPDATE annotation.api_keys SET revoked_at = coalesce(revoked_at, now()) WHERE id = $1
     RETURNING id, prefix, name, role, created_at, last_used_at, revoked_at`,
    [id],
  );
  if (!res.rows[0]) throw new HttpError(404, 'not_found', 'api key not found');
  return publicKey(res.rows[0]);
}

/**
 * Accept a presented token. Missing, unknown, and revoked keys are 401.
 * The hash compare is constant-time. last_used_at moves only after a match.
 */
export async function authenticateApiKey(token: string, cfg: AppConfig): Promise<ApiKeyAuth> {
  const wellFormed = TOKEN_RE.test(token);
  const prefix = wellFormed ? token.slice(0, PREFIX_LENGTH) : '';
  const res = wellFormed
    ? await getPool(cfg).query(
        `SELECT id, prefix, key_hash, role, revoked_at FROM annotation.api_keys WHERE prefix = $1`,
        [prefix],
      )
    : { rows: [] as Record<string, unknown>[] };
  const row = res.rows[0];
  const computed = sha256(wellFormed ? token : 'bks_invalid');
  const stored = row ? asHash(row.key_hash) : ZERO_HASH;
  const match = Boolean(row) && sameHash(computed, stored);
  if (!match || !row || row.revoked_at) {
    throw new HttpError(401, 'unauthorized', 'invalid api key');
  }
  await getPool(cfg).query(`UPDATE annotation.api_keys SET last_used_at = now() WHERE id = $1 AND revoked_at IS NULL`, [row.id]);
  return { id: Number(row.id), prefix: String(row.prefix), role: row.role as ApiKeyRole };
}
