// Types shared by the renderer, the loaders and the annotation app.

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
