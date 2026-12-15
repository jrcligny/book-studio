// Annotation categories: shared base list + per-book changes. No file access.
// Normative rules: docs/annotations/SPEC.md §6.1 (branch docs/annotation-spec).
import type { Category } from './types.ts';

/** Categories the AI scope guard relies on (SPEC §11.7): never removable. */
export const PROTECTED_CATEGORIES = ['structure', 'fact_check', 'example'] as const;

const ID_RE = /^[a-z][a-z0-9_]*$/;

export interface BookCategories {
  extends?: 'base' | 'none';
  add?: Category[];
  remove?: string[];
  override?: Record<string, Partial<Omit<Category, 'id'>>>;
}

/**
 * Resolves a book's list (SPEC §6.1):
 * 1. base list, or empty with `extends: none`;
 * 2. `remove` (unknown id: error);
 * 3. `override` (any field except id; unknown or removed id: error);
 * 4. `add` (existing id: error; id, label, color, default_action required);
 * 5. the result must contain structure, fact_check and example.
 */
export function resolveCategories(base: Category[], book: BookCategories | null): Category[] {
  const b = book ?? {};
  if (b.extends && !['base', 'none'].includes(b.extends)) throw new Error(`extends: expected "base" or "none", got "${b.extends}"`);
  let list = b.extends === 'none' ? [] : base.map((c) => ({ ...c }));
  const removed = new Set(b.remove ?? []);
  for (const r of removed) {
    if (!list.some((c) => c.id === r)) throw new Error(`remove: unknown category "${r}"`);
    if ((PROTECTED_CATEGORIES as readonly string[]).includes(r)) throw new Error(`remove: "${r}" is protected (SPEC §6.1); relabel it with override instead`);
  }
  list = list.filter((c) => !removed.has(c.id));
  for (const [id, o] of Object.entries(b.override ?? {})) {
    const c = list.find((x) => x.id === id);
    if (!c) throw new Error(`override: unknown or removed category "${id}"`);
    if ('id' in (o as object)) throw new Error(`override: "${id}" cannot change its id`);
    Object.assign(c, o);
  }
  for (const a of b.add ?? []) {
    for (const k of ['id', 'label', 'color', 'default_action'] as const) if (!a[k]) throw new Error(`add: "${a.id ?? '?'}" has no ${k}`);
    if (!ID_RE.test(a.id)) throw new Error(`add: invalid id "${a.id}" (expected ${ID_RE})`);
    if (list.some((c) => c.id === a.id)) throw new Error(`add: category "${a.id}" already exists`);
    list.push({ ...a });
  }
  const missing = PROTECTED_CATEGORIES.filter((p) => !list.some((c) => c.id === p));
  if (missing.length) throw new Error(`protected categories missing: ${missing.join(', ')} (with extends: none, add them back)`);
  return list;
}
