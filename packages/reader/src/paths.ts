import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
/** packages/reader */
export const PKG_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/**
 * Books repository root. The package used to live at ai-generated-books/tools/reader,
 * where src/../../.. was that repository. It now lives in book-studio, so point
 * READER_ROOT at a checkout of jrcligny/ai-generated-books (the feat/reader tree
 * still holds book.yml and the category files the tests read).
 */
export const REPO_ROOT = process.env.READER_ROOT
  ? resolve(process.env.READER_ROOT)
  : resolve(PKG_ROOT, '..', '..');
