// Consistency checks run in CI (npm run check).
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { listBooks, loadBook, compareBookWithReadme, chaptersOf } from './books.ts';
import { loadGlossary, generateGlossaryMarkdown } from './glossary.ts';
import { getCategories } from './categories.ts';
import { normalizeSource } from './text.ts';

export interface CheckResult { name: string; errors: string[] }

export function runChecks(root: string): CheckResult[] {
  const results: CheckResult[] = [];
  const books = listBooks(root);

  const r1: string[] = [];
  for (const b of books) {
    if (!existsSync(join(root, b.dir))) { r1.push(`books.yml: folder ${b.dir} does not exist`); continue; }
    if (!existsSync(join(root, b.dir, 'book.yml'))) r1.push(`${b.dir}: book.yml missing (npm run init-books)`);
    r1.push(...compareBookWithReadme(root, b.dir));
  }
  results.push({ name: 'README ↔ book.yml', errors: r1 });

  const r2: string[] = [];
  for (const b of books) {
    const g = loadGlossary(join(root, b.dir));
    const gl = chaptersOf(loadBook(root, b)).find((c) => c.kind === 'glossary' && c.status === 'written');
    if (!g) { if (gl) r2.push(`${b.dir}: glossary.yml missing although ${gl.file} exists`); continue; }
    const md = join(root, b.dir, g.file);
    if (!existsSync(md)) { r2.push(`${b.dir}: ${g.file} missing`); continue; }
    const want = generateGlossaryMarkdown(g);
    const have = normalizeSource(readFileSync(md, 'utf8'));
    if (want !== have) {
      const a = want.split('\n'), z = have.split('\n');
      const i = a.findIndex((l, k) => l !== z[k]);
      r2.push(`${b.dir}/${g.file} does not match glossary.yml (line ${i + 1}): expected "${a[i] ?? '∅'}", found "${z[i] ?? '∅'}". Run npm --prefix packages/reader run gen-glossary.`);
    }
    const ids = new Set<string>();
    for (const e of g.entries) {
      if (ids.has(e.id)) r2.push(`${b.dir}/glossary.yml: duplicate id "${e.id}"`);
      ids.add(e.id);
      if (e.link && !['auto', 'first', 'never'].includes(e.link)) r2.push(`${b.dir}/glossary.yml: ${e.id}: invalid link "${e.link}"`);
    }
    for (const e of g.entries) if (e.see && !ids.has(e.see)) r2.push(`${b.dir}/glossary.yml: ${e.id}: unknown see target "${e.see}"`);
  }
  results.push({ name: 'glossary.yml ↔ glossary .md', errors: r2 });

  const r3: string[] = [];
  if (!existsSync(join(root, 'annotations', 'categories.base.yml'))) r3.push('annotations/categories.base.yml missing');
  else for (const b of books) {
    try { getCategories(b.id, root); } catch (e) { r3.push(`${b.dir}/annotation-categories.yml: ${(e as Error).message}`); }
  }
  results.push({ name: 'annotation categories', errors: r3 });
  return results;
}
