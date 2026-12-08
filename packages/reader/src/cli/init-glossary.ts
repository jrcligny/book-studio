// Creates <book>/glossary.yml from the existing glossary table (one-off).
// Usage: node src/cli/init-glossary.ts [--force]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../paths.ts';
import { listBooks, loadBook, chaptersOf } from '../books.ts';
import { parseGlossaryMarkdown, enrichEntries, dumpGlossary, generateGlossaryMarkdown } from '../glossary.ts';
import { normalizeSource } from '../text.ts';

const force = process.argv.includes('--force');
for (const entry of listBooks(REPO_ROOT)) {
  const book = loadBook(REPO_ROOT, entry);
  const chapters = chaptersOf(book).filter((c) => c.status === 'written');
  const gl = chapters.find((c) => c.kind === 'glossary');
  if (!gl) { console.log(`${entry.id}: no glossary`); continue; }
  const out = join(REPO_ROOT, entry.dir, 'glossary.yml');
  if (existsSync(out) && !force) { console.log(`${entry.id}: glossary.yml already exists (--force to overwrite)`); continue; }
  const md = readFileSync(join(REPO_ROOT, entry.dir, gl.file), 'utf8');
  const g = parseGlossaryMarkdown(md, gl.file);
  if (generateGlossaryMarkdown(g) !== normalizeSource(md)) throw new Error(`${entry.id}: regeneration does not reproduce ${gl.file}`);
  const text = chapters.filter((c) => c !== gl).map((c) => readFileSync(join(REPO_ROOT, entry.dir, c.file), 'utf8')).join('\n');
  g.entries = enrichEntries(g.entries, text);
  writeFileSync(out, dumpGlossary(g));
  const s = g.entries;
  console.log(`${entry.id}: ${s.length} entries, ${s.filter((e) => e.forms).length} with forms, ${s.filter((e) => e.see).length} cross-references, ${s.filter((e) => e.case_sensitive).length} case-sensitive, ${s.filter((e) => e.link === 'first').length} with link: first`);
}
