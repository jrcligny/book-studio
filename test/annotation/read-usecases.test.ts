import assert from 'node:assert/strict';
import { test } from 'node:test';
import { annotationThread } from '../../src/modules/annotation/application/annotation-thread.ts';
import { exportEvents } from '../../src/modules/annotation/application/export-events.ts';
import { getAnnotation } from '../../src/modules/annotation/application/get-annotation.ts';
import { listAnnotations } from '../../src/modules/annotation/application/list-annotations.ts';
import { listOpenTriage } from '../../src/modules/annotation/application/open-triage.ts';
import { pendingVerdicts } from '../../src/modules/annotation/application/pending-verdicts.ts';
import type { AnnotationRepository, BooksSource, ListQuery, StoredEvent } from '../../src/modules/annotation/application/ports.ts';
import { searchAnnotations } from '../../src/modules/annotation/application/search-annotations.ts';
import { shellCounts } from '../../src/modules/annotation/application/shell-counts.ts';
import { triageQueue } from '../../src/modules/annotation/application/triage-queue.ts';
import type { Projection } from '../../src/modules/annotation/domain/projection.ts';

const books: BooksSource = {
  tip: () => 'a'.repeat(40),
  isAncestor: () => true,
  tree: () => '/tree',
  annotatable: () => ({ book: 'echantillon' }),
  read(_sha, source) { if (source.endsWith('gone.md')) throw new Error('missing'); return 'the exact quote lives here'; },
  categories: () => [],
  passage: () => ({ quote: { exact: '', prefix: '', suffix: '' }, headingPath: [], position: { start: 0, end: 0 } }),
};

function blank(id: string, over: Partial<Projection> = {}): Projection {
  return {
    annotationId: id, book: 'echantillon', scope: 'passage', source: 'echantillon/02.md', lang: 'fr',
    status: 'open', anchorState: 'exact', triage: 'none', anchorMethod: null, anchorScore: null,
    surrounding: null, target: { selector: { quote: { exact: 'the exact quote', prefix: '', suffix: '' } } },
    targets: null, baseSha: 'a'.repeat(40), category: 'style', action: 'fix', severity: 'major', body: 'note',
    acceptanceCriteria: null, suggestedText: null, styleRule: null, tags: null, resolution: null,
    supersedes: null, createdAt: '2020-01-01T00:00:00Z', createdBy: { kind: 'human', id: 'jrcligny' }, lastSeq: 1,
    ...over,
  };
}

function memory(seed: Projection[] = []) {
  const annotations = new Map(seed.map((ann) => [ann.annotationId, ann]));
  const events = new Map<string, StoredEvent[]>();
  let listed: ListQuery | null = null;
  let exported: ListQuery | null = null;
  const repo = {
    async ensureRepo() { return { id: 4 }; },
    async get(id: string) { return annotations.get(id) ?? null; },
    async list(filter: ListQuery) { listed = filter; return { items: [...annotations.values()], nextCursor: null }; },
    async events(id: string) { return events.get(id) ?? []; },
    async exportEvents(filter: ListQuery) { exported = filter; return { jsonl: '', lineCount: 0, maxSeq: 0, nextCursor: '9' }; },
    async counts() { return { triage: 2, verdicts: 1 }; },
    async openTriage(repoId: number) { return [...annotations.values()].filter((ann) => ann.repoId === repoId || repoId === 4); },
    async openTriageIds() { return [...annotations.keys()]; },
    async pendingVerdictIds() { return [...annotations.keys()]; },
    async searchIds(query: string) { return query ? ['ann-1', 'missing'] : []; },
  } as AnnotationRepository;
  return { repo, events, seen: () => ({ listed, exported }) };
}

test('list and export bind the repository id', async () => {
  const mem = memory([blank('ann-1')]);
  const filter = { repoId: 0, limit: 50 };
  const page = await listAnnotations(mem.repo, filter);
  assert.equal(page.items[0].annotationId, 'ann-1');
  assert.equal(mem.seen().listed?.repoId, 4);
  const exported = await exportEvents(mem.repo, filter);
  assert.equal(exported.nextCursor, '9');
  assert.equal(mem.seen().exported?.repoId, 4);
});

test('a thread includes events and a missing id is empty', async () => {
  const mem = memory([blank('ann-1')]);
  mem.events.set('ann-1', [{ seq: 1, recordedAt: 't', payload: { type: 'created' } }]);
  const thread = await annotationThread(mem.repo, 'ann-1');
  assert.equal(thread?.events[0].seq, 1);
  assert.equal(await annotationThread(mem.repo, 'nope'), null);
  assert.equal(await getAnnotation(mem.repo, 'nope'), null);
});

test('triage queue compares the created quote with the current file', async () => {
  const orphan = blank('ann-1', { anchorState: 'orphaned', source: 'echantillon/gone.md' });
  const mem = memory([orphan]);
  mem.events.set('ann-1', [{ seq: 1, recordedAt: 't', payload: { type: 'created', target: { selector: { quote: { exact: 'old words' } } } } }]);
  const items = await triageQueue(mem.repo, books, 'a'.repeat(40));
  assert.equal(items[0].original, 'old words');
  assert.equal(items[0].proposed, 'the exact quote');
  assert.equal(items[0].missing, true);
});

test('pending verdicts keep the latest verdict and search skips holes', async () => {
  const mem = memory([blank('ann-1')]);
  mem.events.set('ann-1', [
    { seq: 2, recordedAt: 't', payload: { type: 'commented', verdict: 'accept' } },
    { seq: 3, recordedAt: 't', payload: { type: 'commented', verdict: 'revise' } },
  ]);
  const queue = await pendingVerdicts(mem.repo);
  assert.equal(queue[0].verdict?.verdict, 'revise');
  assert.equal(queue[0].seq, 3);
  const found = await searchAnnotations(mem.repo, 'style');
  assert.deepEqual(found.map((ann) => ann.annotationId), ['ann-1']);
  assert.deepEqual(await searchAnnotations(mem.repo, ''), []);
});

test('open triage and shell counts use the repository', async () => {
  const mem = memory([blank('ann-1')]);
  const rows = await listOpenTriage(mem.repo);
  assert.equal(rows.length, 1);
  assert.deepEqual(await shellCounts(mem.repo), { triage: 2, verdicts: 1 });
});
