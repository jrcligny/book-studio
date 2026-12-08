// Site model (src/site/model.ts): pages, URLs, previous/next, navigation, link resolution.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSiteModel } from '../src/site/model.ts';
import { ROOT } from './helpers.ts';

const BASE = '/ai-generated-books/';
const site = buildSiteModel({ root: ROOT, base: BASE });
const page = (url: string) => site.pages.find((p) => p.url === BASE + url)!;

test('one page per written piece, under English role-based URLs', () => {
  assert.equal(site.pages.length, 62);
  for (const url of ['fondamentaux-machine-learning/chapter-2/', 'fondamentaux-machine-learning/part-1/', 'fondamentaux-machine-learning/preface/', 'construire-agent-conversationnel/glossary/'])
    assert.ok(page(url), url);
});

test('no cross-reference to a missing anchor', () => {
  assert.deepEqual(site.brokenLinks, []);
});

test('previous / next carry the title of the target piece', () => {
  const p = page('fondamentaux-machine-learning/chapter-2/');
  assert.equal(p.prev!.url, BASE + 'fondamentaux-machine-learning/chapter-1/');
  assert.match(p.prev!.title, /^Chapitre 1\. Cadrer/);
  assert.equal(p.next!.url, BASE + 'fondamentaux-machine-learning/chapter-3/');
});

test('navigation: books › parts › chapters, planned pieces have no URL', () => {
  const ml = site.nav.find((b) => b.id === 'fondamentaux-machine-learning')!;
  const all = ml.parts.flatMap((p) => p.chapters);
  const ch9 = all.find((c) => /^Chapitre 9\./.test(c.title))!;
  assert.equal(ch9.status, 'planned');
  assert.equal(ch9.url ?? null, null);
});

test('README .md links become page links; other repository files link to GitHub', () => {
  const html = site.books.find((b) => b.book.id === 'construire-coding-agent')!.homeHtml;
  assert.match(html, new RegExp(`href="${BASE}construire-coding-agent/chapter-1/"`));
  assert.match(html, /href="https:\/\/github.com\/[^"]+\/blob\/main\/construire-coding-agent\/STYLE.md"/);
});

test('tooltip data and per-book categories', () => {
  const conv = site.books.find((b) => b.book.id === 'construire-agent-conversationnel')!;
  assert.ok(conv.tips['fenêtre-de-contexte'].definition.length > 10);
  assert.ok(conv.categories.some((c) => c.id === 'workshop'));
  for (const b of site.books) assert.ok(b.stats.glossaryLinks > 50, `${b.book.id}: ${b.stats.glossaryLinks}`);
});
