import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { devPrincipal, type Role } from '../../src/modules/annotation/interface/auth.ts';
import { config } from '../../src/config/config.ts';
import { errorBody, InvalidState, mapError, NotFound, requestIdOf } from '../../src/modules/annotation/interface/errors.ts';
import { applyEvent, assertTransition } from '../../src/modules/annotation/domain/projection.ts';

const lines = readFileSync(resolve(import.meta.dirname, '../../docs/annotations/example.jsonl'), 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line));

const roles: Role[] = ['ai-reader', 'ai-judge', 'ai-writer'];
const humanOnly = ['resolved', 'reopened', 'triaged', 'recategorized'] as const;

test('each AI role is invalid_state on resolve, reopen, triage, and recategorize', () => {
  const created = applyEvent(null, lines[0], 1, 'fondamentaux-machine-learning');
  const cfg = config();
  for (const role of roles) {
    const actor = devPrincipal(cfg, role, 'mcp').actor;
    assert.equal(actor.kind, 'ai');
    for (const type of humanOnly) {
      assert.throws(
        () => assertTransition(created, { type, annotation_id: created.annotationId, actor }),
        (err: unknown) => err instanceof InvalidState && err.code === 'invalid_state' && err.status === 409,
      );
    }
  }
});

test('an unknown error is a generic 500 and the raw message is only logged', () => {
  const logged: string[] = [];
  const original = console.error;
  console.error = (line?: unknown) => {
    logged.push(String(line));
  };
  try {
    const mapped = mapError(new Error('secret-connection-string'), 'req_1');
    assert.deepEqual(errorBody(mapped), {
      error: { code: 'internal', message: 'internal error', request_id: 'req_1' },
    });
    assert.equal(mapped.status, 500);
    assert.equal(JSON.stringify(errorBody(mapped)).includes('secret-connection-string'), false);
    assert.match(logged.join('\n'), /secret-connection-string/);
    assert.match(logged.join('\n'), /req_1/);
    const known = mapError(new NotFound('annotation not found'), 'req_1');
    assert.equal(known.requestId, undefined);
    assert.equal(errorBody(known).error.message, 'annotation not found');
  } finally {
    console.error = original;
  }
});

test('request id keeps a short token and replaces anything else', () => {
  assert.equal(requestIdOf('abc-123.DEF'), 'abc-123.DEF');
  const generated = requestIdOf('has space');
  assert.notEqual(generated, 'has space');
  assert.match(generated, /^[0-9a-f-]{36}$/);
  assert.notEqual(requestIdOf('x'.repeat(81)), 'x'.repeat(81));
});
