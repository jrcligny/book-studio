import type { ApiKeyPublic } from '../domain/api-key.ts';
import type { KeyStore } from './ports.ts';

export function listApiKeys(store: KeyStore): Promise<ApiKeyPublic[]> {
  return store.list();
}
