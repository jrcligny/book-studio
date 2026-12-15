import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { applyEvent, assertTransition, foldEvents } from '../../src/modules/annotation/domain/projection.ts';

const lines = readFileSync(resolve(import.meta.dirname, '../../docs/annotations/example.jsonl'), 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line));

test('example.jsonl folds to the four appendix states', () => {
  const folded = foldEvents(lines.map((payload) => ({
    seq: payload.seq,
    book: payload.target?.source?.split('/')[0] ?? 'fondamentaux-machine-learning',
    payload,
  })));
  const A = folded.get('01M8NQFJ001R1YRX2TGHGGZ45J')!;
  const B = folded.get('01M8NQPWC00NVWA5KBQEBR3J98')!;
  const C = folded.get('01M8NR1VY01FSPMVF9E0YATGDA')!;
  const D = folded.get('01M8NR5H40BRGVB1CTX3JN5W4F')!;
  assert.equal(A.status, 'resolved');
  assert.equal(A.resolution?.resolution_type, 'fixed');
  assert.equal(A.triage, 'none');
  assert.equal(B.status, 'open');
  assert.equal(B.anchorState, 'exact');
  assert.equal(B.anchorMethod, 'manual');
  assert.equal(B.triage, 'none');
  assert.equal(B.category, 'clarify');
  assert.equal(C.scope, 'section');
  assert.equal(C.anchorState, 'exact');
  assert.equal(C.triage, 'none');
  assert.equal(C.surrounding, 'changed');
  assert.equal(C.category, 'example');
  assert.equal(D.status, 'open');
  assert.equal(D.category, 'consistency');
  assert.equal(D.triage, 'none');
  assert.equal(D.anchorState, 'exact');
});

test('a drifted passage requests triage and a keep clears it', () => {
  const created = lines[3];
  let state = applyEvent(null, created, 1, 'fondamentaux-machine-learning');
  state = applyEvent(state, lines[13], 14);
  assert.equal(state.triage, 'needed');
  assert.equal(state.surrounding, 'changed');
  state = applyEvent(state, lines[14], 15);
  assert.equal(state.triage, 'none');
  assert.equal(state.anchorState, 'exact');
  assert.equal(state.status, 'open');
});

test('resolution and triage are human-only', () => {
  const created = applyEvent(null, lines[0], 1, 'fondamentaux-machine-learning');
  assert.throws(
    () => assertTransition(created, { annotation_id: created.annotationId, type: 'resolved', actor: { kind: 'ai', id: 'writer', model: 'm' }, resolution_type: 'fixed', resolved_in_sha: 'a'.repeat(40) }),
    /only a human/,
  );
  assert.throws(() => assertTransition(created, { annotation_id: created.annotationId, type: 'triaged', decision: 'keep', actor: { kind: 'human', id: 'jrcligny' } }), /triage is not needed/);
});
