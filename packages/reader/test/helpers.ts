import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { unified } from 'unified';
import rehypeParse from 'rehype-parse';
import { visit } from 'unist-util-visit';
import { toString } from 'hast-util-to-string';
import { REPO_ROOT } from '../src/paths.ts';
import { listBooks, loadBook, chaptersOf } from '../src/books.ts';
import { loadGlossary } from '../src/glossary.ts';

export const ROOT = REPO_ROOT;
/** True when READER_ROOT (or the default fixture) is the full books corpus. */
export const CORPUS = existsSync(join(ROOT, 'fondamentaux-machine-learning', 'README.md'));
export const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');

export function allPages() {
  return listBooks(ROOT).flatMap((e) => {
    const book = loadBook(ROOT, e);
    const glossary = loadGlossary(join(ROOT, book.dir));
    return chaptersOf(book).filter((c) => c.status === 'written').map((c) => ({ book, chapter: c, path: `${book.dir}/${c.file}`, glossary }));
  });
}

/** textContent of each data-sid block, as a browser would see it after parsing the HTML. */
export function blockTexts(html: string): Map<string, { text: string; generatedText: string }> {
  const tree = unified().use(rehypeParse, { fragment: true }).parse(html);
  const out = new Map<string, { text: string; generatedText: string }>();
  visit(tree, 'element', (n) => {
    const sid = n.properties?.dataSid;
    if (typeof sid !== 'string' || !sid) return;
    let gen = '';
    visit(n, 'element', (g) => { if (g.properties?.dataGenerated !== undefined) gen += toString(g); });
    out.set(sid, { text: toString(n), generatedText: gen });
  });
  return out;
}

export function textOfHtml(html: string): string {
  return toString(unified().use(rehypeParse, { fragment: true }).parse(html));
}
