import { KEY_PREFIX_LENGTH, type ApiKeyPublic, type ApiKeyRole } from '../domain/api-key.ts';
import { DomainError, Validation } from '../domain/errors.ts';
import type { KeyStore, Tokens } from './ports.ts';

export async function createApiKey(
  store: KeyStore,
  tokens: Tokens,
  input: { name?: string; role?: string },
): Promise<{ key: ApiKeyPublic; token: string }> {
  const name = (input.name || '').trim();
  const role = input.role;
  if (!name || name.length > 80) throw new Validation('name is required (80 characters at most)');
  if (role !== 'mcp' && role !== 'ci') throw new Validation('role must be mcp or ci');
  return insertKey(store, tokens, name, role);
}

async function insertKey(store: KeyStore, tokens: Tokens, name: string, role: ApiKeyRole) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const token = tokens.issue();
    const created = await store.insert({ prefix: token.slice(0, KEY_PREFIX_LENGTH), hash: tokens.digest(token), name, role });
    if (created !== 'duplicate') return { key: created, token };
  }
  throw new DomainError(500, 'internal', 'could not allocate a key prefix');
}
