import type { AppConfig } from '../config.ts';
import type { Principal } from '../auth.ts';
import { withTx } from '../db.ts';
import { NotFound } from '../errors.ts';
import { createAnnotation, postEvent, recordVerdict, startBatch } from '../actions.ts';
import { ensureRepo, eventsFor, exportEvents, getAnnotation, listAnnotations, type ListFilter } from '../store.ts';

export function listPage(cfg: AppConfig, filter: ListFilter) {
  return withTx(async (client) => {
    const repo = await ensureRepo(client, cfg.booksOwner, cfg.booksName, cfg.booksBranch);
    return listAnnotations(client, { ...filter, repoId: repo.id });
  });
}

export function exportPage(cfg: AppConfig, filter: ListFilter) {
  return withTx(async (client) => {
    const repo = await ensureRepo(client, cfg.booksOwner, cfg.booksName, cfg.booksBranch);
    return exportEvents(client, { ...filter, repoId: repo.id });
  });
}

export function annotationThread(id: string) {
  return withTx(async (client) => {
    const ann = await getAnnotation(client, id);
    if (!ann) throw new NotFound('annotation not found');
    return { annotation: ann, events: await eventsFor(client, id) };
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
