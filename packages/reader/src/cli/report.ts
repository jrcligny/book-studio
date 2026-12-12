// Build report: per-book statistics and cross-references to missing anchors (fails the build).
import { buildSiteModel } from '../site/model.ts';
import { REPO_ROOT } from '../paths.ts';

const site = buildSiteModel({ root: REPO_ROOT, base: process.env.READER_BASE ?? '/ai-generated-books/' });
for (const b of site.books) {
  const s = b.stats;
  console.log(`${s.id}: ${s.pages} pages, glossary ${s.glossaryEntries} entries, ${s.glossaryLinks} glossary links (${s.linkedEntries} entries linked at least once), ${s.definitions} anchored definitions, ${s.crossrefs} cross-reference links`);
}
if (site.brokenLinks.length) {
  console.error(`\n${site.brokenLinks.length} cross-reference(s) to a missing anchor:`);
  for (const l of site.brokenLinks) console.error(`  ${l.page} "${l.text}" → ${l.href}`);
  process.exit(1);
}
console.log(`${site.pages.length} pages, no broken cross-reference.`);
