// Annotation category files: annotations/categories.base.yml and <book>/annotation-categories.yml.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import YAML from 'yaml';
import { resolveCategories, type BookCategories } from '../domain/categories.ts';
import type { Category } from '../domain/types.ts';

export function loadBaseCategories(root: string): Category[] {
  const p = join(root, 'annotations', 'categories.base.yml');
  return (YAML.parse(readFileSync(p, 'utf8')).categories ?? []) as Category[];
}

export function loadBookCategories(root: string, bookId: string): BookCategories | null {
  const p = join(root, bookId, 'annotation-categories.yml');
  return existsSync(p) ? (YAML.parse(readFileSync(p, 'utf8')) as BookCategories) : null;
}

/** Resolved category list of a book (annotation tool API). */
export function getCategories(bookId: string, root: string): Category[] {
  return resolveCategories(loadBaseCategories(root), loadBookCategories(root, bookId));
}
