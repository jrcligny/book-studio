import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../src/render.ts';
import { pluralCandidates } from '../src/text.ts';
import { parseGlossaryMarkdown, generateGlossaryMarkdown, loadGlossary } from '../src/glossary.ts';
import type { GlossaryEntry } from '../src/types.ts';
import { existsSync } from 'node:fs';
import { ROOT, read } from './helpers.ts';
import { join } from 'node:path';

const E = (id: string, term: string, extra: Partial<GlossaryEntry> = {}): GlossaryEntry => ({ id, term, en: '', definition: '', introduced: '', ...extra });
const links = (html: string) => [...html.matchAll(/<a href="[^"]*" class="gloss" data-gloss="([^"]+)">([^<]*)<\/a>/g)].map((m) => [m[1], m[2]]);

test('first occurrence per chapter only (density chapter)', () => {
  const r = render('Le modèle de langage parle.\n\nUn autre modèle de langage.', { glossary: [E('mdl', 'modèle de langage')] });
  assert.deepEqual(links(r.html), [['mdl', 'modèle de langage']]);
});

test('density section: once per H2 section', () => {
  const md = '## A\n\nun lot\n\nun lot\n\n## B\n\nun lot';
  const r = render(md, { glossary: [E('lot', 'lot')], density: 'section' });
  assert.equal(links(r.html).length, 2);
});

test('the longest term wins, no nested link', () => {
  const r = render('Un grand modèle de langage, puis un modèle.', { glossary: [E('m', 'modèle'), E('gml', 'grand modèle de langage')] });
  assert.deepEqual(links(r.html), [['gml', 'grand modèle de langage'], ['m', 'modèle']]);
});

test('no link in headings, code, existing links or captions', () => {
  const md = '# Le harness\n\n`harness`\n\n[le harness](x.md)\n\n*Figure 1-1. Le harness*\n\n```\nharness\n```\n\nLe harness enfin.';
  const r = render(md, { glossary: [E('h', 'harness')] });
  assert.deepEqual(links(r.html), [['h', 'harness']]);
  assert.match(r.html, /<p data-sid="[^"]+" data-src="[^"]+">Le <a [^>]+>harness<\/a> enfin\.<\/p>/);
});

test('plural forms, curly apostrophes, no-break spaces, case', () => {
  const g = [E('def', "définition d'outil", { forms: ["définitions d'outils"] }), E('bac', 'bac à sable')];
  const r = render('Des Définitions d’outils et un bac\u00a0à sable.', { glossary: g });
  assert.deepEqual(links(r.html).map((l) => l[0]), ['def', 'bac']);
});

test('case-sensitive acronyms and see redirects', () => {
  const g = [E('gml', 'grand modèle de langage'), E('llm', 'LLM', { case_sensitive: true, see: 'gml' })];
  const r = render('Un llm, puis un LLM.', { glossary: g });
  assert.deepEqual(links(r.html), [['gml', 'LLM']]);
});

test('word boundaries: no "harness" inside "Meta-Harness"', () => {
  const r = render('Meta-Harness cherche un harness.', { glossary: [E('h', 'harness')] });
  assert.deepEqual(links(r.html), [['h', 'harness']]);
  assert.match(r.html, /Meta-Harness cherche/);
});

test('link policies never / first', () => {
  const state = { linkedInBook: new Set<string>() };
  const g = [E('a', 'agent', { link: 'first' }), E('b', 'boucle', { link: 'never' })];
  const r1 = render('Un agent dans une boucle.', { glossary: g, glossaryState: state });
  const r2 = render('Un agent dans une boucle.', { glossary: g, glossaryState: state });
  assert.deepEqual(links(r1.html), [['a', 'agent']]);
  assert.deepEqual(links(r2.html), []);
});

test('a bold or italic definition followed by the English term gets an anchor', () => {
  const r = render('Une **fenêtre de contexte** (*context window*) borne.', { glossary: [E('fc', 'fenêtre de contexte')] });
  assert.match(r.html, /<strong id="def-fc" class="gloss-def" data-gloss="fc">fenêtre de contexte<\/strong>/);
  assert.deepEqual(r.definitions, { fc: 'def-fc' });
});

test('plural candidates', () => {
  assert.ok(pluralCandidates("définition d'outil").includes("définitions d'outils"));
  assert.ok(pluralCandidates('garde-fou').includes('garde-fous'));
  assert.deepEqual(pluralCandidates('API'), []);
});

for (const book of ['construire-agent-conversationnel', 'construire-coding-agent', 'fondamentaux-machine-learning']) {
  test(`glossary.yml régénère le glossaire Markdown à l'identique : ${book}`, { skip: !existsSync(join(ROOT, book)) }, () => {
    const g = loadGlossary(join(ROOT, book))!;
    assert.ok(g.entries.length > 10);
    const md = read(`${book}/${g.file}`);
    assert.equal(generateGlossaryMarkdown(g), md);
    assert.deepEqual(parseGlossaryMarkdown(md, g.file).entries.map((e) => e.id), g.entries.map((e) => e.id));
  });
}
