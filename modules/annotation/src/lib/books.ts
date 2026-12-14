import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ensureBooksCheckout, GitMirror, type CheckoutState } from '@book-studio/platform';
import {
  chaptersOf,
  getCategories,
  listBooks,
  loadBook,
  normalizeSource,
  render,
  type Category,
} from '@jrcligny/reader';
import { captureQuote, cpLen, locateQuote, reanchor, zoneRange, sectionRange, type Quote, type ReanchorResult } from '@book-studio/anchoring';
import type { AppConfig } from './config.ts';
import { HttpError } from './errors.ts';

const trees = new Map<string, string>();

export function mirrorOf(cfg: AppConfig): GitMirror {
  return new GitMirror({
    path: cfg.booksPath,
    branch: cfg.booksBranch,
    remote: cfg.booksRemote,
    deployKey: cfg.booksDeployKey,
    knownHosts: cfg.booksKnownHosts,
  });
}

/** Clone an empty BOOKS_PATH, or snapshot a dev mount that has files and no git history. */
export function provisionBooks(cfg: AppConfig): CheckoutState {
  return ensureBooksCheckout({
    path: cfg.booksPath,
    branch: cfg.booksBranch,
    remote: cfg.booksRemote,
    deployKey: cfg.booksDeployKey,
    knownHosts: cfg.booksKnownHosts,
    snapshotIfDirty: cfg.nodeEnv !== 'production',
  });
}

/** Cheap readiness probe: a git checkout with a commit, and no network fetch. */
export function booksCheckoutReady(cfg: AppConfig): boolean {
  try {
    if (!cfg.booksPath || !existsSync(join(cfg.booksPath, '.git'))) return false;
    return /^[0-9a-f]{40}$/.test(mirrorOf(cfg).tip());
  } catch {
    return false;
  }
}

export function treeAt(cfg: AppConfig, sha: string): string {
  const cached = trees.get(sha);
  if (cached && existsSync(join(cached, '.extracted'))) return cached;
  const dest = join(cfg.cacheDir, sha);
  mkdirSync(cfg.cacheDir, { recursive: true });
  if (!existsSync(join(dest, '.extracted'))) mirrorOf(cfg).archive(sha, dest);
  trees.set(sha, dest);
  return dest;
}

export function clearTreeCache(): void {
  trees.clear();
}

const RESERVED = new Set(['PLAN.md', 'STYLE.md', 'README.md', 'plan.md', 'style.md', 'readme.md']);

export function assertAnnotatable(root: string, source: string): { book: string; file: string; lang: string } {
  const parts = source.split('/');
  if (parts.length < 2) throw new HttpError(422, 'invalid_input', 'source must be a chapter path');
  const book = parts[0];
  const rest = parts.slice(1);
  const baseName = rest[rest.length - 1];
  if (RESERVED.has(baseName)) throw new HttpError(422, 'invalid_input', `${baseName} is not annotatable`);
  let lang = 'fr';
  let file = rest.join('/');
  if (rest[0] === 'i18n') {
    if (rest.length < 3) throw new HttpError(422, 'invalid_input', 'i18n path is incomplete');
    lang = rest[1];
    file = rest.slice(2).join('/');
  }
  let books;
  try {
    books = listBooks(root);
  } catch (err) {
    throw new HttpError(422, 'invalid_input', (err as Error).message);
  }
  const entry = books.find((b) => b.id === book || b.dir === book);
  if (!entry) throw new HttpError(422, 'invalid_input', `unknown book ${book}`);
  const model = loadBook(root, entry);
  const files = new Set(chaptersOf(model).map((c) => c.file));
  if (!files.has(file)) throw new HttpError(422, 'invalid_input', `${file} is not a chapter in ${book}/book.yml`);
  return { book: entry.id, file, lang };
}

export function categoriesAt(root: string, book: string): Category[] {
  return getCategories(book, root);
}

export function readSource(cfg: AppConfig, sha: string, source: string): string {
  const text = mirrorOf(cfg).show(sha, source);
  if (text == null) throw new HttpError(422, 'invalid_input', `file not found at ${sha.slice(0, 7)}: ${source}`);
  return normalizeSource(text);
}

export function pieceFor(root: string, bookId: string, source: string): { id: string; title: string; file: string } | null {
  const entry = listBooks(root).find((b) => b.id === bookId);
  if (!entry) return null;
  const model = loadBook(root, entry);
  const file = source.split('/').slice(source.includes('/i18n/') ? 3 : 1).join('/');
  const chapter = chaptersOf(model).find((c) => c.file === file);
  return chapter ? { id: chapter.id, title: chapter.title, file: chapter.file } : null;
}

export function bookTitle(root: string, bookId: string): string | null {
  try {
    const entry = listBooks(root).find((b) => b.id === bookId);
    if (!entry) return null;
    return loadBook(root, entry).title ?? entry.title;
  } catch {
    return null;
  }
}

export function renderChapter(markdown: string, source: string) {
  return render(normalizeSource(markdown), { path: source });
}

export interface BuiltPassage {
  quote: Quote;
  headingPath: string[];
  position: { start: number; end: number };
}

export function buildPassage(sourceText: string, start: number, end: number, cfg: AppConfig): BuiltPassage {
  const captured = captureQuote(sourceText, start, end, cfg.thresholds);
  if (cpLen(captured.exact) > 2000) {
    throw new HttpError(422, 'invalid_input', 'selection is longer than 2000 code points; use scope section');
  }
  if (cpLen(captured.exact) < 12 && !(captured.prefix && captured.suffix)) {
    throw new HttpError(422, 'invalid_input', 'selection is too short');
  }
  if (captured.ambiguous) {
    throw new HttpError(422, 'ambiguous', 'this passage occurs more than once; extend the selection');
  }
  return {
    quote: { exact: captured.exact, prefix: captured.prefix, suffix: captured.suffix },
    headingPath: captured.headingPath,
    position: { start, end },
  };
}

export function locate(sourceText: string, quote: Quote) {
  return locateQuote(sourceText, quote);
}

export { reanchor, zoneRange, sectionRange };
