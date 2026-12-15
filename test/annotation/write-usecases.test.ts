import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAnnotation } from '../../src/modules/annotation/application/create-annotation.ts';
import { postEvent } from '../../src/modules/annotation/application/post-event.ts';
import { recordVerdict } from '../../src/modules/annotation/application/record-verdict.ts';
import { startBatch } from '../../src/modules/annotation/application/start-batch.ts';
import type { AnnotationRepository, AppendInput, BooksSource, OpenExactRow } from '../../src/modules/annotation/application/ports.ts';
import { Forbidden, NotFound, Validation } from '../../src/modules/annotation/domain/errors.ts';
import type { Principal } from '../../src/modules/annotation/domain/principal.ts';
import type { Projection } from '../../src/modules/annotation/domain/projection.ts';

const SHA = 'a'.repeat(40);

const books: BooksSource = {
  tip: () => SHA,
  isAncestor: (sha) => sha === SHA,
  tree: () => '/tree',
  annotatable: () => ({ book: 'echantillon' }),
  read: () => '# Title\n\nhello world this is a long enough passage\n',
  categories: () => [{ id: 'style' }, { id: 'old', deprecated: true }],
  passage: (text, start, end) => ({
    quote: { exact: text.slice(start, end), prefix: 'pre ', suffix: ' suf' },
    headingPath: ['Title'],
    position: { start, end },
  }),
};

const clock = { now: () => '2020-01-01T00:00:00Z' };
const ids = { newId: () => `id-${Math.random().toString(16).slice(2)}` };

function principal(role: Principal['role']): Principal {
  return { kind: role.startsWith('ai') ? 'ai' : 'human', role, channel: 'mcp', actor: { kind: role.startsWith('ai') ? 'ai' : 'human', id: 'jrcligny' }, principal: 'jrcligny' };
}

function blank(id: string, over: Partial<Projection> = {}): Projection {
  return {
    annotationId: id, book: 'echantillon', scope: 'chapter', source: 'echantillon/02.md', lang: 'fr',
    status: 'open', anchorState: 'exact', triage: 'none', anchorMethod: null, anchorScore: null,
    surrounding: null, target: { kind: 'chapter', source: 'echantillon/02.md' }, targets: null,
    baseSha: SHA, category: 'style', action: 'fix', severity: 'major', body: 'note',
    acceptanceCriteria: null, suggestedText: null, styleRule: null, tags: null, resolution: null,
    supersedes: null, createdAt: clock.now(), createdBy: { kind: 'human', id: 'jrcligny' }, lastSeq: 1,
    ...over,
  };
}

function memory(seed: Projection[] = [], neighbours: OpenExactRow[] = []) {
  const annotations = new Map(seed.map((ann) => [ann.annotationId, ann]));
  const events: AppendInput[] = [];
  const batches = new Map<string, string[]>();
  const replays = new Map<string, { batchId: string; annotationIds: string[] }>();
  const retargets: string[][] = [];
  const repo: AnnotationRepository = {
    async ensureRepo() { return { id: 7 }; },
    async get(id) { return annotations.get(id) ?? null; },
    async append(input) {
      events.push(input);
      const id = String(input.event.annotation_id);
      const next = annotations.get(id) ?? blank(id, { book: String(input.book ?? 'echantillon'), scope: String(input.event.scope ?? 'chapter') });
      if (input.event.type === 'status_changed') next.status = input.event.to as Projection['status'];
      annotations.set(id, { ...next });
      return { eventId: String(input.event.event_id), seq: events.length, annotation: annotations.get(id)! };
    },
    async batchOf(batchId) {
      const annotationIds = batches.get(batchId);
      return annotationIds ? { annotationIds } : null;
    },
    async batchForRequest(auditKey, dedupeKey) { return replays.get(`${auditKey}|${dedupeKey}`) ?? null; },
    async openExact() { return neighbours; },
    async insertBatch(row) { batches.set(row.batchId, row.annotationIds); },
    async retargetDedupe(next, current) { retargets.push([next, current]); },
    async list() { return { items: [], nextCursor: null }; },
    async events() { return []; },
    async exportEvents() { return { jsonl: '', lineCount: 0, maxSeq: 0, nextCursor: null }; },
    async counts() { return { triage: 0, verdicts: 0 }; },
    async openTriage() { return []; },
    async openTriageIds() { return []; },
    async pendingVerdictIds() { return []; },
    async searchIds() { return []; },
    async tryLock() { return true; },
    async state() { return { processedSha: null, categoryAlert: null }; },
    async stateForUpdate() { return { processedSha: null, categoryAlert: null }; },
    async markProcessed() {},
    async finish() {},
    async openBatches() { return []; },
    async openAnnotations() { return []; },
    async savePullRequest() {},
    async booksInUse() { return []; },
    async categoryCounts() { return new Map(); },
  };
  return { repo, events, batches, replays, retargets };
}

test('create stores a created event for a chapter', async () => {
  const mem = memory();
  const ann = await createAnnotation(mem.repo, books, ids, clock, principal('reviewer'), {
    scope: 'chapter', source: 'echantillon/02.md', category: 'style', action: 'fix', severity: 'major', body: 'note',
  });
  assert.equal(ann.book, 'echantillon');
  assert.equal(mem.events[0].event.type, 'created');
  assert.equal(mem.events[0].event.annotation_id, mem.events[0].event.event_id);
  assert.equal(mem.events[0].event.ts, clock.now());
  assert.equal(mem.events[0].repoId, 7);
});

test('create rejects an unknown scope, a deprecated category, and a foreign sha', async () => {
  const mem = memory();
  const who = principal('reviewer');
  await assert.rejects(() => createAnnotation(mem.repo, books, ids, clock, who, { scope: 'page' }), Validation);
  await assert.rejects(() => createAnnotation(mem.repo, books, ids, clock, who, chapterBody({ category: 'old' })), (err: unknown) => {
    assert.ok(err instanceof Validation);
    assert.match(err.message, /deprecated/);
    return true;
  });
  await assert.rejects(() => createAnnotation(mem.repo, books, ids, clock, who, chapterBody({ base_sha: 'b'.repeat(40) })), (err: unknown) => {
    assert.ok(err instanceof Validation);
    assert.equal(err.code, 'sha_not_default_branch');
    return true;
  });
});

test('create builds a passage target and refuses a viewer', async () => {
  const mem = memory();
  await createAnnotation(mem.repo, books, ids, clock, principal('reviewer'), {
    scope: 'passage', source: 'echantillon/02.md', start: 0, end: 20, category: 'style', action: 'fix', severity: 'nit', body: 'x',
  });
  const target = mem.events[0].event.target as { kind: string; selector: { quote: { type: string } } };
  assert.equal(target.kind, 'passage');
  assert.equal(target.selector.quote.type, 'TextQuoteSelector');
  await assert.rejects(() => createAnnotation(mem.repo, books, ids, clock, principal('viewer'), chapterBody()), Forbidden);
});

test('postEvent appends a comment and refuses a missing annotation', async () => {
  const mem = memory([blank('ann-1')]);
  const result = await postEvent(mem.repo, books, ids, clock, principal('reviewer'), 'ann-1', { type: 'commented', body: 'seen', request_id: 'r1' });
  assert.equal(result.eventId, mem.events[0].event.event_id);
  assert.equal(mem.events[0].dedupeKey, 'mcp:jrcligny:r1');
  assert.equal(mem.events[0].event.body, 'seen');
  await assert.rejects(() => postEvent(mem.repo, books, ids, clock, principal('reviewer'), 'missing', { type: 'commented', body: 'x' }), NotFound);
  await assert.rejects(() => postEvent(mem.repo, books, ids, clock, principal('ai-writer'), 'ann-1', { type: 'resolved' }), Forbidden);
});

test('postEvent resolves, reanchors, and rejects an unknown type', async () => {
  const mem = memory([blank('ann-1')]);
  const who = principal('reviewer');
  await postEvent(mem.repo, books, ids, clock, who, 'ann-1', { type: 'resolved', resolution_type: 'applied' });
  assert.equal(mem.events[0].event.resolved_in_sha, SHA);
  await postEvent(mem.repo, books, ids, clock, who, 'ann-1', { type: 'reanchored' });
  assert.equal(mem.events[1].event.method, 'manual');
  await assert.rejects(() => postEvent(mem.repo, books, ids, clock, who, 'ann-1', { type: 'created' }), Validation);
});

test('recordVerdict checks batch membership and prefers justification', async () => {
  const mem = memory([blank('ann-1')]);
  await assert.rejects(() => recordVerdict(mem.repo, books, ids, clock, principal('ai-judge'), {
    annotation_id: 'ann-1', batch_id: 'missing', verdict: 'accept', body: 'because',
  }), (err: unknown) => err instanceof Validation && err.code === 'not_in_batch');
  mem.batches.set('b1', ['other']);
  await assert.rejects(() => recordVerdict(mem.repo, books, ids, clock, principal('ai-judge'), {
    annotation_id: 'ann-1', batch_id: 'b1', verdict: 'accept', justification: 'why',
  }), (err: unknown) => err instanceof Validation && err.code === 'not_in_batch');
  mem.batches.set('b1', ['ann-1']);
  await recordVerdict(mem.repo, books, ids, clock, principal('ai-judge'), {
    annotation_id: 'ann-1', batch_id: 'b1', verdict: 'accept', justification: 'why',
  });
  assert.equal(mem.events[0].event.type, 'commented');
  assert.equal(mem.events[0].event.body, 'why');
  assert.equal(mem.events[0].event.verdict, 'accept');
});

test('startBatch accepts one open annotation and replays a request', async () => {
  const mem = memory([blank('ann-1')]);
  const started = await startBatch(mem.repo, books, { newId: () => 'batch-9' }, clock, principal('ai-writer'), ['ann-1'], 'req-1');
  assert.equal(started.batch_id, 'batch-9');
  assert.deepEqual(started.accepted, ['ann-1']);
  assert.equal(mem.events[0].event.to, 'in_progress');
  assert.equal(mem.events[0].dedupeKey, 'batch:batch-9:ann-1:start');
  assert.deepEqual(mem.retargets[0], ['batch-req:jrcligny:req-1', 'batch:batch-9:ann-1:start']);
  const failing = memory([blank('ann-1')]);
  failing.repo.retargetDedupe = async () => { throw new Error('dedupe'); };
  const kept = await startBatch(failing.repo, books, { newId: () => 'batch-8' }, clock, principal('reviewer'), ['ann-1'], 'req-2');
  assert.equal(kept.batch_id, 'batch-8');
  mem.replays.set('mcp:jrcligny:req-1|batch-req:jrcligny:req-1', { batchId: 'batch-9', annotationIds: ['ann-1'] });
  const again = await startBatch(mem.repo, books, ids, clock, principal('ai-writer'), ['ann-1'], 'req-1');
  assert.equal(again.batch_id, 'batch-9');
  assert.equal(mem.events.length, 1);
});

test('startBatch rejects a closed annotation, nits, and a touching neighbour', async () => {
  const closed = memory([blank('ann-1', { status: 'resolved' })]);
  const refused = await startBatch(closed.repo, books, ids, clock, principal('reviewer'), ['ann-1']);
  assert.equal(refused.batch_id, null);
  assert.equal(refused.rejected[0].reason, 'not_open');
  const nits = memory([blank('ann-1', { severity: 'nit' })]);
  const onlyNits = await startBatch(nits.repo, books, ids, clock, principal('reviewer'), ['ann-1']);
  assert.equal(onlyNits.rejected[0].reason, 'wrong_scope');
  const neighbour: OpenExactRow = { annotationId: 'ann-2', scope: 'chapter', target: null, severity: 'major', source: 'echantillon/02.md', baseSha: SHA };
  const overlap = memory([blank('ann-1')], [neighbour]);
  const touched = await startBatch(overlap.repo, books, ids, clock, principal('reviewer'), ['ann-1']);
  assert.equal(touched.batch_id, null);
  assert.equal(touched.rejected[0].reason, 'zone_overlap');
});

test('create covers book and section targets', async () => {
  const mem = memory();
  const who = principal('reviewer');
  await createAnnotation(mem.repo, books, ids, clock, who, { scope: 'book', book: 'echantillon', category: 'style', action: 'fix', severity: 'nit', body: 'x' });
  assert.equal((mem.events[0].event.target as { kind: string }).kind, 'book');
  await assert.rejects(() => createAnnotation(mem.repo, books, ids, clock, who, { scope: 'book', category: 'style' }), Validation);
  await assert.rejects(() => createAnnotation(mem.repo, books, ids, clock, who, { scope: 'cross_chapter' }), Validation);
  await createAnnotation(mem.repo, books, ids, clock, who, {
    scope: 'section', source: 'echantillon/02.md', heading_path: ['Title'], category: 'style', action: 'fix', severity: 'nit', body: 'x',
  });
  assert.equal((mem.events[1].event.target as { kind: string }).kind, 'section');
  await assert.rejects(() => createAnnotation(mem.repo, books, ids, clock, who, {
    scope: 'section', source: 'echantillon/02.md', heading_path: ['Missing'], category: 'style',
  }), Validation);
});

test('postEvent keeps a triage and recategorizes', async () => {
  const mem = memory([blank('ann-1', { target: null })]);
  const who = principal('reviewer');
  await assert.rejects(() => postEvent(mem.repo, books, ids, clock, who, 'ann-1', { type: 'triaged', decision: 'keep' }), Validation);
  await postEvent(mem.repo, books, ids, clock, who, 'ann-1', { type: 'triaged', decision: 'keep', target: { kind: 'chapter', source: 'echantillon/02.md' } });
  assert.equal(mem.events[0].event.decision, 'keep');
  await postEvent(mem.repo, books, ids, clock, who, 'ann-1', { type: 'reopened', reason: 'still open' });
  await postEvent(mem.repo, books, ids, clock, who, 'ann-1', { type: 'recategorized', to: 'style' });
  await postEvent(mem.repo, books, ids, clock, who, 'ann-1', { type: 'status_changed', to: 'in_progress' });
  assert.equal(mem.events.at(-1)?.event.to, 'in_progress');
  const split = memory([blank('ann-1'), blank('ann-2', { source: 'echantillon/03.md' })]);
  const overlap = await startBatch(split.repo, books, ids, clock, who, ['ann-1', 'ann-2']);
  assert.equal(overlap.rejected[0].reason, 'zone_overlap');
});

function chapterBody(over: Record<string, unknown> = {}) {
  return { scope: 'chapter', source: 'echantillon/02.md', category: 'style', action: 'fix', severity: 'major', body: 'note', ...over };
}
