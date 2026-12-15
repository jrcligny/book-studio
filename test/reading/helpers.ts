import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { unified } from 'unified';
import rehypeParse from 'rehype-parse';
import { visit } from 'unist-util-visit';
import { toString } from 'hast-util-to-string';
import { listBooks, loadBook, chaptersOf } from '../../src/modules/reading/books.ts';

/** Books repository root: READER_ROOT (a checkout of jrcligny/ai-generated-books), else fixtures/books. */
export const ROOT = process.env.READER_ROOT ? resolve(process.env.READER_ROOT) : resolve(import.meta.dirname, '../../fixtures/books');
/** True when READER_ROOT (or the default fixture) is the full books corpus. */
export const CORPUS = existsSync(join(ROOT, 'fondamentaux-machine-learning', 'README.md'));
export const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');

export function allPages() {
  return listBooks(ROOT).flatMap((e) => {
    const book = loadBook(ROOT, e);
    return chaptersOf(book).filter((c) => c.status === 'written').map((c) => ({ book, chapter: c, path: `${book.dir}/${c.file}` }));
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
