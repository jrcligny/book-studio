import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_THRESHOLDS } from '#shared/anchoring';
import { reconcile } from '../../src/modules/annotation/application/reconcile.ts';
import { repoStatus } from '../../src/modules/annotation/application/repo-status.ts';
import type { AnnotationRepository, AppendInput, HistorySource } from '../../src/modules/annotation/application/ports.ts';
import { Conflict, Forbidden } from '../../src/modules/annotation/domain/errors.ts';
import type { Principal } from '../../src/modules/annotation/domain/principal.ts';
import type { Projection } from '../../src/modules/annotation/domain/projection.ts';

const TIP = 'b'.repeat(40);
const OLD = 'a'.repeat(40);
const clock = { now: () => '2020-01-01T00:00:00Z' };
const ids = { newId: () => 'evt-1' };

const notifier: Principal = {
  kind: 'service', role: 'notifier', channel: 'ci', actor: { kind: 'service', id: 'ci' }, principal: 'service:ci',
};

function history(over: Partial<HistorySource> = {}): HistorySource {
  return {
    moveToTip: () => TIP,
    tip: () => TIP,
    isAncestor: (sha) => sha === OLD || sha === TIP,
    log: () => [],
    show: (sha) => (sha === TIP ? null : 'the previous paragraph\n'),
    exists: () => false,
    renames: () => [],
    tree: () => '/tree',
    title: () => 'Book',
    categories: () => [{ id: 'style' }],
    ...over,
  };
}

function blank(): Projection {
  return {
    annotationId: 'ann-1', book: 'echantillon', scope: 'passage', source: 'echantillon/02.md', lang: 'fr',
    status: 'open', anchorState: 'exact', triage: 'none', anchorMethod: null, anchorScore: null,
    surrounding: null, target: { selector: { quote: { exact: 'the previous paragraph', prefix: '', suffix: '' } } },
    targets: null, baseSha: OLD, category: 'style', action: 'fix', severity: 'major', body: 'note',
    acceptanceCriteria: null, suggestedText: null, styleRule: null, tags: null, resolution: null,
    supersedes: null, createdAt: clock.now(), createdBy: { kind: 'human', id: 'jrcligny' }, lastSeq: 1,
  };
}

function memory(processed: string | null, annotations: Projection[] = []) {
  const events: AppendInput[] = [];
  const marks: string[] = [];
  let saved = 0;
  const repo = {
    async ensureRepo() { return { id: 3 }; },
    async tryLock() { return true; },
    async state() { return { processedSha: processed, categoryAlert: null }; },
    async stateForUpdate() { return { processedSha: processed, categoryAlert: { book: 'echantillon' } }; },
    async markProcessed(_id: number, sha: string) { marks.push(sha); },
    async finish(_id: number, sha: string) { marks.push(sha); },
    async openBatches() { return []; },
    async openAnnotations() { return annotations; },
    async append(input: AppendInput) {
      events.push(input);
      return { eventId: 'evt-1', seq: 2, annotation: annotations[0] ?? blank() };
    },
    async savePullRequest() { saved += 1; },
    async booksInUse() { return ['echantillon']; },
    async categoryCounts() { return new Map([['retired', 2]]); },
  } as unknown as AnnotationRepository;
  return { repo, events, marks, saved: () => saved };
}

test('the first reconcile records the tip and does not reanchor', async () => {
  const mem = memory(null);
  const result = await reconcile(mem.repo, history(), ids, clock, notifier, {}, DEFAULT_THRESHOLDS);
  assert.equal(result.first, true);
  assert.equal(result.processed_sha, TIP);
  assert.deepEqual(mem.marks, [TIP]);
  assert.equal(mem.events.length, 0);
});

test('an unchanged tip keeps the stored alert and a foreign sha conflicts', async () => {
  const mem = memory(TIP);
  const same = await reconcile(mem.repo, history(), ids, clock, notifier, {}, DEFAULT_THRESHOLDS);
  assert.equal(same.first, false);
  assert.equal(same.reanchored, 0);
  assert.deepEqual(same.category_alert, { book: 'echantillon' });
  const moved = memory(OLD);
  await assert.rejects(
    () => reconcile(moved.repo, history({ isAncestor: () => false }), ids, clock, notifier, {}, DEFAULT_THRESHOLDS),
    Conflict,
  );
});

test('a deleted passage is reanchored and a viewer cannot reconcile', async () => {
  const mem = memory(OLD, [blank()]);
  const result = await reconcile(mem.repo, history(), ids, clock, notifier, { pr: 7, merge_sha: TIP }, DEFAULT_THRESHOLDS);
  assert.equal(result.reanchored, 1);
  assert.equal(result.merged_pull_requests, 1);
  assert.equal(mem.events[0].event.type, 'reanchored');
  assert.equal(mem.events[0].principal, 'service:reanchor');
  assert.equal(mem.saved(), 1);
  const viewer: Principal = { ...notifier, role: 'viewer', kind: 'human' };
  await assert.rejects(() => reconcile(mem.repo, history(), ids, clock, viewer, {}, DEFAULT_THRESHOLDS), Forbidden);
});

test('repo status reports the tip and a checkout error', async () => {
  const mem = memory(OLD);
  const status = await repoStatus(mem.repo, history(), { owner: 'jrcligny', name: 'books', branch: 'main' });
  assert.equal(status.repo, 'jrcligny/books');
  assert.equal(status.behind, true);
  assert.equal(status.tip, TIP);
  const down = await repoStatus(mem.repo, history({ tip: () => { throw new Error('no checkout'); } }), { owner: 'jrcligny', name: 'books', branch: 'main' });
  assert.equal(down.error, 'no checkout');
  assert.equal(down.tip, null);
});
