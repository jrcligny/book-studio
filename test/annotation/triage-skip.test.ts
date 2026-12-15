import assert from 'node:assert/strict';
import test from 'node:test';
import type { GitMirror } from '#shared/git';
import type { Projection } from '../../src/modules/annotation/domain/projection.ts';
import { shouldSkipTriage } from '../../src/compose/reconcile.ts';

function git(files: Record<string, string>): GitMirror {
  return {
    show(rev: string, path: string) {
      return files[`${rev}:${path}`] ?? '';
    },
  } as GitMirror;
}

function annotation(status: Projection['status'] = 'in_progress'): Projection {
  return {
    annotationId: 'ann1',
    book: 'echantillon',
    scope: 'passage',
    source: 'echantillon/02-tirage.md',
    lang: 'fr',
    status,
    anchorState: 'exact',
    triage: 'none',
    anchorMethod: null,
    anchorScore: null,
    surrounding: null,
    target: null,
    targets: null,
    baseSha: null,
    category: 'clarify',
    action: 'rewrite',
    severity: 'major',
    body: 'note',
    acceptanceCriteria: null,
    suggestedText: null,
    styleRule: null,
    tags: null,
    resolution: null,
    supersedes: null,
    createdAt: '2026-01-01T00:00:00Z',
    createdBy: { kind: 'ai', id: 'writer' },
    lastSeq: 2,
  };
}

const source = 'echantillon/02-tirage.md';
const changed = git({ [`aaa~1:${source}`]: 'before', [`aaa:${source}`]: 'after' });
const batch = new Map([['batch1', { annotation_ids: ['ann1'], source }]]);
const message = 'fix\n\nAnnotation-Batch: batch1\nAnnotation-Ids: ann1\n';

test('an ai_batch commit skips triage only when every changed commit names this annotation', () => {
  assert.equal(shouldSkipTriage(changed, source, source, annotation('open'), batch, [{ sha: 'aaa', message }]), false);
  assert.equal(
    shouldSkipTriage(git({ [`aaa~1:${source}`]: 'same', [`aaa:${source}`]: 'same' }), source, source, annotation(), batch, [{ sha: 'aaa', message }]),
    false,
  );
  assert.equal(shouldSkipTriage(changed, source, source, annotation(), batch, [{ sha: 'aaa', message: 'no trailer' }]), false);
  assert.equal(shouldSkipTriage(changed, source, source, annotation(), new Map(), [{ sha: 'aaa', message }]), false);
  const other = new Map([['batch1', { annotation_ids: ['other'], source }]]);
  assert.equal(shouldSkipTriage(changed, source, source, annotation(), other, [{ sha: 'aaa', message }]), false);
  assert.equal(
    shouldSkipTriage(changed, source, source, annotation(), batch, [{ sha: 'aaa', message: 'Annotation-Batch: batch1\nAnnotation-Ids: other\n' }]),
    false,
  );
  assert.equal(shouldSkipTriage(changed, source, source, annotation(), batch, [{ sha: 'aaa', message }]), true);
  assert.equal(
    shouldSkipTriage(changed, source, source, annotation(), batch, [
      { sha: 'aaa', message },
      { sha: 'aaa', message: 'Annotation-Batch: missing\nAnnotation-Ids: ann1\n' },
    ]),
    false,
  );
});
