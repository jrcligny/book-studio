import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type pg from 'pg';
import { createEventValidator, newId, canonicalJson, type EventValidator } from '@book-studio/platform';
import { Conflict, NotFound, Validation } from '../domain/errors.ts';
import { applyEvent, assertTransition, bookOf, type AnnotationEvent, type Projection } from '../domain/projection.ts';
export type { Projection };
import type { Principal } from '../domain/principal.ts';

let validator: EventValidator | null = null;

export function eventValidator(): EventValidator {
  if (!validator) {
    const candidates = [
      resolve(import.meta.dirname, '../../../../docs/annotations/annotation-event.schema.json'),
      resolve(process.cwd(), 'docs/annotations/annotation-event.schema.json'),
      resolve(process.cwd(), '../../docs/annotations/annotation-event.schema.json'),
    ];
    const schemaPath = candidates.find((p) => existsSync(p));
    if (!schemaPath) throw new Error('annotation-event.schema.json was not found');
    validator = createEventValidator(JSON.parse(readFileSync(schemaPath, 'utf8')));
  }
  return validator;
}

export interface RepoRow {
  id: number;
  owner: string;
  name: string;
  default_branch: string;
}

export async function ensureRepo(client: pg.PoolClient, owner: string, name: string, branch: string): Promise<RepoRow> {
  const found = await client.query<RepoRow>(
    `INSERT INTO annotation.repos (owner, name, default_branch)
     VALUES ($1, $2, $3)
     ON CONFLICT (owner, name) DO UPDATE SET default_branch = EXCLUDED.default_branch
     RETURNING id, owner, name, default_branch`,
    [owner, name, branch],
  );
  await client.query(
    `INSERT INTO annotation.repo_state (repo_id) VALUES ($1) ON CONFLICT DO NOTHING`,
    [found.rows[0].id],
  );
  return found.rows[0];
}

export function projectionFromRow(row: Record<string, unknown>): Projection {
  return {
    annotationId: row.annotation_id as string,
    repoId: Number(row.repo_id),
    book: row.book as string,
    scope: row.scope as string,
    source: (row.source as string) ?? null,
    lang: row.lang as string,
    status: row.status as Projection['status'],
    anchorState: row.anchor_state as Projection['anchorState'],
    triage: row.triage as Projection['triage'],
    anchorMethod: (row.anchor_method as string) ?? null,
    anchorScore: row.anchor_score == null ? null : Number(row.anchor_score),
    surrounding: (row.surrounding as string) ?? null,
    target: (row.target as Projection['target']) ?? null,
    targets: (row.targets as Projection['targets']) ?? null,
    baseSha: (row.base_sha as string) ?? null,
    category: row.category as string,
    action: row.action as string,
    severity: row.severity as string,
    body: row.body as string,
    acceptanceCriteria: (row.acceptance_criteria as string) ?? null,
    suggestedText: (row.suggested_text as string) ?? null,
    styleRule: (row.style_rule as string) ?? null,
    tags: (row.tags as string[]) ?? null,
    resolution: (row.resolution as Projection['resolution']) ?? null,
    supersedes: (row.supersedes as string) ?? null,
    createdAt: new Date(row.created_at as string).toISOString(),
    createdBy: row.created_by as Projection['createdBy'],
    lastSeq: Number(row.last_seq),
  };
}

async function writeProjection(client: pg.PoolClient, repoId: number, state: Projection): Promise<void> {
  await client.query(
    `INSERT INTO annotation.annotations (
       annotation_id, repo_id, book, scope, source, lang, status, anchor_state, triage,
       anchor_method, anchor_score, surrounding, target, targets, base_sha, category, action,
       severity, body, acceptance_criteria, suggested_text, style_rule, tags, resolution,
       supersedes, created_at, created_by, last_seq)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14::jsonb,$15,$16,$17,$18,$19,$20,$21,$22,$23::jsonb,$24::jsonb,$25,$26,$27::jsonb,$28)
     ON CONFLICT (annotation_id) DO UPDATE SET
       source = EXCLUDED.source, lang = EXCLUDED.lang, status = EXCLUDED.status,
       anchor_state = EXCLUDED.anchor_state, triage = EXCLUDED.triage,
       anchor_method = EXCLUDED.anchor_method, anchor_score = EXCLUDED.anchor_score,
       surrounding = EXCLUDED.surrounding, target = EXCLUDED.target, targets = EXCLUDED.targets,
       base_sha = EXCLUDED.base_sha, category = EXCLUDED.category, action = EXCLUDED.action,
       severity = EXCLUDED.severity, body = EXCLUDED.body,
       acceptance_criteria = EXCLUDED.acceptance_criteria, suggested_text = EXCLUDED.suggested_text,
       style_rule = EXCLUDED.style_rule, tags = EXCLUDED.tags, resolution = EXCLUDED.resolution,
       last_seq = EXCLUDED.last_seq`,
    [
      state.annotationId, repoId, state.book, state.scope, state.source, state.lang, state.status,
      state.anchorState, state.triage, state.anchorMethod, state.anchorScore, state.surrounding,
      state.target ? JSON.stringify(state.target) : null,
      state.targets ? JSON.stringify(state.targets) : null,
      state.baseSha, state.category, state.action, state.severity, state.body, state.acceptanceCriteria,
      state.suggestedText, state.styleRule, state.tags ? JSON.stringify(state.tags) : null,
      state.resolution ? JSON.stringify(state.resolution) : null,
      state.supersedes, state.createdAt, JSON.stringify(state.createdBy), state.lastSeq,
    ],
  );
}

export interface AppendResult {
  skipped?: boolean;
  eventId: string;
  seq: number;
  annotation: Projection;
  replayed?: boolean;
}

export async function appendEvent(
  client: pg.PoolClient,
  opts: {
    repoId: number;
    book?: string;
    event: Record<string, unknown>;
    principal?: string | null;
    dedupeKey?: string | null;
    expectedSeq?: number | null;
  },
): Promise<AppendResult> {
  if (opts.dedupeKey) {
    const existing = await client.query(`SELECT seq, payload, book FROM annotation.events WHERE dedupe_key = $1`, [opts.dedupeKey]);
    if (existing.rowCount) {
      const payload = existing.rows[0].payload;
      const proj = await client.query(`SELECT * FROM annotation.annotations WHERE annotation_id = $1`, [payload.annotation_id]);
      return {
        replayed: true,
        eventId: payload.event_id,
        seq: Number(existing.rows[0].seq),
        annotation: projectionFromRow(proj.rows[0]),
      };
    }
  }
  const checked = eventValidator().validate(opts.event);
  if (!checked.ok) {
    throw new Validation(checked.errors.map((e) => `${e.path} ${e.message}`).join('; '));
  }
  const event = opts.event;
  let previous: Projection | null = null;
  if (event.type !== 'created') {
    const locked = await client.query(`SELECT * FROM annotation.annotations WHERE annotation_id = $1 FOR UPDATE`, [event.annotation_id]);
    if (!locked.rowCount) throw new NotFound('annotation not found');
    previous = projectionFromRow(locked.rows[0]);
    if (opts.expectedSeq != null && previous.lastSeq !== opts.expectedSeq) {
      throw new Conflict(`expected seq ${opts.expectedSeq}, current is ${previous.lastSeq}`);
    }
    if (event.type === 'reanchored' && event.actor && (event.actor as { kind: string }).kind === 'service' && previous.status === 'resolved') {
      return { skipped: true, eventId: '', seq: previous.lastSeq, annotation: previous };
    }
    assertTransition(previous, event as unknown as AnnotationEvent);
  }
  const book = opts.book ?? (previous ? previous.book : bookOf(event as unknown as AnnotationEvent));
  const inserted = await client.query(
    `INSERT INTO annotation.events (event_id, annotation_id, repo_id, book, payload, principal, dedupe_key)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)
     RETURNING seq, recorded_at`,
    [event.event_id, event.annotation_id, opts.repoId, book, JSON.stringify(event), opts.principal ?? null, opts.dedupeKey ?? null],
  );
  const seq = Number(inserted.rows[0].seq);
  const next = applyEvent(previous, event as unknown as AnnotationEvent, seq, book);
  next.repoId = opts.repoId;
  await writeProjection(client, opts.repoId, next);
  return { eventId: String(event.event_id), seq, annotation: next };
}

export function envelope(principal: Principal, type: string, annotationId: string | undefined, fields: Record<string, unknown>): Record<string, unknown> {
  const eventId = newId();
  const event: Record<string, unknown> = {
    schema_version: '1.0',
    event_id: eventId,
    annotation_id: type === 'created' ? eventId : annotationId,
    type,
    ts: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    actor: principal.actor,
    ...fields,
  };
  if (principal.onBehalfOf) event.on_behalf_of = principal.onBehalfOf;
  return event;
}

export async function getAnnotation(client: pg.PoolClient, id: string): Promise<Projection | null> {
  const res = await client.query(`SELECT * FROM annotation.annotations WHERE annotation_id = $1`, [id]);
  return res.rowCount ? projectionFromRow(res.rows[0]) : null;
}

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

export async function rebuildProjection(client: pg.PoolClient): Promise<number> {
  const res = await client.query(`SELECT seq, book, payload FROM annotation.events ORDER BY seq`);
  const folded = new Map<string, Projection>();
  for (const row of res.rows) {
    const payload = row.payload;
    folded.set(payload.annotation_id, applyEvent(folded.get(payload.annotation_id) ?? null, payload, Number(row.seq), row.book));
  }
  await client.query(`DELETE FROM annotation.annotations`);
  let repoId = 1;
  const repo = await client.query(`SELECT id FROM annotation.repos LIMIT 1`);
  if (repo.rowCount) repoId = Number(repo.rows[0].id);
  for (const state of folded.values()) await writeProjection(client, state.repoId ?? repoId, state);
  return folded.size;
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
