import type { ApiKeyPublic, ApiKeyRole, StoredApiKey } from '../domain/api-key.ts';

export interface KeyStore {
  list(): Promise<ApiKeyPublic[]>;
  insert(input: { prefix: string; hash: Uint8Array; name: string; role: ApiKeyRole }): Promise<ApiKeyPublic | 'duplicate'>;
  revoke(id: number): Promise<ApiKeyPublic | null>;
  findByPrefix(prefix: string): Promise<StoredApiKey | null>;
  markUsed(id: number): Promise<void>;
}

export interface Tokens {
  issue(): string;
  digest(value: string): Uint8Array;
  equal(computed: Uint8Array, stored: Uint8Array): boolean;
  zero(): Uint8Array;
}
