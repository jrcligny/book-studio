import type { Principal } from '../domain/principal.ts';
import { NotFound, Validation } from '../domain/errors.ts';
import { authorize } from './authorize.ts';
import type { AnnotationRepository, AppendResult, BooksSource, Clock, IdGenerator } from './ports.ts';
import { envelope, optNum, requireSha, str } from './write-support.ts';

const VERDICT_KEYS = ['batch_id', 'commit_sha', 'proposed_resolved_in_sha', 'pr', 'pr_url'] as const;

export async function recordVerdict(
  repo: AnnotationRepository,
  books: BooksSource,
  ids: IdGenerator,
  clock: Clock,
  principal: Principal,
  body: Record<string, unknown>,
): Promise<AppendResult> {
  authorize(principal, 'verdict');
  const row = await repo.ensureRepo();
  const annotationId = str(body.annotation_id);
  const current = await repo.get(annotationId);
  if (!current) throw new NotFound('annotation not found');
  const proposed = str(body.proposed_resolved_in_sha);
  if (proposed) requireSha(books, proposed);
  if (body.batch_id) await assertInBatch(repo, body);
  const event = envelope(ids, clock, principal, 'commented', annotationId, verdictFields(body));
  return repo.append({
    repoId: row.id,
    book: current.book,
    event,
    principal: principal.principal,
    expectedSeq: optNum(body.expected_seq),
    dedupeKey: body.request_id ? `mcp:${principal.principal}:${body.request_id}` : null,
  });
}

async function assertInBatch(repo: AnnotationRepository, body: Record<string, unknown>) {
  const batch = await repo.batchOf(String(body.batch_id));
  if (!batch) throw new Validation('batch is not registered', 'not_in_batch');
  if (!batch.annotationIds.includes(body.annotation_id as string)) {
    throw new Validation('annotation is not in the batch', 'not_in_batch');
  }
}

function verdictFields(body: Record<string, unknown>) {
  const fields: Record<string, unknown> = { body: body.justification || body.body, verdict: body.verdict };
  for (const key of VERDICT_KEYS) {
    if (body[key] != null) fields[key] = body[key];
  }
  return fields;
}
