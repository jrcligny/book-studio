import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { canonicalJson } from '../../src/modules/annotation/infrastructure/canonical-jsonl.ts';
import { createEventValidator } from '../../src/modules/annotation/infrastructure/event-schema.ts';

const root = resolve(import.meta.dirname, '../..');
const schema = JSON.parse(readFileSync(resolve(root, 'docs/annotations/annotation-event.schema.json'), 'utf8'));
const lines = readFileSync(resolve(root, 'docs/annotations/example.jsonl'), 'utf8').trim().split('\n');

test('every example.jsonl line validates against the event schema', () => {
  const validator = createEventValidator(schema);
  lines.forEach((line, i) => {
    const event = JSON.parse(line);
    const result = validator.validate(event);
    assert.equal(result.ok, true, `line ${i + 1}: ${result.ok ? '' : JSON.stringify(result.errors)}`);
  });
  assert.equal(lines.length, 19);
});

test('canonical JSON sorts keys and keeps French characters', () => {
  const text = canonicalJson({ b: 1, a: 'été' });
  assert.equal(text, '{"a":"été","b":1}');
});

test('an AI event without on_behalf_of is rejected', () => {
  const validator = createEventValidator(schema);
  const event = JSON.parse(lines[4]);
  delete event.on_behalf_of;
  const result = validator.validate(event);
  assert.equal(result.ok, false);
});

test('a resolved event from an AI actor is rejected', () => {
  const validator = createEventValidator(schema);
  const event = JSON.parse(lines[16]);
  event.actor = { kind: 'ai', id: 'annot-rewrite', model: 'x' };
  event.on_behalf_of = { kind: 'human', id: 'jrcligny' };
  const result = validator.validate(event);
  assert.equal(result.ok, false);
});
