import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
/** packages/reader */
export const PKG_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/**
 * Books repository root. Defaults to this repo's fixtures/books.
 * Set READER_ROOT to a checkout of jrcligny/ai-generated-books to run against the full corpus.
 */
export const REPO_ROOT = process.env.READER_ROOT
  ? resolve(process.env.READER_ROOT)
  : resolve(PKG_ROOT, '..', '..', 'fixtures', 'books');
