import type { Principal } from '../domain/principal.ts';
import type { Projection } from '../domain/projection.ts';
import { NotFound, Validation } from '../domain/errors.ts';
import { authorize } from './authorize.ts';
import type { AnnotationRepository, BooksSource, Clock, IdGenerator } from './ports.ts';
import { categoryOrThrow, envelope, optNum, requireSha, str } from './write-support.ts';

const TRIAGE_KEYS = ['body', 'category', 'action', 'severity', 'acceptance_criteria', 'suggested_text', 'style_rule', 'tags', 'note'] as const;

export async function postEvent(
  repo: AnnotationRepository,
  books: BooksSource,
  ids: IdGenerator,
  clock: Clock,
  principal: Principal,
  id: string,
  body: Record<string, unknown>,
): Promise<{ seq: number; annotation: Projection; eventId: string }> {
  const type = body.type as string;
  authorize(principal, type === 'reanchored' ? 'reanchored' : type);
  const row = await repo.ensureRepo();
  const current = await repo.get(id);
  if (!current) throw new NotFound('annotation not found');
  const event = envelope(ids, clock, principal, type, id, fieldsFor(books, type, body, current));
  const result = await repo.append({
    repoId: row.id,
    book: current.book,
    event,
    principal: principal.principal,
    expectedSeq: optNum(body.expected_seq),
    dedupeKey: body.request_id ? `mcp:${principal.principal}:${body.request_id}` : null,
  });
  return { seq: result.seq, annotation: result.annotation, eventId: result.eventId };
}

function fieldsFor(books: BooksSource, type: string, body: Record<string, unknown>, current: Projection) {
  if (type === 'commented') return commentedFields(body);
  if (type === 'resolved' || (type === 'triaged' && body.decision === 'resolve')) return resolvedFields(books, type, body);
  if (type === 'triaged') return triagedFields(books, body, current);
  if (type === 'reopened') return { reason: body.reason };
  if (type === 'recategorized') return recategorizedFields(books, body, current);
  if (type === 'status_changed') return statusFields(body, current);
  if (type === 'reanchored') return reanchoredFields(books, body, current);
  throw new Validation(`unsupported event type ${type}`);
}

function commentedFields(body: Record<string, unknown>) {
  const fields: Record<string, unknown> = { body: body.body };
  if (body.reply_to) fields.reply_to = body.reply_to;
  if (body.pr) fields.pr = body.pr;
  if (body.pr_url) fields.pr_url = body.pr_url;
  return fields;
}

function resolvedFields(books: BooksSource, type: string, body: Record<string, unknown>) {
  const sha = str(body.resolved_in_sha) || str(body.sha) || books.tip();
  requireSha(books, sha);
  const fields: Record<string, unknown> = { resolution_type: body.resolution_type, resolved_in_sha: sha };
  if (body.note) fields.note = body.note;
  if (body.pr) fields.pr = body.pr;
  if (body.pr_url) fields.pr_url = body.pr_url;
  if (body.duplicate_of) fields.duplicate_of = body.duplicate_of;
  if (type === 'triaged') fields.decision = 'resolve';
  return fields;
}

function triagedFields(books: BooksSource, body: Record<string, unknown>, current: Projection) {
  const fields: Record<string, unknown> = { decision: body.decision, base_sha: body.base_sha || books.tip() };
  requireSha(books, String(fields.base_sha));
  if (body.decision === 'keep' || body.target) fields.target = body.target ?? current.target;
  if (body.decision === 'keep' && !fields.target) throw new Validation('keep requires a target');
  for (const key of TRIAGE_KEYS) {
    if (body[key] != null) fields[key] = body[key];
  }
  if (body.category) categoryOrThrow(books, String(fields.base_sha), current.book, str(body.category), false);
  return fields;
}

function recategorizedFields(books: BooksSource, body: Record<string, unknown>, current: Projection) {
  categoryOrThrow(books, current.baseSha || books.tip(), current.book, str(body.to), true);
  const fields: Record<string, unknown> = { from: body.from ?? current.category, to: body.to };
  if (body.note) fields.note = body.note;
  return fields;
}

function statusFields(body: Record<string, unknown>, current: Projection) {
  const fields: Record<string, unknown> = { from: body.from ?? current.status, to: body.to };
  if (body.reason) fields.reason = body.reason;
  if (body.batch_id) fields.batch_id = body.batch_id;
  return fields;
}

function reanchoredFields(books: BooksSource, body: Record<string, unknown>, current: Projection) {
  const sha = str(body.base_sha) || books.tip();
  requireSha(books, sha);
  return {
    base_sha: sha,
    previous_base_sha: current.baseSha,
    anchor_state: 'exact',
    method: 'manual',
    needs_triage: false,
    score: 1,
    surrounding: body.surrounding ?? 'unchanged',
    target: body.target ?? current.target,
  };
}
