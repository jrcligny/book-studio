import type pg from 'pg';
import { createAnnotation as create } from '../application/create-annotation.ts';
import { postEvent as post } from '../application/post-event.ts';
import { recordVerdict as verdict } from '../application/record-verdict.ts';
import { startBatch as batch } from '../application/start-batch.ts';
import type { Principal } from '../domain/principal.ts';
import type { AppConfig } from '../config/config.ts';
import { annotationRepo, booksSource, platformIds, systemClock } from '../infrastructure/adapters.ts';

export function createAnnotation(client: pg.PoolClient, cfg: AppConfig, principal: Principal, body: Record<string, unknown>) {
  return create(annotationRepo(client, cfg), booksSource(cfg), platformIds, systemClock, principal, body);
}

export function postEvent(client: pg.PoolClient, cfg: AppConfig, principal: Principal, id: string, body: Record<string, unknown>) {
  return post(annotationRepo(client, cfg), booksSource(cfg), platformIds, systemClock, principal, id, body);
}

export function recordVerdict(client: pg.PoolClient, cfg: AppConfig, principal: Principal, body: Record<string, unknown>) {
  return verdict(annotationRepo(client, cfg), booksSource(cfg), platformIds, systemClock, principal, body);
}

export function startBatch(client: pg.PoolClient, cfg: AppConfig, principal: Principal, ids: string[], requestId?: string) {
  return batch(annotationRepo(client, cfg), booksSource(cfg), platformIds, systemClock, principal, ids, requestId);
}
