import type pg from 'pg';
import { newId } from '@book-studio/platform';
import type { AnnotationRepository, BooksSource, Clock, IdGenerator, OpenExactRow } from '../application/ports.ts';
import {
  assertAnnotatable,
  buildPassage,
  categoriesAt,
  mirrorOf,
  readSource,
  treeAt,
} from './books.ts';
import type { AppConfig } from './config.ts';
import {
  appendEvent,
  ensureRepo,
  eventsFor,
  exportEvents,
  getAnnotation,
  listAnnotations,
  openTriage,
  openTriageIds,
  pendingVerdictIds,
  searchAnnotationIds,
  shellCounts,
} from './store.ts';

export const systemClock: Clock = {
  now: () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
};

export const platformIds: IdGenerator = { newId };

export function booksSource(cfg: AppConfig): BooksSource {
  return {
    tip: () => mirrorOf(cfg).tip(),
    isAncestor: (sha) => mirrorOf(cfg).isAncestor(sha),
    tree: (sha) => treeAt(cfg, sha),
    annotatable: (root, source) => assertAnnotatable(root, source),
    read: (sha, source) => readSource(cfg, sha, source),
    categories: (root, book) => categoriesAt(root, book),
    passage: (text, start, end) => buildPassage(text, start, end, cfg),
  };
}

export function annotationRepo(client: pg.PoolClient, cfg: AppConfig): AnnotationRepository {
  return {
    ensureRepo: () => ensureRepo(client, cfg.booksOwner, cfg.booksName, cfg.booksBranch),
    get: (id) => getAnnotation(client, id),
    append: (input) => appendEvent(client, input),
    batchOf: (batchId) => batchOf(client, batchId),
    batchForRequest: (auditKey, dedupeKey) => batchForRequest(client, auditKey, dedupeKey),
    openExact: (repoId, source) => openExact(client, repoId, source),
    insertBatch: (row) => insertBatch(client, row),
    retargetDedupe: (nextKey, currentKey) => retarget(client, nextKey, currentKey),
    list: (filter) => listAnnotations(client, filter),
    events: (id) => eventsFor(client, id),
    exportEvents: (filter) => exportEvents(client, filter),
    counts: () => shellCounts(client),
    openTriage: (repoId) => openTriage(client, repoId),
    openTriageIds: () => openTriageIds(client),
    pendingVerdictIds: () => pendingVerdictIds(client),
    searchIds: (query) => searchAnnotationIds(client, query),
  };
}

async function batchOf(client: pg.PoolClient, batchId: string) {
  const batch = await client.query(`SELECT annotation_ids FROM annotation.batches WHERE batch_id = $1`, [batchId]);
  if (!batch.rowCount) return null;
  return { annotationIds: batch.rows[0].annotation_ids as string[] };
}

async function batchForRequest(client: pg.PoolClient, auditKey: string, dedupeKey: string) {
  const existing = await client.query(
    `SELECT batch_id, annotation_ids FROM annotation.batches WHERE principal = $1 AND batch_id IN (
      SELECT payload->>'batch_id' FROM annotation.events WHERE dedupe_key = $2)`,
    [auditKey, dedupeKey],
  );
  if (!existing.rowCount) return null;
  return { batchId: existing.rows[0].batch_id as string, annotationIds: existing.rows[0].annotation_ids as string[] };
}

async function openExact(client: pg.PoolClient, repoId: number, source: string): Promise<OpenExactRow[]> {
  const neighbours = await client.query(
    `SELECT * FROM annotation.annotations WHERE repo_id = $1 AND source = $2 AND status = 'open' AND triage = 'none' AND anchor_state = 'exact'`,
    [repoId, source],
  );
  return neighbours.rows.map(openRow);
}

function openRow(row: Record<string, unknown>): OpenExactRow {
  return {
    annotationId: String(row.annotation_id),
    scope: String(row.scope),
    target: (row.target as Record<string, unknown> | null) ?? null,
    severity: String(row.severity),
    source: (row.source as string | null) ?? null,
    baseSha: (row.base_sha as string | null) ?? null,
  };
}

async function insertBatch(
  client: pg.PoolClient,
  row: { batchId: string; repoId: number; book: string; source: string | null; annotationIds: string[]; principal: string },
) {
  await client.query(
    `INSERT INTO annotation.batches (batch_id, repo_id, book, source, annotation_ids, state, principal)
     VALUES ($1, $2, $3, $4, $5, 'open', $6)`,
    [row.batchId, row.repoId, row.book, row.source, row.annotationIds, row.principal],
  );
}

async function retarget(client: pg.PoolClient, nextKey: string, currentKey: string) {
  await client.query(`UPDATE annotation.events SET dedupe_key = $1 WHERE dedupe_key = $2`, [nextKey, currentKey]);
}
