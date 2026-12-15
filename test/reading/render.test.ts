import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../../src/modules/reading/render.ts';

test('GitHub-compatible heading anchors, duplicates suffixed', () => {
  const r = render('# Chapitre 2. La régression linéaire : une somme\n\n## La décision\n\n## La décision');
  assert.deepEqual(r.headings.map((h) => h.id), ['chapitre-2-la-régression-linéaire--une-somme', 'la-décision', 'la-décision-1']);
});

test('captions: figure / table / example ids', () => {
  const r = render('*Figure 2-1. Deux arrêts*\n\n*Tableau G-1 — Glossaire*\n\n*Exemple 3-4. Code*');
  assert.deepEqual(r.anchors.filter((a) => /^(figure|table|example)-/.test(a)), ['figure-2-1', 'table-g-1', 'example-3-4']);
  assert.match(r.html, /<p id="figure-2-1" class="caption caption-figure"/);
});

test('textual cross-references: chapters (including lists), figures, parts, appendices', () => {
  const seen: string[] = [];
  const r = render('Voir le Chapitre 4, les chapitres 7 et 8, la Figure 2-1, la partie II et l’annexe A.', {
    crossref: (q) => { seen.push(`${q.type}:${q.key}`); return `#${q.type}-${q.key}`; },
  });
  assert.deepEqual(seen, ['chapter:4', 'chapter:7', 'chapter:8', 'figure:2-1', 'part:2', 'appendix:a']);
  assert.match(r.html, /<a href="#chapter-4" class="xref">Chapitre 4<\/a>/);
  assert.match(r.html, /<a href="#chapter-7" class="xref">chapitres 7<\/a> et <a href="#chapter-8" class="xref">8<\/a>/);
});

test('cross-reference without a target (planned chapter): no link', () => {
  const r = render('Le Chapitre 9 viendra.', { crossref: () => null });
  assert.doesNotMatch(r.html, /<a /);
});

test('relative .md links are rewritten', () => {
  const r = render('[suite](03-ch02.md#objectifs) et [web](https://x.y)', { resolveLink: (h) => h.replace('03-ch02.md', '../chapter-2/') });
  assert.match(r.html, /href="..\/chapter-2\/#objectifs"/);
  assert.match(r.html, /href="https:\/\/x.y"/);
});

test('callouts: class from the label', () => {
  const r = render('> **Point clé**\n>\n> Texte.\n\n> **Attention — Zone d\'incertitude**\n>\n> Texte.\n\n> **Encadré. Forme matricielle**\n>\n> X');
  assert.deepEqual([...r.html.matchAll(/class="callout (callout-\w+)"/g)].map((m) => m[1]), ['callout-key', 'callout-uncertain', 'callout-sidebar']);
});

test('Mermaid: source kept in an annotatable block, SVG drawn in a generated container', () => {
  const r = render('```mermaid\nflowchart TB\n  A --> B\n```');
  assert.match(r.html, /<div class="mermaid-block"><pre class="mermaid-src" data-sid="b1" data-src="0-\d+"><code class="language-mermaid">flowchart TB/);
  assert.match(r.html, /<div class="mermaid-svg" data-generated=""><\/div>/);
  const b = r.sourceMap.blocks[0];
  assert.equal(r.source.slice(b.runs[0][1], b.runs[0][1] + b.runs[0][2]), 'flowchart TB\n  A --> B\n');
});

test('list items: text wrapped in a block, nested lists kept apart', () => {
  const r = render('- un\n  - deux\n- trois');
  assert.equal(r.sourceMap.blocks.map((b) => b.tag).join(','), 'span,span,span');
});
