import assert from 'node:assert/strict';
import test from 'node:test';
import { InvalidState } from '../../src/modules/annotation/interface/errors.ts';
import { assertTransition, type AnnotationEvent, type Projection } from '../../src/modules/annotation/domain/projection.ts';

const human = { kind: 'human', id: 'jrcligny' };

function state(over: Partial<Projection> = {}): Projection {
  return {
    annotationId: 'ann',
    book: 'echantillon',
    scope: 'passage',
    source: 'echantillon/02-tirage.md',
    lang: 'fr',
    status: 'open',
    anchorState: 'exact',
    triage: 'none',
    anchorMethod: null,
    anchorScore: null,
    surrounding: null,
    target: null,
    targets: null,
    baseSha: 'a'.repeat(40),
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
    createdBy: human,
    lastSeq: 1,
    ...over,
  };
}

function event(type: string, extra: Partial<AnnotationEvent> = {}): AnnotationEvent {
  return { type, annotation_id: 'ann', actor: human, ...extra };
}

function refused(run: () => void, message: RegExp): void {
  assert.throws(run, (err: unknown) => err instanceof InvalidState && message.test(err.message));
}

test('status_changed follows the current status and waits for triage', () => {
  refused(() => assertTransition(state({ triage: 'needed' }), event('status_changed', { from: 'open', to: 'in_progress' })), /triage is required/);
  refused(() => assertTransition(state(), event('status_changed', { from: 'in_progress', to: 'open' })), /from is in_progress/);
  refused(() => assertTransition(state({ status: 'resolved' }), event('status_changed', { from: 'resolved', to: 'open' })), /cannot change status/);
  assert.doesNotThrow(() => assertTransition(state(), event('status_changed', { from: 'open', to: 'in_progress' })));
});

test('resolve and reopen follow the status', () => {
  refused(() => assertTransition(state({ status: 'resolved' }), event('resolved')), /already resolved/);
  refused(() => assertTransition(state({ status: 'resolved', triage: 'needed' }), event('triaged', { decision: 'resolve' })), /already resolved/);
  refused(() => assertTransition(state(), event('reopened')), /only a resolved/);
  assert.doesNotThrow(() => assertTransition(state(), event('resolved')));
  assert.doesNotThrow(() => assertTransition(state({ status: 'resolved' }), event('reopened')));
});

test('triage is accepted only when it was requested', () => {
  refused(() => assertTransition(state(), event('triaged', { decision: 'keep' })), /triage is not needed/);
  assert.doesNotThrow(() => assertTransition(state({ triage: 'needed' }), event('triaged', { decision: 'keep' })));
});

test('recategorize stays off resolved annotations and off an open triage', () => {
  refused(() => assertTransition(state({ status: 'resolved' }), event('recategorized', { from: 'clarify', to: 'style' })), /resolved annotation/);
  refused(() => assertTransition(state({ triage: 'needed' }), event('recategorized', { from: 'clarify', to: 'style' })), /modify triage/);
  refused(() => assertTransition(state(), event('recategorized', { from: 'style', to: 'example' })), /does not match/);
  refused(() => assertTransition(state(), event('recategorized', { from: 'clarify', to: 'clarify' })), /unchanged/);
  assert.doesNotThrow(() => assertTransition(state(), event('recategorized', { from: 'clarify', to: 'style' })));
});

test('a human re-anchor uses method manual', () => {
  refused(() => assertTransition(state(), event('reanchored', { method: 'fuzzy' })), /method manual/);
  assert.doesNotThrow(() => assertTransition(state(), event('reanchored', { method: 'manual' })));
  assert.doesNotThrow(() => assertTransition(state(), event('reanchored', { method: 'fuzzy', actor: { kind: 'service', id: 'reconcile' } })));
});
