import type pg from 'pg';
import { newId } from './ids.ts';
import { chaptersOf, listBooks, loadBook } from '#modules/reading/server';
import type { AnnotationRepository, BookCatalog, BooksSource, Clock, HistorySource, IdGenerator, OpenExactRow } from '../application/ports.ts';
import {
  assertAnnotatable,
  bookTitle,
  buildPassage,
  categoriesAt,
  mirrorOf,
  readSource,
  treeAt,
} from './books.ts';
import type { AppConfig } from '../../../config/config.ts';
import {
  eventsFor,
  exportEvents,
  listAnnotations,
  openTriage,
  openTriageIds,
  pendingVerdictIds,
  searchAnnotationIds,
  shellCounts,
  usedCategories,
} from './queries.ts';
import { appendEvent, ensureRepo, getAnnotation, projectionFromRow } from './store.ts';

export const systemClock: Clock = {
  now: () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
};

export const platformIds: IdGenerator = { newId };

export function bookCatalog(cfg: AppConfig): BookCatalog {
  return {
    books: (sha) => listBooks(treeAt(cfg, sha)).map((b) => ({ id: b.id, title: b.title, dir: b.dir, status: b.status })),
    book: (sha, bookId) => {
      const root = treeAt(cfg, sha);
      const entry = listBooks(root).find((b) => b.id === bookId);
      if (!entry) return null;
      const model = loadBook(root, entry);
      return {
        book: { id: model.id, title: model.title, lang: model.lang },
        chapters: chaptersOf(model).map((c) => ({ id: c.id, title: c.title, file: c.file, kind: c.kind, status: c.status })),
      };
    },
    categories: (sha, bookId) => categoriesAt(treeAt(cfg, sha), bookId),
  };
}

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
    tryLock: (repoId) => tryLock(client, repoId),
    state: (repoId) => repoState(client, repoId, false),
    stateForUpdate: (repoId) => repoState(client, repoId, true),
    markProcessed: (repoId, sha) => markProcessed(client, repoId, sha),
    finish: (repoId, sha, alert) => finishReconcile(client, repoId, sha, alert),
    openBatches: (repoId) => openBatches(client, repoId),
    openAnnotations: (repoId) => openAnnotations(client, repoId),
    savePullRequest: (row) => savePullRequest(client, row),
    booksInUse: (repoId) => booksInUse(client, repoId),
    categoryCounts: (repoId, book) => usedCategories(client, repoId, book),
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

export function historySource(cfg: AppConfig): HistorySource {
  const git = mirrorOf(cfg);
  return {
    moveToTip: () => git.moveToTip(),
    tip: () => git.tip(),
    isAncestor: (sha) => git.isAncestor(sha),
    log: (from, to) => git.log(from, to),
    show: (sha, path) => git.show(sha, path),
    exists: (sha, path) => git.exists(sha, path),
    renames: (before, after) => git.nameStatus(before, after),
    tree: (sha) => treeAt(cfg, sha),
    title: (root, book) => bookTitle(root, book),
    categories: (root, book) => categoriesAt(root, book),
  };
}

async function tryLock(client: pg.PoolClient, repoId: number) {
  const lock = await client.query(`SELECT pg_try_advisory_xact_lock($1) AS ok`, [repoId]);
  return Boolean(lock.rows[0].ok);
}

async function repoState(client: pg.PoolClient, repoId: number, forUpdate: boolean) {
  const state = await client.query(
    `SELECT processed_sha, category_alert FROM annotation.repo_state WHERE repo_id = $1${forUpdate ? ' FOR UPDATE' : ''}`,
    [repoId],
  );
  return {
    processedSha: (state.rows[0]?.processed_sha as string | null) ?? null,
    categoryAlert: state.rows[0]?.category_alert ?? null,
  };
}

async function markProcessed(client: pg.PoolClient, repoId: number, sha: string) {
  await client.query(`UPDATE annotation.repo_state SET processed_sha = $2, last_reconciled_at = now() WHERE repo_id = $1`, [repoId, sha]);
}

async function finishReconcile(client: pg.PoolClient, repoId: number, sha: string, alert: unknown) {
  await client.query(
    `UPDATE annotation.repo_state SET processed_sha = $2, category_alert = $3::jsonb, last_reconciled_at = now() WHERE repo_id = $1`,
    [repoId, sha, alert ? JSON.stringify(alert) : null],
  );
}

async function openBatches(client: pg.PoolClient, repoId: number) {
  const batches = await client.query(`SELECT batch_id, annotation_ids, source FROM annotation.batches WHERE repo_id = $1 AND state = 'open'`, [repoId]);
  return batches.rows.map((row) => ({
    batchId: String(row.batch_id),
    annotationIds: Array.isArray(row.annotation_ids) ? row.annotation_ids.map(String) : [],
    source: String(row.source ?? ''),
  }));
}

async function openAnnotations(client: pg.PoolClient, repoId: number) {
  const open = await client.query(
    `SELECT * FROM annotation.annotations WHERE repo_id = $1 AND status IN ('open', 'in_progress') ORDER BY last_seq`,
    [repoId],
  );
  return open.rows.map((row) => projectionFromRow(row));
}

async function savePullRequest(
  client: pg.PoolClient,
  row: { repoId: number; number: number; url: string | null; mergeSha: string; mergedBy: string | null },
) {
  await client.query(
    `INSERT INTO annotation.merged_pull_requests (repo_id, pr, pr_url, merge_sha, merged_by)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (repo_id, pr) DO UPDATE SET pr_url = EXCLUDED.pr_url, merge_sha = EXCLUDED.merge_sha, merged_by = EXCLUDED.merged_by`,
    [row.repoId, row.number, row.url, row.mergeSha, row.mergedBy],
  );
}

async function booksInUse(client: pg.PoolClient, repoId: number) {
  const books = await client.query(`SELECT DISTINCT book FROM annotation.annotations WHERE repo_id = $1`, [repoId]);
  return books.rows.map((row) => row.book as string);
}
