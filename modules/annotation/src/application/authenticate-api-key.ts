import { API_KEY_TOKEN, KEY_PREFIX_LENGTH, type ApiKeyAuth } from '../domain/api-key.ts';
import { Unauthorized } from '../domain/errors.ts';
import type { KeyStore, Tokens } from './ports.ts';

export async function authenticateApiKey(store: KeyStore, tokens: Tokens, token: string): Promise<ApiKeyAuth> {
  const wellFormed = API_KEY_TOKEN.test(token);
  const prefix = wellFormed ? token.slice(0, KEY_PREFIX_LENGTH) : '';
  const row = wellFormed ? await store.findByPrefix(prefix) : null;
  const computed = tokens.digest(wellFormed ? token : 'bks_invalid');
  const stored = row ? row.keyHash : tokens.zero();
  const match = Boolean(row) && tokens.equal(computed, stored);
  if (!match || !row || row.revokedAt) throw new Unauthorized('invalid api key');
  await store.markUsed(row.id);
  return { id: row.id, prefix: row.prefix, role: row.role };
}
