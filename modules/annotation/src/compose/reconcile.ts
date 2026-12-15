import type pg from 'pg';
import { reconcile as runReconcile, type ReconcileBody } from '../application/reconcile.ts';
import { repoStatus as loadStatus } from '../application/repo-status.ts';
import type { Principal } from '../domain/principal.ts';
import type { AppConfig } from '../config/config.ts';
import { annotationRepo, historySource, platformIds, systemClock } from '../infrastructure/adapters.ts';

export type { ReconcileBody };
export { shouldSkipTriage } from '../application/triage-skip.ts';

export function reconcile(client: pg.PoolClient, cfg: AppConfig, principal: Principal, body: ReconcileBody) {
  return runReconcile(annotationRepo(client, cfg), historySource(cfg), platformIds, systemClock, principal, body, cfg.thresholds);
}

export function repoStatus(client: pg.PoolClient, cfg: AppConfig) {
  return loadStatus(annotationRepo(client, cfg), historySource(cfg), {
    owner: cfg.booksOwner,
    name: cfg.booksName,
    branch: cfg.booksBranch,
  });
}
