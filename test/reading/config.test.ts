import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { classify, bookFromReadme, compareBookWithReadme, loadBook, listBooks } from '../../src/modules/reading/books.ts';
import { resolveCategories, getCategories, PROTECTED_CATEGORIES } from '../../src/modules/reading/categories.ts';
import { CORPUS, ROOT } from './helpers.ts';

test('classify: English role-based slugs', () => {
  assert.deepEqual(classify('Ouverture de la partie III'), { id: 'part-3', kind: 'part', number: 3 });
  assert.equal(classify('Chapitre 12 — Savoir').id, 'chapter-12');
  assert.equal(classify('Annexe A. Solutions des exercices').id, 'appendix-a');
  assert.equal(classify('Glossaire français-anglais').id, 'glossary');
  assert.equal(classify('Préface').id, 'preface');
});

test('README: planned chapters come from the « À venir » table, before the back matter', { skip: !CORPUS }, () => {
  const b = bookFromReadme(ROOT, 'fondamentaux-machine-learning');
  const ids = b.parts.map((p) => p.id);
  assert.ok(ids.indexOf('part-7') < ids.indexOf('back-matter'));
  const planned = b.parts.flatMap((p) => p.chapters).filter((c) => c.status === 'planned');
  assert.equal(planned.length, 24);
  assert.equal(b.caption_style, 'dot');
  assert.equal(bookFromReadme(ROOT, 'construire-agent-conversationnel').caption_style, 'dash');
});

test('every book.yml agrees with its README and every category file resolves', () => {
  for (const b of listBooks(ROOT)) {
    assert.deepEqual(compareBookWithReadme(ROOT, b.dir), [], b.dir);
    if (existsSync(join(ROOT, 'annotations', 'categories.base.yml'))) assert.ok(getCategories(b.id, ROOT).length >= 3, b.id);
  }
});

test('books.yml and book.yml are read when present', () => {
  const books = listBooks(ROOT);
  assert.ok(books.length >= 1);
  const b = loadBook(ROOT, books[0]);
  assert.ok(b.parts.length >= 1);
  if (!CORPUS) return;
  assert.equal(books.length, 3);
  assert.ok(b.parts.length > 3);
  assert.equal(b.parts[0].id, 'front-matter');
});

test('README ↔ book.yml consistency: a mismatch is reported', { skip: !CORPUS }, () => {
  const tmp = mkdtempSync(join(tmpdir(), 'reader-'));
  cpSync(join(ROOT, 'construire-coding-agent'), join(tmp, 'b'), { recursive: true });
  writeFileSync(join(tmp, 'b', 'README.md'), '# B\n\n- [Préface](00-preface.md)\n- [Chapitre 1. Autre titre](02-ch01.md)\n');
  const errs = compareBookWithReadme(tmp, 'b');
  assert.ok(errs.length > 0);
  assert.match(errs[0], /position 2/);
});

const cat = (id: string, extra = {}) => ({ id, label: id, color: '#000', default_action: 'rewrite', ...extra });
const BASE = [cat('structure'), cat('fact_check'), cat('example'), cat('style'), cat('cut', { default_action: 'remove' })];

test('categories: extends / add / remove / override', () => {
  const r = resolveCategories(BASE, {
    extends: 'base', remove: ['cut'], override: { style: { label: 'House style', label_fr: 'Style maison' } },
    add: [{ id: 'math', label: 'Formula', color: '#222', default_action: 'verify' }], // description is optional
  });
  assert.deepEqual(r.map((c) => `${c.id}:${c.label}`), ['structure:structure', 'fact_check:fact_check', 'example:example', 'style:House style', 'math:Formula']);
  assert.equal(r.find((c) => c.id === 'style')!.label_fr, 'Style maison');
  assert.throws(() => resolveCategories(BASE, { remove: ['nope'] }), /unknown category/);
  assert.throws(() => resolveCategories(BASE, { add: [BASE[3]] }), /already exists/);
  assert.throws(() => resolveCategories(BASE, { add: [cat('Bad-Id')] }), /invalid id/);
  assert.throws(() => resolveCategories(BASE, { add: [{ id: 'x', label: 'X', color: '#000' } as never] }), /no default_action/);
  assert.throws(() => resolveCategories(BASE, { override: { style: { id: 'other' } as never } }), /cannot change its id/);
  assert.throws(() => resolveCategories(BASE, { extends: 'other' as never }), /extends/);
});

test('categories: structure, fact_check and example cannot be removed (SPEC §6.1)', () => {
  assert.deepEqual([...PROTECTED_CATEGORIES], ['structure', 'fact_check', 'example']);
  for (const id of PROTECTED_CATEGORIES) assert.throws(() => resolveCategories(BASE, { remove: [id] }), /protected/);
  assert.throws(() => resolveCategories(BASE, { extends: 'none', add: [cat('math')] }), /protected categories missing: structure, fact_check, example/);
  const ok = resolveCategories(BASE, { extends: 'none', add: [cat('structure'), cat('fact_check'), cat('example')] });
  assert.equal(ok.length, 3);
});

test('categories resolved per book in the repository', { skip: !CORPUS }, () => {
  for (const b of listBooks(ROOT)) {
    const list = getCategories(b.id, ROOT);
    for (const id of PROTECTED_CATEGORIES) assert.ok(list.some((c) => c.id === id), `${b.id}: ${id}`);
    for (const c of list) assert.ok(/^[A-Z]/.test(c.label) && c.label_fr, `${c.id}: English label + label_fr`);
    for (const rejected of ['workshop', 'listing', 'math']) assert.ok(!list.some((c) => c.id === rejected), `${b.id}: ${rejected}`);
  }
});
