import { authenticateApiKey as authenticate } from '../modules/annotation/application/authenticate-api-key.ts';
import { createApiKey as create } from '../modules/annotation/application/create-api-key.ts';
import { listApiKeys as list } from '../modules/annotation/application/list-api-keys.ts';
import { revokeApiKey as revoke } from '../modules/annotation/application/revoke-api-key.ts';
import { pgKeyStore } from '../modules/annotation/infrastructure/pg-key-store.ts';
import { nodeTokens } from '../modules/annotation/infrastructure/tokens.ts';
import type { AppConfig } from '../config/config.ts';

export type { ApiKeyAuth, ApiKeyPublic, ApiKeyRole } from '../modules/annotation/domain/api-key.ts';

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
