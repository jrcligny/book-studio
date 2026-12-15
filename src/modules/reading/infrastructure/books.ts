/** Book configuration from the books tree: books.yml, <book>/book.yml, <book>/reader.yml, README fallback. */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import YAML from 'yaml';
import { chaptersOf, normalizeBook, parseReadme, readerConfigFrom, type BookEntry } from '../domain/book.ts';
import { normalizeSource } from '../domain/text.ts';
import type { Book, ReaderConfig } from '../domain/types.ts';

/** Reads a book structure from its README. */
export function bookFromReadme(root: string, dir: string): Book {
  const readme = normalizeSource(readFileSync(join(root, dir, 'README.md'), 'utf8'));
  return parseReadme(readme, dir, (file) => readFileSync(join(root, dir, file), 'utf8').split('\n')[0]);
}

/** Book list: books.yml when present, else every folder with a README.md and NN-*.md files. */
export function listBooks(root: string): BookEntry[] {
  const p = join(root, 'books.yml');
  if (existsSync(p)) return (YAML.parse(readFileSync(p, 'utf8')).books ?? []) as BookEntry[];
  return readdirSync(root)
    .filter((d) => !d.startsWith('.') && statSync(join(root, d)).isDirectory() && existsSync(join(root, d, 'README.md')))
    .filter((d) => readdirSync(join(root, d)).some((f) => /^\d\d-.*\.md$/.test(f)))
    .map((d) => {
      const b = bookFromReadme(root, d);
      return { id: d, title: b.title, lang: 'fr', dir: d, ...(existsSync(join(root, d, 'STYLE.md')) ? { style: 'STYLE.md' } : {}) };
    });
}

/** Book structure: <book>/book.yml when present, else the README. */
export function loadBook(root: string, entry: BookEntry): Book {
  const p = join(root, entry.dir, 'book.yml');
  const base = existsSync(p) ? (YAML.parse(readFileSync(p, 'utf8')) as Partial<Book>) : bookFromReadme(root, entry.dir);
  return normalizeBook(entry, base);
}

export function loadReaderConfig(root: string, dir: string): ReaderConfig {
  const p = join(root, dir, 'reader.yml');
  return readerConfigFrom(existsSync(p) ? YAML.parse(readFileSync(p, 'utf8')) : null);
}

/** README ↔ book.yml comparison: list of mismatches (empty when consistent). */
export function compareBookWithReadme(root: string, dir: string): string[] {
  const p = join(root, dir, 'book.yml');
  if (!existsSync(p)) return [];
  const yml = YAML.parse(readFileSync(p, 'utf8')) as Book;
  const fromReadme = bookFromReadme(root, dir);
  const sig = (b: Book) => b.parts.flatMap((part) => part.chapters.map((c) => `${c.status} ${c.file} "${c.title}"`));
  const a = sig(fromReadme), b = sig(yml);
  const errs: string[] = [];
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    if (a[i] !== b[i]) errs.push(`${dir}: position ${i + 1}: README = ${a[i] ?? '∅'}; book.yml = ${b[i] ?? '∅'}`);
  }
  for (const c of chaptersOf(yml)) {
    if (c.status === 'written' && !existsSync(join(root, dir, c.file))) errs.push(`${dir}: ${c.file} is marked written but does not exist`);
    if (!['written', 'planned'].includes(c.status)) errs.push(`${dir}: ${c.file}: invalid status "${c.status}" (written | planned)`);
  }
  const ids = chaptersOf(yml).map((c) => c.id);
  const dup = ids.filter((x, i) => ids.indexOf(x) !== i);
  if (dup.length) errs.push(`${dir}: duplicate slugs in book.yml: ${dup.join(', ')}`);
  return errs;
}
