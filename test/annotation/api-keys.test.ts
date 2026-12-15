import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authenticateApiKey } from '../../src/modules/annotation/application/authenticate-api-key.ts';
import { createApiKey } from '../../src/modules/annotation/application/create-api-key.ts';
import { listApiKeys } from '../../src/modules/annotation/application/list-api-keys.ts';
import { revokeApiKey } from '../../src/modules/annotation/application/revoke-api-key.ts';
import type { KeyStore, Tokens } from '../../src/modules/annotation/application/ports.ts';
import type { ApiKeyPublic, StoredApiKey } from '../../src/modules/annotation/domain/api-key.ts';
import { NotFound, Unauthorized, Validation } from '../../src/modules/annotation/domain/errors.ts';
import { nodeTokens } from '../../src/modules/annotation/infrastructure/tokens.ts';

function memoryStore(): KeyStore & { rows: StoredApiKey[]; used: number[] } {
  const rows: StoredApiKey[] = [];
  const used: number[] = [];
  let next = 1;
  const pub = (row: StoredApiKey, name: string): ApiKeyPublic => ({
    id: row.id, prefix: row.prefix, name, role: row.role, created_at: 't', last_used_at: null, revoked_at: row.revokedAt ? 't' : null,
  });
  const names = new Map<number, string>();
  return {
    rows,
    used,
    async list() {
      return rows.map((row) => pub(row, names.get(row.id) || ''));
    },
    async insert(input) {
      if (rows.some((row) => row.prefix === input.prefix)) return 'duplicate';
      const row: StoredApiKey = { id: next, prefix: input.prefix, keyHash: input.hash, role: input.role, revokedAt: null };
      next += 1;
      rows.push(row);
      names.set(row.id, input.name);
      return pub(row, input.name);
    },
    async revoke(id) {
      const row = rows.find((item) => item.id === id);
      if (!row) return null;
      row.revokedAt = 't';
      return pub(row, names.get(id) || '');
    },
    async findByPrefix(prefix) {
      return rows.find((row) => row.prefix === prefix) ?? null;
    },
    async markUsed(id) {
      used.push(id);
    },
  };
}

const failingTokens: Tokens = {
  issue: () => 'bks_duplicate_token_pad____________________________',
  digest: (value) => nodeTokens.digest(value),
  equal: (left, right) => nodeTokens.equal(left, right),
  zero: () => nodeTokens.zero(),
};

test('creating a key validates the name and the role', async () => {
  const store = memoryStore();
  await assert.rejects(() => createApiKey(store, nodeTokens, { name: '  ', role: 'mcp' }), Validation);
  await assert.rejects(() => createApiKey(store, nodeTokens, { name: 'ci', role: 'human' }), Validation);
});

test('a duplicate prefix is retried and a missing key is not found', async () => {
  const store = memoryStore();
  await createApiKey(store, failingTokens, { name: 'first', role: 'mcp' });
  await assert.rejects(() => createApiKey(store, failingTokens, { name: 'second', role: 'ci' }), (err: unknown) => {
    assert.equal((err as { code?: string }).code, 'internal');
    return true;
  });
  await assert.rejects(() => revokeApiKey(store, 99), NotFound);
  assert.equal((await listApiKeys(store)).length, 1);
});

test('a matching token is accepted once and a revoked token is refused', async () => {
  const store = memoryStore();
  const created = await createApiKey(store, nodeTokens, { name: 'judge', role: 'mcp' });
  const auth = await authenticateApiKey(store, nodeTokens, created.token);
  assert.equal(auth.role, 'mcp');
  assert.deepEqual(store.used, [auth.id]);
  await revokeApiKey(store, auth.id);
  await assert.rejects(() => authenticateApiKey(store, nodeTokens, created.token), Unauthorized);
  await assert.rejects(() => authenticateApiKey(store, nodeTokens, 'nope'), Unauthorized);
});
