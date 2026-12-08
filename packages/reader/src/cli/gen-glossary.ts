// Regenerates each book's glossary Markdown from glossary.yml: node src/cli/gen-glossary.ts
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../paths.ts';
import { listBooks } from '../books.ts';
import { loadGlossary, generateGlossaryMarkdown } from '../glossary.ts';

for (const b of listBooks(REPO_ROOT)) {
  const g = loadGlossary(join(REPO_ROOT, b.dir));
  if (!g) continue;
  writeFileSync(join(REPO_ROOT, b.dir, g.file), generateGlossaryMarkdown(g));
  console.log(`${b.dir}/${g.file}: ${g.entries.length} entries`);
}
