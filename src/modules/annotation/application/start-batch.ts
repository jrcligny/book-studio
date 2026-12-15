import type { Principal } from '../domain/principal.ts';
import type { Projection } from '../domain/projection.ts';
import { authorize } from './authorize.ts';
import type { AnnotationRepository, BooksSource, Clock, IdGenerator } from './ports.ts';
import { envelope } from './write-support.ts';
import { zoneOfText, zonesTouch } from './zone.ts';

type Rejection = { annotation_id: string; reason: string };

export async function startBatch(
  repo: AnnotationRepository,
  books: BooksSource,
  ids: IdGenerator,
  clock: Clock,
  principal: Principal,
  annotationIds: string[],
  requestId?: string,
) {
  authorize(principal, 'start_batch');
  const row = await repo.ensureRepo();
  const replay = requestId ? await replayed(repo, principal, requestId) : null;
  if (replay) return replay;
  const { loaded, rejected } = await partition(repo, annotationIds);
  collapseSources(loaded, rejected);
  const text = loaded[0]?.source ? books.read(loaded[0].baseSha || books.tip(), loaded[0].source) : '';
  await rejectNeighbours(repo, loaded, rejected, row.id, text);
  rejectNits(loaded, rejected);
  if (!loaded.length) return { batch_id: null, accepted: [], rejected };
  return commit(repo, ids, clock, principal, loaded, rejected, row.id, requestId);
}

async function replayed(repo: AnnotationRepository, principal: Principal, requestId: string) {
  const audit = principal.principal;
  const existing = await repo.batchForRequest(`mcp:${audit}:${requestId}`, `batch-req:${audit}:${requestId}`);
  if (!existing) return null;
  return { batch_id: existing.batchId, accepted: existing.annotationIds, rejected: [] as Rejection[] };
}

async function partition(repo: AnnotationRepository, ids: string[]) {
  const loaded: Projection[] = [];
  const rejected: Rejection[] = [];
  for (const id of ids) {
    const ann = await repo.get(id);
    if (!ann) rejected.push({ annotation_id: id, reason: 'not_found' });
    else if (ann.status !== 'open') rejected.push({ annotation_id: id, reason: 'not_open' });
    else if (ann.triage !== 'none') rejected.push({ annotation_id: id, reason: 'triage_needed' });
    else if (ann.anchorState !== 'exact') rejected.push({ annotation_id: id, reason: 'not_exact' });
    else if (ann.scope === 'book' || ann.scope === 'cross_chapter') rejected.push({ annotation_id: id, reason: 'wrong_scope' });
    else loaded.push(ann);
  }
  return { loaded, rejected };
}

function collapseSources(loaded: Projection[], rejected: Rejection[]) {
  if (new Set(loaded.map((a) => a.source)).size <= 1) return;
  for (const ann of loaded) rejected.push({ annotation_id: ann.annotationId, reason: 'zone_overlap' });
  loaded.length = 0;
}

async function rejectNeighbours(repo: AnnotationRepository, loaded: Projection[], rejected: Rejection[], repoId: number, text: string) {
  if (!loaded[0]?.source) return;
  const zones = new Map(loaded.map((a) => [a.annotationId, zoneOfText(a, text)]));
  const selected = new Set(loaded.map((a) => a.annotationId));
  for (const row of await repo.openExact(repoId, loaded[0].source)) {
    if (selected.has(row.annotationId)) continue;
    const other = { ...loaded[0], annotationId: row.annotationId, scope: row.scope, target: row.target, severity: row.severity, source: row.source, baseSha: row.baseSha };
    const zone = zoneOfText(other, text);
    if (!loaded.some((a) => zonesTouch(zones.get(a.annotationId) ?? null, zone))) continue;
    for (const ann of [...loaded]) rejected.push({ annotation_id: ann.annotationId, reason: 'zone_overlap' });
    loaded.length = 0;
    break;
  }
}

function rejectNits(loaded: Projection[], rejected: Rejection[]) {
  if (!loaded.length || loaded.some((a) => a.severity !== 'nit')) return;
  for (const ann of loaded) rejected.push({ annotation_id: ann.annotationId, reason: 'wrong_scope' });
  loaded.length = 0;
}

async function commit(
  repo: AnnotationRepository,
  ids: IdGenerator,
  clock: Clock,
  principal: Principal,
  loaded: Projection[],
  rejected: Rejection[],
  repoId: number,
  requestId?: string,
) {
  const batchId = ids.newId();
  const accepted = loaded.map((ann) => ann.annotationId);
  await repo.insertBatch({
    batchId,
    repoId,
    book: loaded[0].book,
    source: loaded[0].source,
    annotationIds: accepted,
    principal: principal.principal,
  });
  for (const ann of loaded) {
    const event = envelope(ids, clock, principal, 'status_changed', ann.annotationId, {
      from: 'open',
      to: 'in_progress',
      batch_id: batchId,
      reason: 'batch started',
    });
    await repo.append({
      repoId,
      book: ann.book,
      event,
      principal: principal.principal,
      dedupeKey: `batch:${batchId}:${ann.annotationId}:start`,
    });
  }
  if (requestId) await retarget(repo, principal.principal, requestId, batchId, accepted[0]);
  return { batch_id: batchId, accepted, rejected };
}

async function retarget(repo: AnnotationRepository, audit: string, requestId: string, batchId: string, first: string) {
  try {
    await repo.retargetDedupe(`batch-req:${audit}:${requestId}`, `batch:${batchId}:${first}:start`);
  } catch {
    // A failed dedupe rewrite does not undo the batch.
  }
}
