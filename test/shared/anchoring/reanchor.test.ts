import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captureQuote, cpLen, reanchor, takeContext } from '../../../src/shared/anchoring/index.ts';

const chapter = `# Chapitre

Introduite ici.

AAA
BBB
CCC
La phrase exacte reste ici.
DDD
EEE

## Suite

Autre paragraphe, loin du premier.
`;

function rangeOf(source: string, exact: string) {
  const start = source.indexOf(exact);
  assert.ok(start >= 0, exact);
  return { start, end: start + cpLen(exact) };
}

test('context is whole lines, capped, and shorter at the edge', () => {
  const exact = 'La phrase exacte reste ici.';
  const { start, end } = rangeOf(chapter, exact);
  const prefix = takeContext(chapter, start, end, 'prefix', { contextLines: 3, contextMin: 32, contextMax: 200 });
  const suffix = takeContext(chapter, start, end, 'suffix', { contextLines: 3, contextMin: 32, contextMax: 200 });
  assert.match(prefix, /CCC\n$/);
  assert.match(suffix, /DDD/);
  assert.ok(cpLen(prefix) <= 200);
  assert.ok(cpLen(suffix) <= 200);
  const edge = takeContext('Hi', 0, 2, 'prefix', { contextLines: 3, contextMin: 32, contextMax: 200 });
  assert.equal(edge, '');
});

test('an insertion above the quote stays an exact anchor and does not ask for triage', () => {
  const exact = 'La phrase exacte reste ici.';
  const { start, end } = rangeOf(chapter, exact);
  const quote = captureQuote(chapter, start, end);
  assert.equal(quote.ambiguous, false);
  const next = `Note ajoutée au début.\n\n${chapter}`;
  const result = reanchor({ kind: 'passage', quote, position: { start, end }, headingPath: quote.headingPath, oldText: chapter, newText: next });
  assert.equal(result.anchorState, 'exact');
  assert.equal(result.method, 'exact');
  assert.equal(result.needsTriage, false);
  assert.equal(result.quote?.exact, exact);
  assert.ok((result.position?.start ?? 0) > start);
});

test('dropping an outer context line still finds the quote', () => {
  const source = 'AAA\n\nBBB\nCCC\nLa phrase exacte reste ici.\nDDD\nEEE\nFFF\n';
  const exact = 'La phrase exacte reste ici.';
  const { start, end } = rangeOf(source, exact);
  const quote = captureQuote(source, start, end);
  const next = source.replace('AAA\n', 'ZZZ\n');
  const result = reanchor({ kind: 'passage', quote, position: { start, end }, headingPath: quote.headingPath, oldText: source, newText: next });
  assert.equal(result.anchorState, 'exact');
  assert.equal(result.quote?.exact, exact);
  assert.equal(result.method, 'exact');
  assert.equal(result.needsTriage, false);
});

test('rewrapping whitespace is an exact whitespace match and does not ask for triage', () => {
  const exact = 'La phrase exacte reste ici.';
  const { start, end } = rangeOf(chapter, exact);
  const quote = captureQuote(chapter, start, end);
  const next = chapter.replace(exact, 'La phrase exacte\nreste ici.');
  const result = reanchor({ kind: 'passage', quote, position: { start, end }, headingPath: quote.headingPath, oldText: chapter, newText: next });
  assert.equal(result.anchorState, 'exact');
  assert.equal(result.method, 'whitespace');
  assert.equal(result.needsTriage, false);
  assert.match(result.quote?.exact ?? '', /La phrase exacte\nreste ici\./);
});

test('a small edit of the quote drifts and asks for triage', () => {
  const exact = 'La phrase exacte reste ici.';
  const { start, end } = rangeOf(chapter, exact);
  const quote = captureQuote(chapter, start, end);
  const next = chapter.replace(exact, 'La phrase exacte demeure ici.');
  const result = reanchor({ kind: 'passage', quote, position: { start, end }, headingPath: quote.headingPath, oldText: chapter, newText: next });
  assert.equal(result.anchorState, 'drifted');
  assert.equal(result.method, 'fuzzy');
  assert.equal(result.needsTriage, true);
  assert.ok((result.score ?? 0) >= 0.75);
  assert.match(result.quote?.exact ?? '', /demeure/);
});

test('a deleted passage is orphaned', () => {
  const exact = 'La phrase exacte reste ici.';
  const { start, end } = rangeOf(chapter, exact);
  const quote = captureQuote(chapter, start, end);
  const next = chapter.replace(`${exact}\n`, 'Un tout autre propos sur les marées.\n');
  const result = reanchor({ kind: 'passage', quote, position: { start, end }, headingPath: quote.headingPath, oldText: chapter, newText: next });
  assert.equal(result.anchorState, 'orphaned');
  assert.equal(result.needsTriage, true);
  assert.equal(result.quote, undefined);
});

test('two identical hunks are ambiguous', () => {
  const block = 'Intro\nLa citation se répète mot pour mot.\nOutro\n';
  const source = `${block}\n${block}`;
  const exact = 'La citation se répète mot pour mot.';
  // Lengthening context tells the two copies apart, so capture of one side is allowed.
  const first = rangeOf(source, exact);
  assert.equal(captureQuote(source, first.start, first.end).ambiguous, false);
  const quote = { exact, prefix: 'Intro\n', suffix: '\nOutro\n' };
  const result = reanchor({ kind: 'passage', quote, oldText: source, newText: `Préface\n\n${source}`, headingPath: [] });
  assert.equal(result.method, 'ambiguous');
  assert.equal(result.anchorState, 'drifted');
  assert.equal(result.needsTriage, true);
  assert.ok((result.candidates?.length ?? 0) >= 2);
});

test('a file that disappeared is orphaned with method deleted', () => {
  const exact = 'La phrase exacte reste ici.';
  const { start, end } = rangeOf(chapter, exact);
  const quote = captureQuote(chapter, start, end);
  const result = reanchor({ kind: 'passage', quote, position: { start, end }, oldText: chapter, newText: null });
  assert.equal(result.method, 'deleted');
  assert.equal(result.anchorState, 'orphaned');
});

test('a section body edit does not ask for triage; a heading edit does', () => {
  const oldText = '# T\n\n## La forme\n\nUn paragraphe.\n\n## Autre\n\nFin.\n';
  const body = oldText.replace('Un paragraphe.', 'Un paragraphe bien plus long.');
  const same = reanchor({ kind: 'section', headingPath: ['T', 'La forme'], oldText, newText: body });
  assert.equal(same.anchorState, 'exact');
  assert.equal(same.needsTriage, false);
  assert.equal(same.surrounding, 'changed');
  const renamed = oldText.replace('## La forme', '## La formes');
  const drifted = reanchor({ kind: 'section', headingPath: ['T', 'La forme'], oldText, newText: renamed });
  assert.equal(drifted.anchorState, 'drifted');
  assert.equal(drifted.needsTriage, true);
  assert.deepEqual(drifted.headingPath, ['T', 'La formes']);
});

test('a chapter body edit does not ask for triage; an H1 change does', () => {
  const oldText = '# Titre\n\nCorps.\n';
  const body = reanchor({ kind: 'chapter', oldText, newText: '# Titre\n\nCorps réécrit.\n' });
  assert.equal(body.anchorState, 'exact');
  assert.equal(body.needsTriage, false);
  assert.equal(body.surrounding, 'changed');
  const title = reanchor({ kind: 'chapter', oldText, newText: '# Autre titre\n\nCorps.\n' });
  assert.equal(title.anchorState, 'exact');
  assert.equal(title.needsTriage, true);
  const gone = reanchor({ kind: 'chapter', oldText, newText: null });
  assert.equal(gone.anchorState, 'orphaned');
  assert.equal(gone.method, 'deleted');
});

test('a book title change asks for triage; a chapter edit inside the book does not', () => {
  const same = reanchor({ kind: 'book', oldTitle: 'Livre', newTitle: 'Livre' });
  assert.equal(same.needsTriage, false);
  const retitled = reanchor({ kind: 'book', oldTitle: 'Livre', newTitle: 'Autre' });
  assert.equal(retitled.needsTriage, true);
  assert.equal(retitled.anchorState, 'exact');
});

test('thresholds are configurable: a strict fuzzy cutoff orphans a mild edit', () => {
  const exact = 'La phrase exacte reste ici.';
  const { start, end } = rangeOf(chapter, exact);
  const quote = captureQuote(chapter, start, end);
  const next = chapter.replace(exact, 'La phrase exacte demeure ici.');
  const result = reanchor(
    { kind: 'passage', quote, position: { start, end }, oldText: chapter, newText: next },
    { fuzzyAccept: 0.99 },
  );
  assert.equal(result.anchorState, 'orphaned');
});
