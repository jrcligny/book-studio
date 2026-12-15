export type ApiKeyRole = 'mcp' | 'ci';

export const KEY_PREFIX_LENGTH = 12;
export const API_KEY_TOKEN = /^bks_[A-Za-z0-9_-]{43,}$/;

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

export interface StoredApiKey {
  id: number;
  prefix: string;
  keyHash: Uint8Array;
  role: ApiKeyRole;
  revokedAt: Date | string | null;
}
