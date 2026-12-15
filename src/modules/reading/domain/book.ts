/** Book structure rules: piece roles and slugs, README parsing, defaults. No file access. */
import type { Book, Chapter, ChapterKind, Part, ReaderConfig } from './types.ts';
import { romanToInt, slug } from './text.ts';
import { DEFAULT_CALLOUTS } from './render/callouts.ts';

export interface BookEntry { id: string; title: string; lang: string; status?: string; dir: string; style?: string }

/** Role and URL slug of a piece, derived from its (French) title. */
export function classify(title: string): { id: string; kind: ChapterKind; number?: number | string } {
  let m;
  if (/^Préface/i.test(title)) return { id: 'preface', kind: 'preface' };
  if ((m = /^(?:Ouverture de la )?[Pp]artie ([IVXL]+)\b/.exec(title))) {
    const n = romanToInt(m[1]);
    return { id: `part-${n}`, kind: 'part', number: n };
  }
  if ((m = /^Chapitre (\d+)\b/.exec(title))) return { id: `chapter-${m[1]}`, kind: 'chapter', number: Number(m[1]) };
  if (/^Conclusion/i.test(title)) return { id: 'conclusion', kind: 'conclusion' };
  if ((m = /^Annexe ([A-Z])\b/.exec(title))) return { id: `appendix-${m[1].toLowerCase()}`, kind: 'appendix', number: m[1] };
  if (/^Glossaire/i.test(title)) return { id: 'glossary', kind: 'glossary' };
  return { id: slug(title), kind: 'other' };
}

/** Id of a README section (## heading) used as a part. */
function sectionId(title: string): string {
  const c = classify(title);
  if (c.kind === 'part' || c.kind === 'conclusion') return c.id;
  if (/annexe|glossaire/i.test(title)) return 'back-matter';
  return slug(title);
}

/** Book structure from README text (## sections, link lists, "À venir" table). caption_style comes from the first chapter heading. */
export function parseReadme(readme: string, dir: string, firstHeading: (file: string) => string | null = () => null): Book {
  const lines = readme.split('\n');
  const title = (lines.find((l) => l.startsWith('# ')) ?? dir).replace(/^# /, '');
  const parts: Part[] = [];
  let cur: Part = { id: 'front-matter', title: null, chapters: [] };
  parts.push(cur);
  const planned: Part[] = [];
  let inPlanned = false;
  let plannedPart: Part | null = null;
  const piece = (title: string, file: string, status: Chapter['status']): Chapter => {
    const c = classify(title);
    return { id: c.id, file, kind: c.kind, ...(c.number != null ? { number: c.number } : {}), title, status };
  };
  for (const line of lines) {
    let m;
    if ((m = /^## (.+)$/.exec(line))) {
      const t = m[1].trim();
      inPlanned = /^À venir/i.test(t);
      if (inPlanned) continue;
      cur = { id: sectionId(t), title: t, chapters: [] };
      parts.push(cur);
      continue;
    }
    if ((m = /^- \[([^\]]+)\]\(([^)#]+\.md)\)/.exec(line)) && !m[2].includes('/')) {
      cur.chapters.push(piece(m[1], m[2], 'written'));
      continue;
    }
    if (inPlanned && (m = /^\| `([^`]+\.md)` \| (.+?) \|$/.exec(line))) {
      const ch = piece(m[2], m[1], 'planned');
      if (ch.kind === 'part') {
        plannedPart = { id: ch.id, title: m[2], chapters: [ch] };
        planned.push(plannedPart);
      } else if (ch.kind === 'conclusion') {
        plannedPart = { id: 'conclusion', title: 'Conclusion', chapters: [ch] };
        planned.push(plannedPart);
      } else (plannedPart ?? (planned[0] ??= { id: 'planned', title: 'À venir', chapters: [] })).chapters.push(ch);
    }
  }
  // planned parts come after the last written part, before the conclusion and appendices
  const nonEmpty = parts.filter((p) => p.chapters.length);
  const lastPart = nonEmpty.map((p) => p.chapters.some((c) => c.kind === 'part')).lastIndexOf(true);
  nonEmpty.splice(lastPart + 1, 0, ...planned);
  const firstChapter = nonEmpty.flatMap((p) => p.chapters).find((c) => c.kind === 'chapter' && c.status === 'written');
  let caption_style: Book['caption_style'] = 'dot';
  if (firstChapter && (firstHeading(firstChapter.file) ?? '').includes(' — ')) caption_style = 'dash';
  return { id: dir, title, lang: 'fr', dir, caption_style, parts: nonEmpty };
}

/** Fills chapter kinds and statuses, and the defaults of a book entry. */
export function normalizeBook(entry: BookEntry, base: Partial<Book>): Book {
  const parts = (base.parts ?? []).map((part) => ({
    ...part,
    chapters: part.chapters.map((c) => ({ ...c, kind: c.kind ?? classify(c.title).kind, status: c.status ?? 'written' })),
  }));
  return { ...entry, lang: entry.lang ?? 'fr', caption_style: base.caption_style ?? 'dot', parts } as Book;
}

/** Reader settings from reader.yml, with defaults. */
export function readerConfigFrom(user: { crossrefs?: boolean; callouts?: Record<string, string> } | null | undefined): ReaderConfig {
  const u = user ?? {};
  return {
    crossrefs: u.crossrefs ?? true,
    callouts: { ...DEFAULT_CALLOUTS, ...(u.callouts ?? {}) },
  };
}

/** Pieces in reading order. */
export function chaptersOf(book: Book): Chapter[] {
  return book.parts.flatMap((p) => p.chapters);
}
