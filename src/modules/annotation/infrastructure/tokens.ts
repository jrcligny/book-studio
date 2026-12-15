import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Tokens } from '../application/ports.ts';

const ZERO_HASH = Buffer.alloc(32);

function digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

function equal(computed: Uint8Array, stored: Uint8Array): boolean {
  const left = Buffer.from(computed);
  const right = Buffer.from(stored);
  const other = right.length === left.length ? right : ZERO_HASH;
  return right.length === left.length && timingSafeEqual(left, other);
}

export const nodeTokens: Tokens = {
  issue: () => `bks_${randomBytes(32).toString('base64url')}`,
  digest,
  equal,
  zero: () => ZERO_HASH,
};

export function asHash(value: unknown): Buffer {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value);
  return ZERO_HASH;
}
