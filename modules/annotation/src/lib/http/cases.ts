import { annotationThread as loadThread } from '../../application/annotation-thread.ts';
import { exportEvents } from '../../application/export-events.ts';
import { listAnnotations } from '../../application/list-annotations.ts';
import type { ListQuery } from '../../application/ports.ts';
import { createAnnotation, postEvent, recordVerdict, startBatch } from '../actions.ts';
import type { Principal } from '../auth.ts';
import type { AppConfig } from '../config.ts';
import { withTx } from '../db.ts';
import { NotFound } from '../errors.ts';
import { annotationRepo } from '../write-ports.ts';

export function listPage(cfg: AppConfig, filter: ListQuery) {
  return withTx((client) => listAnnotations(annotationRepo(client, cfg), filter));
}

export function exportPage(cfg: AppConfig, filter: ListQuery) {
  return withTx((client) => exportEvents(annotationRepo(client, cfg), filter));
}

export function annotationThread(cfg: AppConfig, id: string) {
  return withTx(async (client) => {
    const thread = await loadThread(annotationRepo(client, cfg), id);
    if (!thread) throw new NotFound('annotation not found');
    return thread;
  });
}

export function create(cfg: AppConfig, principal: Principal, body: Record<string, unknown>) {
  return withTx((client) => createAnnotation(client, cfg, principal, body));
}

export function appendEvent(cfg: AppConfig, principal: Principal, id: string, body: Record<string, unknown>) {
  return withTx((client) => postEvent(client, cfg, principal, id, body));
}

export function verdict(cfg: AppConfig, principal: Principal, body: Record<string, unknown>) {
  return withTx((client) => recordVerdict(client, cfg, principal, body));
}

export function batch(cfg: AppConfig, principal: Principal, ids: string[], requestId?: string) {
  return withTx((client) => startBatch(client, cfg, principal, ids, requestId));
}
