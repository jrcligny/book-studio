// Book configuration: books.yml, <book>/book.yml, <book>/reader.yml.
// When the YAML files are missing, the structure is read from the README files.
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import YAML from 'yaml';
import type { Book, Chapter, ChapterKind, Part, ReaderConfig } from './types.ts';
import { normalizeSource, romanToInt, slug } from './text.ts';
import { DEFAULT_CALLOUTS } from './render.ts';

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

/** Reads a book structure from its README (## sections, link lists, "À venir" table). */
export function bookFromReadme(root: string, dir: string): Book {
  const readme = normalizeSource(readFileSync(join(root, dir, 'README.md'), 'utf8'));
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
  if (firstChapter) {
    const h1 = readFileSync(join(root, dir, firstChapter.file), 'utf8').split('\n')[0];
    if (h1.includes(' — ')) caption_style = 'dash';
  }
  return { id: dir, title, lang: 'fr', dir, caption_style, parts: nonEmpty };
}

/** Book list: books.yml when present, else every folder with a README.md and NN-*.md files. */
export function listBooks(root: string): BookEntry[] {
  const p = join(root, 'books.yml');
  if (existsSync(p)) return (YAML.parse(readFileSync(p, 'utf8')).books ?? []) as BookEntry[];
  return readdirSync(root)
    .filter((d) => !d.startsWith('.') && statSync(join(root, d)).isDirectory() && existsSync(join(root, d, 'README.md')))
    .filter((d) => readdirSync(join(root, d)).some((f) => /^\d\d-.*\.md$/.test(f)))
    .map((d) => {
      const b = bookFromReadme(root, d);
      return { id: d, title: b.title, lang: 'fr', dir: d, ...(existsSync(join(root, d, 'STYLE.md')) ? { style: 'STYLE.md' } : {}) };
    });
}

/** Book structure: <book>/book.yml when present, else the README. */
export function loadBook(root: string, entry: BookEntry): Book {
  const p = join(root, entry.dir, 'book.yml');
  const base = existsSync(p) ? (YAML.parse(readFileSync(p, 'utf8')) as Partial<Book>) : bookFromReadme(root, entry.dir);
  const parts = (base.parts ?? []).map((part) => ({
    ...part,
    chapters: part.chapters.map((c) => ({ ...c, kind: c.kind ?? classify(c.title).kind, status: c.status ?? 'written' })),
  }));
  return { ...entry, lang: entry.lang ?? 'fr', caption_style: base.caption_style ?? 'dot', parts } as Book;
}

export function loadReaderConfig(root: string, dir: string): ReaderConfig {
  const p = join(root, dir, 'reader.yml');
  const user = existsSync(p) ? YAML.parse(readFileSync(p, 'utf8')) ?? {} : {};
  return {
    glossary_link_density: user.glossary_link_density ?? 'chapter',
    crossrefs: user.crossrefs ?? true,
    callouts: { ...DEFAULT_CALLOUTS, ...(user.callouts ?? {}) },
  };
}

/** Pieces in reading order. */
export function chaptersOf(book: Book): Chapter[] {
  return book.parts.flatMap((p) => p.chapters);
}

/** README ↔ book.yml comparison: list of mismatches (empty when consistent). */
export function compareBookWithReadme(root: string, dir: string): string[] {
  const p = join(root, dir, 'book.yml');
  if (!existsSync(p)) return [];
  const yml = YAML.parse(readFileSync(p, 'utf8')) as Book;
  const fromReadme = bookFromReadme(root, dir);
  const sig = (b: Book) => b.parts.flatMap((part) => part.chapters.map((c) => `${c.status} ${c.file} "${c.title}"`));
  const a = sig(fromReadme), b = sig(yml);
  const errs: string[] = [];
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    if (a[i] !== b[i]) errs.push(`${dir}: position ${i + 1}: README = ${a[i] ?? '∅'}; book.yml = ${b[i] ?? '∅'}`);
  }
  for (const c of chaptersOf(yml)) {
    if (c.status === 'written' && !existsSync(join(root, dir, c.file))) errs.push(`${dir}: ${c.file} is marked written but does not exist`);
    if (!['written', 'planned'].includes(c.status)) errs.push(`${dir}: ${c.file}: invalid status "${c.status}" (written | planned)`);
  }
  const ids = chaptersOf(yml).map((c) => c.id);
  const dup = ids.filter((x, i) => ids.indexOf(x) !== i);
  if (dup.length) errs.push(`${dir}: duplicate slugs in book.yml: ${dup.join(', ')}`);
  return errs;
}
