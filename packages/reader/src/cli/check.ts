// CI checks: node src/cli/check.ts
// Static files only (README ↔ book.yml, glossary, category files).
// Event categories are checked by the annotation service when it writes, not here
// (annotation SPEC §6.1, §10.4). The old journal check and --base flag are gone.
import { runChecks } from '../checks.ts';
import { REPO_ROOT } from '../paths.ts';

let failed = 0;
for (const r of runChecks(REPO_ROOT)) {
  console.log(`${r.errors.length ? '✗' : '✓'} ${r.name}${r.errors.length ? `: ${r.errors.length} issue(s)` : ''}`);
  for (const e of r.errors) console.log(`  - ${e}`);
  failed += r.errors.length;
}
process.exit(failed ? 1 : 0);
