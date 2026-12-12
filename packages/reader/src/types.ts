// Types shared by the renderer, the site and the annotation tool.

export type LinkPolicy = 'auto' | 'first' | 'never';
export type Density = 'chapter' | 'section' | 'all' | 'none';

export interface GlossaryEntry {
  /** Stable id (slug of the term) */
  id: string;
  /** Term as written in column 1 of the table (raw Markdown) */
  term: string;
  /** Column 2, raw Markdown */
  en: string;
  /** Column 3, raw Markdown */
  definition: string;
  /** Column 4, raw Markdown ("chap. 3", "8", "Préface"…) */
  introduced: string;
  /** Inflected forms or variants recognised in the text (plain text) */
  forms?: string[];
  /** Acronyms or other names, matched case-sensitively */
  aliases?: string[];
  /** Match the term and its forms case-sensitively (acronyms, proper nouns) */
  case_sensitive?: boolean;
  /** auto: per the density setting; first: first occurrence in the book only; never: never linked */
  link?: LinkPolicy;
  /** "→ voir" cross-reference: id of the target entry */
  see?: string;
}

export interface Glossary {
  schema: 1;
  /** Markdown file generated from this YAML */
  file: string;
  /** Markdown before the main table (title, introduction, caption) */
  preamble: string;
  /** Table header (4 columns) */
  header: [string, string, string, string];
  entries: GlossaryEntry[];
  /** Markdown after the main table (notes, English-French index…) */
  postamble?: string;
}

export type ChapterStatus = 'written' | 'planned';
export type ChapterKind = 'preface' | 'part' | 'chapter' | 'conclusion' | 'appendix' | 'glossary' | 'other';

export interface Chapter {
  /** Stable URL slug: preface, part-1, chapter-2, appendix-a, glossary, conclusion */
  id: string;
  /** Markdown file, relative to the book folder (future name when planned) */
  file: string;
  kind?: ChapterKind;
  /** Number (chapter: integer; part: Roman numeral as integer; appendix: letter) */
  number?: number | string;
  /** Title as listed in the book README (book language) */
  title: string;
  status: ChapterStatus;
  /** Former file names (renames) */
  aliases?: string[];
}

export interface Part {
  id: string;
  /** Section title from the README (book language); null for front matter */
  title: string | null;
  chapters: Chapter[];
}

export interface Book {
  id: string;
  title: string;
  lang: string;
  status?: string;
  dir: string;
  style?: string;
  caption_style?: 'dot' | 'dash';
  parts: Part[];
}

export interface ReaderConfig {
  glossary_link_density: Density;
  crossrefs: boolean;
  /** Bold callout label (book language) → callout type */
  callouts: Record<string, string>;
}

export interface Category {
  id: string;
  /** English label shown in the UI */
  label: string;
  /** Optional French label */
  label_fr?: string;
  color: string;
  /** One of the actions of the annotation SPEC §6.2 */
  default_action: string;
  /** When to use the category (English); help text in the UI, passed to the AI */
  description?: string;
  /** Kept for existing events, refused for new annotations */
  deprecated?: boolean;
}
