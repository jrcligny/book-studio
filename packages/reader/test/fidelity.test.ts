// Fidelity: every source map run links a rendered text to the identical passage of the .md file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../src/render.ts';
import { renderedRangeToSource, sourceRangeToRendered } from '../src/sourcemap.ts';
import { allPages, blockTexts, CORPUS, read } from './helpers.ts';

const pages = allPages();

test('at least 60 written pages are tested', { skip: !CORPUS }, () => {
  assert.ok(pages.length >= 60, String(pages.length));
});

for (const p of pages) {
  test(`fidélité texte rendu = slice du .md : ${p.path}`, () => {
    const r = render(read(p.path), {
      path: p.path,
      glossary: p.glossary?.entries,
      crossref: (q) => `#${q.type}-${q.key}`,
      resolveLink: (h) => `/x/${h}`,
      isGlossaryPage: p.chapter.kind === 'glossary',
    });
    const texts = blockTexts(r.html);
    assert.equal(texts.size, r.sourceMap.blocks.length, 'block count');
    let mapped = 0, visible = 0;
    for (const b of r.sourceMap.blocks) {
      const t = texts.get(b.sid)!;
      assert.ok(t, `bloc ${b.sid} absent du HTML`);
      assert.equal(t.text.length, b.length, `${b.sid} : longueur du textContent`);
      assert.equal(t.generatedText, '', `${b.sid}: generated text inside an annotatable block`);
      for (const [o, s, l] of b.runs) {
        assert.equal(t.text.slice(o, o + l), r.source.slice(s, s + l), `${b.sid} : segment [${o}, ${s}, ${l}]`);
        assert.ok(s >= b.start && s + l <= b.end, `${b.sid} : segment hors du bloc`);
        mapped += l;
      }
      visible += t.text.length;
    }
    // almost all visible text is linked to the source (the rest: trailing spaces, entities)
    assert.ok(mapped / Math.max(1, visible) > 0.99, `couverture ${(100 * mapped / visible).toFixed(2)} %`);
  });
}

test('rendered selection → source range → rendered selection (round trip)', { skip: !CORPUS }, () => {
  const path = 'fondamentaux-machine-learning/03-ch02.md';
  const r = render(read(path));
  const texts = blockTexts(r.html);
  const phrase = 'aucun des deux ne se lit plus seul';
  const [sid, t] = [...texts].find(([, v]) => v.text.includes(phrase))!;
  const at = t.text.indexOf(phrase);
  const range = renderedRangeToSource(r.sourceMap, r.source, sid, at, sid, at + phrase.length)!;
  assert.equal(range.exact, phrase);
  assert.equal(r.source.slice(range.start, range.end), phrase);
  const back = sourceRangeToRendered(r.sourceMap, range.start, range.end);
  assert.deepEqual(back, [{ sid, start: at, end: at + phrase.length }]);
});

test('a selection across emphasis includes the Markdown markers in the quote', () => {
  const r = render('Une *régression linéaire* (*linear regression*) décide.');
  const [[sid, t]] = [...blockTexts(r.html)];
  const a = t.text.indexOf('Une'), z = t.text.indexOf(' décide');
  const range = renderedRangeToSource(r.sourceMap, r.source, sid, a, sid, z)!;
  assert.equal(range.exact, 'Une *régression linéaire* (*linear regression*)');
});

test('positions in code points (SPEC §5.2) with a non-BMP character', () => {
  const r = render('Avant 🙂 le mot cible.');
  const [[sid, t]] = [...blockTexts(r.html)];
  const at = t.text.indexOf('cible');
  const range = renderedRangeToSource(r.sourceMap, r.source, sid, at, sid, at + 5)!;
  assert.equal(range.exact, 'cible');
  assert.equal(range.start - range.startCp, 1, 'the emoji is 2 UTF-16 units and 1 code point');
});

test('rendering does not alter the source: CRLF and NFD are normalised, positions refer to the normalised source', () => {
  const r = render('# Titre\r\n\r\nE\u0301te\u0301.\r\n');
  assert.equal(r.source, '# Titre\n\nÉté.\n'.normalize('NFC'));
  const p = r.sourceMap.blocks.find((b) => b.tag === 'p')!;
  assert.equal(r.source.slice(p.runs[0][1], p.runs[0][1] + p.runs[0][2]), 'Été.');
});
