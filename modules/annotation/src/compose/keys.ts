import { authenticateApiKey as authenticate } from '../application/authenticate-api-key.ts';
import { createApiKey as create } from '../application/create-api-key.ts';
import { listApiKeys as list } from '../application/list-api-keys.ts';
import { revokeApiKey as revoke } from '../application/revoke-api-key.ts';
import { pgKeyStore } from '../infrastructure/pg-key-store.ts';
import { nodeTokens } from '../infrastructure/tokens.ts';
import type { AppConfig } from '../config/config.ts';

export type { ApiKeyAuth, ApiKeyPublic, ApiKeyRole } from '../domain/api-key.ts';

export function listApiKeys(cfg: AppConfig) {
  return list(pgKeyStore(cfg));
}

export function createApiKey(cfg: AppConfig, input: { name?: string; role?: string }) {
  return create(pgKeyStore(cfg), nodeTokens, input);
}

export function revokeApiKey(cfg: AppConfig, id: number) {
  return revoke(pgKeyStore(cfg), id);
}

export function authenticateApiKey(token: string, cfg: AppConfig) {
  return authenticate(pgKeyStore(cfg), nodeTokens, token);
}
