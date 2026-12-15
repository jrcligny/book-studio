import type pg from 'pg';
import { cpLen, sectionRange, zoneRange, type Quote } from '@book-studio/anchoring';
import type { Principal } from './auth.ts';
import { authorize } from './auth.ts';
import {
  assertAnnotatable,
  buildPassage,
  categoriesAt,
  mirrorOf,
  readSource,
  treeAt,
} from './books.ts';
import type { AppConfig } from './config.ts';
import { HttpError } from './errors.ts';
import type { Projection } from './projection.ts';
import { appendEvent, envelope, ensureRepo, getAnnotation } from './store.ts';

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function optNum(value: unknown): number | null {
  return typeof value === 'number' ? value : null;
}

function requireSha(cfg: AppConfig, sha: string): void {
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new HttpError(422, 'invalid_input', 'sha must be 40 hex characters');
  if (!mirrorOf(cfg).isAncestor(sha)) throw new HttpError(422, 'sha_not_default_branch', 'sha is not on the default branch');
}

function categoryOrThrow(root: string, book: string, id: string, creating: boolean) {
  const list = categoriesAt(root, book);
  const cat = list.find((c) => c.id === id);
  if (!cat) throw new HttpError(422, 'invalid_input', `category ${id} is not in the book's list`);
  if (creating && cat.deprecated) throw new HttpError(422, 'invalid_input', `category ${id} is deprecated`);
  return cat;
}

export async function createAnnotation(client: pg.PoolClient, cfg: AppConfig, principal: Principal, body: Record<string, unknown>): Promise<Projection> {
  authorize(principal, 'created');
  const repo = await ensureRepo(client, cfg.booksOwner, cfg.booksName, cfg.booksBranch);
  const tip = mirrorOf(cfg).tip();
  const baseSha = str(body.base_sha) || tip;
  requireSha(cfg, baseSha);
  const scope = body.scope as string;
  if (!['passage', 'section', 'chapter', 'book', 'cross_chapter'].includes(scope)) {
    throw new HttpError(422, 'invalid_input', 'unknown scope');
  }
  let book = body.book as string | undefined;
  let target: Record<string, unknown> | undefined;
  let targets: unknown[] | undefined;
  if (scope === 'book') {
    if (!book) throw new HttpError(422, 'invalid_input', 'book is required');
    target = { kind: 'book', book };
  } else if (scope === 'cross_chapter') {
    throw new HttpError(422, 'invalid_input', 'cross_chapter capture is not in the MVP UI; send targets through a later revision');
  } else {
    const source = str(body.source);
    if (!source) throw new HttpError(422, 'invalid_input', 'source is required');
    const root = treeAt(cfg, baseSha);
    const info = assertAnnotatable(root, source);
    book = info.book;
    const text = readSource(cfg, baseSha, source);
    if (scope === 'passage') {
      const built = buildPassage(text, Number(body.start), Number(body.end), cfg);
      target = {
        kind: 'passage',
        source,
        selector: {
          quote: { type: 'TextQuoteSelector', ...built.quote },
          position: { type: 'TextPositionSelector', ...built.position },
          heading_path: built.headingPath,
        },
      };
    } else if (scope === 'section') {
      const heading = body.heading_path as string[];
      if (!heading?.length) throw new HttpError(422, 'invalid_input', 'heading_path is required');
      if (!sectionRange(text, heading)) throw new HttpError(422, 'invalid_input', 'heading path was not found');
      target = { kind: 'section', source, heading_path: heading };
    } else {
      target = { kind: 'chapter', source };
    }
  }
  categoryOrThrow(treeAt(cfg, baseSha), book!, str(body.category), true);
  const fields: Record<string, unknown> = {
    base_sha: baseSha,
    scope,
    category: body.category,
    action: body.action,
    severity: body.severity,
    body: body.body,
    target,
  };
  if (targets) fields.targets = targets;
  for (const key of ['acceptance_criteria', 'suggested_text', 'style_rule', 'tags', 'supersedes'] as const) {
    if (body[key] != null && body[key] !== '') fields[key] = body[key];
  }
  const event = envelope(principal, 'created', undefined, fields);
  const result = await appendEvent(client, { repoId: repo.id, book, event, principal: principal.principal });
  return result.annotation;
}

export async function postEvent(client: pg.PoolClient, cfg: AppConfig, principal: Principal, id: string, body: Record<string, unknown>): Promise<{ seq: number; annotation: Projection; eventId: string }> {
  const type = body.type as string;
  authorize(principal, type === 'reanchored' ? 'reanchored' : type);
  const repo = await ensureRepo(client, cfg.booksOwner, cfg.booksName, cfg.booksBranch);
  const current = await getAnnotation(client, id);
  if (!current) throw new HttpError(404, 'not_found', 'annotation not found');
  const fields: Record<string, unknown> = {};
  if (type === 'commented') {
    fields.body = body.body;
    if (body.reply_to) fields.reply_to = body.reply_to;
    if (body.pr) fields.pr = body.pr;
    if (body.pr_url) fields.pr_url = body.pr_url;
  } else if (type === 'resolved' || (type === 'triaged' && body.decision === 'resolve')) {
    const sha = str(body.resolved_in_sha) || str(body.sha) || mirrorOf(cfg).tip();
    requireSha(cfg, sha);
    fields.resolution_type = body.resolution_type;
    fields.resolved_in_sha = sha;
    if (body.note) fields.note = body.note;
    if (body.pr) fields.pr = body.pr;
    if (body.pr_url) fields.pr_url = body.pr_url;
    if (body.duplicate_of) fields.duplicate_of = body.duplicate_of;
    if (type === 'triaged') fields.decision = 'resolve';
  } else if (type === 'triaged') {
    fields.decision = body.decision;
    fields.base_sha = body.base_sha || mirrorOf(cfg).tip();
    requireSha(cfg, String(fields.base_sha));
    if (body.decision === 'keep' || body.target) fields.target = body.target ?? current.target;
    if (body.decision === 'keep' && !fields.target) throw new HttpError(422, 'invalid_input', 'keep requires a target');
    for (const key of ['body', 'category', 'action', 'severity', 'acceptance_criteria', 'suggested_text', 'style_rule', 'tags', 'note'] as const) {
      if (body[key] != null) fields[key] = body[key];
    }
    if (body.category) categoryOrThrow(treeAt(cfg, String(fields.base_sha)), current.book, str(body.category), false);
  } else if (type === 'reopened') {
    fields.reason = body.reason;
  } else if (type === 'recategorized') {
    const root = treeAt(cfg, current.baseSha || mirrorOf(cfg).tip());
    categoryOrThrow(root, current.book, str(body.to), true);
    fields.from = body.from ?? current.category;
    fields.to = body.to;
    if (body.note) fields.note = body.note;
  } else if (type === 'status_changed') {
    fields.from = body.from ?? current.status;
    fields.to = body.to;
    if (body.reason) fields.reason = body.reason;
    if (body.batch_id) fields.batch_id = body.batch_id;
  } else if (type === 'reanchored') {
    const sha = str(body.base_sha) || mirrorOf(cfg).tip();
    requireSha(cfg, sha);
    fields.base_sha = sha;
    fields.previous_base_sha = current.baseSha;
    fields.anchor_state = 'exact';
    fields.method = 'manual';
    fields.needs_triage = false;
    fields.score = 1;
    fields.surrounding = body.surrounding ?? 'unchanged';
    fields.target = body.target ?? current.target;
  } else {
    throw new HttpError(422, 'invalid_input', `unsupported event type ${type}`);
  }
  const event = envelope(principal, type, id, fields);
  const result = await appendEvent(client, {
    repoId: repo.id,
    book: current.book,
    event,
    principal: principal.principal,
    expectedSeq: optNum(body.expected_seq),
    dedupeKey: body.request_id ? `mcp:${principal.principal}:${body.request_id}` : null,
  });
  return { seq: result.seq, annotation: result.annotation, eventId: result.eventId };
}

export function quoteOf(annotation: Projection): Quote | null {
  const selector = annotation.target?.selector as { quote?: Quote } | undefined;
  return selector?.quote ?? null;
}

export function zoneOfText(annotation: Projection, text: string): { start: number; end: number } | null {
  if (annotation.scope === 'chapter') return { start: 0, end: cpLen(text) };
  if (annotation.scope === 'section') {
    const path = annotation.target?.heading_path as string[] | undefined;
    return path ? sectionRange(text, path) : null;
  }
  const quote = quoteOf(annotation);
  if (!quote) return null;
  const at = text.indexOf(quote.exact);
  if (at < 0) return zoneRange(text, 0, Math.min(cpLen(text), 1));
  const start = Array.from(text.slice(0, at)).length;
  return zoneRange(text, start, start + cpLen(quote.exact));
}

export async function recordVerdict(client: pg.PoolClient, cfg: AppConfig, principal: Principal, body: Record<string, unknown>) {
  authorize(principal, 'verdict');
  const repo = await ensureRepo(client, cfg.booksOwner, cfg.booksName, cfg.booksBranch);
  const annotationId = str(body.annotation_id);
  const current = await getAnnotation(client, annotationId);
  if (!current) throw new HttpError(404, 'not_found', 'annotation not found');
  const proposed = str(body.proposed_resolved_in_sha);
  if (proposed) requireSha(cfg, proposed);
  if (body.batch_id) {
    const batch = await client.query(`SELECT annotation_ids FROM annotation.batches WHERE batch_id = $1`, [body.batch_id]);
    if (!batch.rowCount) throw new HttpError(422, 'not_in_batch', 'batch is not registered');
    if (!batch.rows[0].annotation_ids.includes(body.annotation_id)) throw new HttpError(422, 'not_in_batch', 'annotation is not in the batch');
  }
  const fields: Record<string, unknown> = { body: body.justification || body.body, verdict: body.verdict };
  for (const key of ['batch_id', 'commit_sha', 'proposed_resolved_in_sha', 'pr', 'pr_url'] as const) {
    if (body[key] != null) fields[key] = body[key];
  }
  const event = envelope(principal, 'commented', annotationId, fields);
  const result = await appendEvent(client, {
    repoId: repo.id,
    book: current.book,
    event,
    principal: principal.principal,
    expectedSeq: optNum(body.expected_seq),
    dedupeKey: body.request_id ? `mcp:${principal.principal}:${body.request_id}` : null,
  });
  return result;
}

function zonesTouch(a: { start: number; end: number } | null, b: { start: number; end: number } | null): boolean {
  if (!a || !b) return false;
  return a.start <= b.end + 2 && b.start <= a.end + 2;
}

export async function startBatch(client: pg.PoolClient, cfg: AppConfig, principal: Principal, ids: string[], requestId?: string) {
  authorize(principal, 'start_batch');
  const repo = await ensureRepo(client, cfg.booksOwner, cfg.booksName, cfg.booksBranch);
  if (requestId) {
    const existing = await client.query(`SELECT batch_id, annotation_ids FROM annotation.batches WHERE principal = $1 AND batch_id IN (
      SELECT payload->>'batch_id' FROM annotation.events WHERE dedupe_key = $2)`, [`mcp:${principal.principal}:${requestId}`, `batch-req:${principal.principal}:${requestId}`]);
    if (existing.rowCount) {
      return { batch_id: existing.rows[0].batch_id, accepted: existing.rows[0].annotation_ids, rejected: [] };
    }
  }
  const loaded = [];
  const rejected: { annotation_id: string; reason: string }[] = [];
  for (const id of ids) {
    const ann = await getAnnotation(client, id);
    if (!ann) {
      rejected.push({ annotation_id: id, reason: 'not_found' });
      continue;
    }
    if (ann.status !== 'open') rejected.push({ annotation_id: id, reason: 'not_open' });
    else if (ann.triage !== 'none') rejected.push({ annotation_id: id, reason: 'triage_needed' });
    else if (ann.anchorState !== 'exact') rejected.push({ annotation_id: id, reason: 'not_exact' });
    else if (ann.scope === 'book' || ann.scope === 'cross_chapter') rejected.push({ annotation_id: id, reason: 'wrong_scope' });
    else loaded.push(ann);
  }
  const sources = new Set(loaded.map((a) => a.source));
  if (sources.size > 1) {
    for (const ann of loaded) rejected.push({ annotation_id: ann.annotationId, reason: 'zone_overlap' });
    loaded.length = 0;
  }
  const text = loaded[0]?.source ? readSource(cfg, loaded[0].baseSha || mirrorOf(cfg).tip(), loaded[0].source) : '';
  const zones = new Map(loaded.map((a) => [a.annotationId, zoneOfText(a, text)]));
  // An open exact neighbour whose zone touches the selection must be included.
  if (loaded[0]?.source) {
    const neighbours = await client.query(
      `SELECT * FROM annotation.annotations WHERE repo_id = $1 AND source = $2 AND status = 'open' AND triage = 'none' AND anchor_state = 'exact'`,
      [repo.id, loaded[0].source],
    );
    const selected = new Set(loaded.map((a) => a.annotationId));
    for (const row of neighbours.rows) {
      if (selected.has(row.annotation_id)) continue;
      const other = { ...loaded[0], annotationId: row.annotation_id, scope: row.scope, target: row.target, severity: row.severity, source: row.source, baseSha: row.base_sha };
      const z = zoneOfText(other as Projection, text);
      if (loaded.some((a) => zonesTouch(zones.get(a.annotationId) ?? null, z))) {
        for (const ann of [...loaded]) rejected.push({ annotation_id: ann.annotationId, reason: 'zone_overlap' });
        loaded.length = 0;
        break;
      }
    }
  }
  const nonNits = loaded.filter((a) => a.severity !== 'nit');
  if (loaded.length && nonNits.length === 0) {
    for (const ann of loaded) rejected.push({ annotation_id: ann.annotationId, reason: 'wrong_scope' });
    loaded.length = 0;
  }
  if (!loaded.length) return { batch_id: null, accepted: [], rejected };
  const batchId = (await import('@book-studio/platform')).newId();
  await client.query(
    `INSERT INTO annotation.batches (batch_id, repo_id, book, source, annotation_ids, state, principal)
     VALUES ($1, $2, $3, $4, $5, 'open', $6)`,
    [batchId, repo.id, loaded[0].book, loaded[0].source, loaded.map((a) => a.annotationId), principal.principal],
  );
  const accepted: string[] = [];
  for (const ann of loaded) {
    const event = envelope(principal, 'status_changed', ann.annotationId, {
      from: 'open',
      to: 'in_progress',
      batch_id: batchId,
      reason: 'batch started',
    });
    await appendEvent(client, {
      repoId: repo.id,
      book: ann.book,
      event,
      principal: principal.principal,
      dedupeKey: `batch:${batchId}:${ann.annotationId}:start`,
    });
    accepted.push(ann.annotationId);
  }
  if (requestId) {
    await client.query(`UPDATE annotation.events SET dedupe_key = $1 WHERE dedupe_key = $2`, [
      `batch-req:${principal.principal}:${requestId}`,
      `batch:${batchId}:${accepted[0]}:start`,
    ]).catch(() => undefined);
  }
  return { batch_id: batchId, accepted, rejected };
}
