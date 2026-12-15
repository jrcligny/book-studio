import type pg from 'pg';
import { canonicalJson } from '@book-studio/platform';
import type { Projection } from '../domain/projection.ts';
import { projectionFromRow } from './store.ts';

export interface ListFilter {
  repoId: number;
  book?: string;
  chapter?: string;
  status?: string;
  category?: string;
  triage?: string;
  anchorState?: string;
  limit: number;
  cursor?: string;
}

export async function listAnnotations(client: pg.PoolClient, filter: ListFilter): Promise<{ items: Projection[]; nextCursor: string | null }> {
  const where = ['repo_id = $1'];
  const params: unknown[] = [filter.repoId];
  const add = (sql: string, value: unknown) => {
    params.push(value);
    where.push(sql.replace('?', `$${params.length}`));
  };
  if (filter.book) add('book = ?', filter.book);
  if (filter.chapter) add('source = ?', filter.chapter);
  if (filter.status) add('status = ?', filter.status);
  if (filter.category) add('category = ?', filter.category);
  if (filter.triage) add('triage = ?', filter.triage);
  if (filter.anchorState === 'ambiguous') add(`anchor_method = ?`, 'ambiguous');
  else if (filter.anchorState) add('anchor_state = ?', filter.anchorState);
  if (filter.cursor) add('last_seq < ?', Number(filter.cursor));
  params.push(filter.limit + 1);
  const res = await client.query(
    `SELECT * FROM annotation.annotations WHERE ${where.join(' AND ')} ORDER BY last_seq DESC LIMIT $${params.length}`,
    params,
  );
  const rows = res.rows.map(projectionFromRow);
  const extra = rows.length > filter.limit;
  const items = extra ? rows.slice(0, filter.limit) : rows;
  return { items, nextCursor: extra ? String(items[items.length - 1].lastSeq) : null };
}

export interface EventPayload {
  type?: string;
  body?: string;
  verdict?: string;
  target?: { source?: string; selector?: { quote?: { exact?: string; prefix?: string; suffix?: string } } };
  decision?: string;
  pr?: number | string;
  pr_url?: string;
  event_id?: string;
  proposed_resolved_in_sha?: string;
  actor?: { kind?: string; id?: string };
  on_behalf_of?: { id?: string };
}

export async function eventsFor(client: pg.PoolClient, annotationId: string): Promise<{ seq: number; recordedAt: string; payload: EventPayload }[]> {
  const res = await client.query(
    `SELECT seq, recorded_at, payload FROM annotation.events WHERE annotation_id = $1 ORDER BY seq`,
    [annotationId],
  );
  return res.rows.map((r) => ({
    seq: Number(r.seq),
    recordedAt: new Date(r.recorded_at).toISOString(),
    payload: (r.payload ?? {}) as EventPayload,
  }));
}

export async function exportEvents(client: pg.PoolClient, filter: ListFilter): Promise<{ jsonl: string; lineCount: number; maxSeq: number; nextCursor: string | null }> {
  const { items, nextCursor } = await listAnnotations(client, filter);
  if (!items.length) return { jsonl: '', lineCount: 0, maxSeq: 0, nextCursor };
  const ids = items.map((i) => i.annotationId);
  const res = await client.query(
    `SELECT seq, recorded_at, payload FROM annotation.events WHERE annotation_id = ANY($1) ORDER BY seq`,
    [ids],
  );
  const lines = res.rows.map((r) => {
    const payload = { ...r.payload, seq: Number(r.seq), recorded_at: new Date(r.recorded_at).toISOString().replace(/\.\d{3}Z$/, 'Z') };
    return canonicalJson(payload);
  });
  return {
    jsonl: lines.join('\n') + '\n',
    lineCount: lines.length,
    maxSeq: lines.length ? Number(res.rows[res.rows.length - 1].seq) : 0,
    nextCursor,
  };
}

export async function usedCategories(client: pg.PoolClient, repoId: number, book: string): Promise<Map<string, number>> {
  const res = await client.query(
    `SELECT payload->>'category' AS category, count(*)::int AS n
     FROM annotation.events WHERE repo_id = $1 AND book = $2 AND type = 'created'
     GROUP BY 1`,
    [repoId, book],
  );
  return new Map(res.rows.map((r) => [r.category as string, Number(r.n)]));
}

const OPEN_TRIAGE = `triage <> 'none' AND status IN ('open', 'in_progress')`;

const PENDING_VERDICTS = `EXISTS (SELECT 1 FROM annotation.events e WHERE e.annotation_id = a.annotation_id AND e.payload ? 'verdict')
  AND NOT EXISTS (
    SELECT 1 FROM annotation.events h
    WHERE h.annotation_id = a.annotation_id
      AND h.payload->'actor'->>'kind' = 'human'
      AND h.payload->>'type' IN ('commented', 'resolved', 'status_changed', 'triaged', 'reopened', 'recategorized')
      AND h.seq > (SELECT max(v.seq) FROM annotation.events v WHERE v.annotation_id = a.annotation_id AND v.payload ? 'verdict')
  )`;

export async function shellCounts(client: pg.PoolClient): Promise<{ triage: number; verdicts: number }> {
  const triage = await client.query(`SELECT count(*)::int AS n FROM annotation.annotations WHERE ${OPEN_TRIAGE}`);
  const verdicts = await client.query(`SELECT count(*)::int AS n FROM annotation.annotations a WHERE ${PENDING_VERDICTS}`);
  return { triage: Number(triage.rows[0].n), verdicts: Number(verdicts.rows[0].n) };
}

export async function openTriage(client: pg.PoolClient, repoId: number): Promise<Projection[]> {
  const res = await client.query(
    `SELECT * FROM annotation.annotations WHERE repo_id = $1 AND ${OPEN_TRIAGE} ORDER BY last_seq DESC`,
    [repoId],
  );
  return res.rows.map((row) => projectionFromRow(row));
}

export async function openTriageIds(client: pg.PoolClient): Promise<string[]> {
  const res = await client.query(`SELECT annotation_id FROM annotation.annotations WHERE ${OPEN_TRIAGE} ORDER BY last_seq DESC`);
  return res.rows.map((row) => row.annotation_id as string);
}

export async function pendingVerdictIds(client: pg.PoolClient): Promise<string[]> {
  const res = await client.query(`SELECT a.annotation_id FROM annotation.annotations a WHERE ${PENDING_VERDICTS} ORDER BY a.last_seq DESC`);
  return res.rows.map((row) => row.annotation_id as string);
}

export async function searchAnnotationIds(client: pg.PoolClient, query: string): Promise<string[]> {
  if (!query) return [];
  const res = await client.query(
    `SELECT annotation_id FROM annotation.annotations
     WHERE body ILIKE $1 OR coalesce(suggested_text, '') ILIKE $1 OR category ILIKE $1
     ORDER BY last_seq DESC LIMIT 50`,
    [`%${query.replace(/[%_]/g, '')}%`],
  );
  return res.rows.map((row) => row.annotation_id as string);
}
