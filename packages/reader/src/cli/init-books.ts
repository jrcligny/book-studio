// Creates books.yml and <book>/book.yml from the README files (one-off).
// Usage: node src/cli/init-books.ts [--force]
import { writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import YAML from 'yaml';
import { REPO_ROOT } from '../paths.ts';
import { listBooks, bookFromReadme } from '../books.ts';

const force = process.argv.includes('--force');
const books = listBooks(REPO_ROOT);
const status: Record<string, string> = {};
const out: string[] = [];
for (const b of books) {
  const book = bookFromReadme(REPO_ROOT, b.dir);
  status[b.id] = book.parts.some((p) => p.chapters.some((c) => c.status === 'planned')) ? 'in-progress' : 'complete';
  const p = join(REPO_ROOT, b.dir, 'book.yml');
  if (existsSync(p) && !force) { out.push(`${b.id}: book.yml already exists`); continue; }
  const doc = {
    caption_style: book.caption_style,
    parts: book.parts.map((part) => ({ id: part.id, title: part.title, chapters: part.chapters.map(({ kind, ...c }) => c) })),
  };
  writeFileSync(p, [
    '# Book structure read by the reader (tools/reader). Schema: tools/reader/SPEC.md, section "book.yml".',
    '# Generated from README.md; `npm run check` verifies both stay consistent (files, titles, statuses, order).',
    '# id: stable URL slug; status: written | planned; aliases: former file names. Titles stay in the book language.',
    YAML.stringify(doc, { lineWidth: 0 }),
  ].join('\n'));
  out.push(`${b.id}: book.yml written (${doc.parts.reduce((n, x) => n + x.chapters.length, 0)} pieces)`);
}
const root = join(REPO_ROOT, 'books.yml');
if (!existsSync(root) || force) {
  const list = books.map((b) => ({ id: b.id, title: b.title, lang: b.lang, status: status[b.id], dir: b.dir, ...(b.style ? { style: b.style } : {}) }));
  writeFileSync(root, `# Books published by the reader (tools/reader). Schema: tools/reader/SPEC.md, section "books.yml".\n# status: complete | in-progress. Titles stay in the book language.\n${YAML.stringify({ books: list }, { lineWidth: 0 })}`);
  out.push('books.yml written');
}
console.log(out.join('\n'));
