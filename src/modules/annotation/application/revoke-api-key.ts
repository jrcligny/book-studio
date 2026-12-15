import type { ApiKeyPublic } from '../domain/api-key.ts';
import { NotFound } from '../domain/errors.ts';
import type { KeyStore } from './ports.ts';

export async function revokeApiKey(store: KeyStore, id: number): Promise<ApiKeyPublic> {
  const key = await store.revoke(id);
  if (!key) throw new NotFound('api key not found');
  return key;
}
