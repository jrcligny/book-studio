/** Anchor and result types. */
export interface Quote {
  exact: string;
  prefix: string;
  suffix: string;
}

export interface Position {
  start: number;
  end: number;
}

export type AnchorKind = 'passage' | 'section' | 'chapter' | 'book';
export type AnchorState = 'exact' | 'drifted' | 'orphaned';
export type AnchorMethod =
  | 'exact'
  | 'whitespace'
  | 'disambiguated'
  | 'fuzzy'
  | 'rename'
  | 'deleted'
  | 'manual'
  | 'apply'
  | 'ambiguous';

export interface Candidate {
  start: number;
  end: number;
  exact: string;
  prefix: string;
  suffix: string;
  headingPath: string[];
  score: number;
  contextScore: number;
}

export interface ReanchorResult {
  anchorState: AnchorState;
  method: AnchorMethod;
  score: number;
  needsTriage: boolean;
  surrounding: 'changed' | 'unchanged';
  /** Proposed target quote, absent when orphaned. */
  quote?: Quote;
  position?: Position;
  headingPath?: string[];
  /** Present when method is ambiguous: the competing places, best first. */
  candidates?: Candidate[];
}

export interface PassageAnchor {
  kind: 'passage';
  quote: Quote;
  position?: Position;
  headingPath?: string[];
  oldText: string;
  newText: string | null;
  renamed?: boolean;
}

export interface SectionAnchor {
  kind: 'section';
  headingPath: string[];
  oldText: string;
  newText: string | null;
  renamed?: boolean;
}

export interface ChapterAnchor {
  kind: 'chapter';
  oldText: string;
  newText: string | null;
  renamed?: boolean;
  /** Piece title in book.yml, when the caller has both sides. */
  oldTitle?: string | null;
  newTitle?: string | null;
}

export interface BookAnchor {
  kind: 'book';
  deleted?: boolean;
  renamed?: boolean;
  oldTitle?: string | null;
  newTitle?: string | null;
}

export type ReanchorInput = PassageAnchor | SectionAnchor | ChapterAnchor | BookAnchor;
