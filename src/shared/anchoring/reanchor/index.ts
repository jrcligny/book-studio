/** Re-anchoring: find an annotation's target again in a new revision of the text. */
import { DEFAULT_THRESHOLDS, type Thresholds } from '../thresholds.ts';
import { cpLen, cpSlice, headingPathAt } from '../text.ts';
import { findLiteral, refreshQuote } from './candidates.ts';
import { reanchorPassage } from './passage.ts';
import { reanchorSection } from './section.ts';
import { reanchorBook, reanchorChapter } from './structural.ts';
import type { Quote, ReanchorInput, ReanchorResult } from './types.ts';

export function reanchor(input: ReanchorInput, options?: Partial<Thresholds>): ReanchorResult {
  const opts = { ...DEFAULT_THRESHOLDS, ...options };
  if (input.kind === 'passage') return reanchorPassage(input, opts);
  if (input.kind === 'section') return reanchorSection(input, opts);
  if (input.kind === 'chapter') return reanchorChapter(input);
  return reanchorBook(input);
}

/** Build the hunk for a capture. Refuses an ambiguous selection by reporting `ambiguous`. */
export function captureQuote(source: string, start: number, end: number, options?: Partial<Thresholds>): Quote & { ambiguous: boolean; headingPath: string[] } {
  const opts = { ...DEFAULT_THRESHOLDS, ...options };
  if (end < start) throw new Error('selection is empty');
  const exact = cpSlice(source, start, end);
  const quote = refreshQuote(source, start, end, opts);
  const hits = findLiteral(source, quote.exact, quote.prefix, quote.suffix);
  return { ...quote, exact, ambiguous: hits.length !== 1, headingPath: headingPathAt(source, start) };
}

export function locateQuote(source: string, quote: Quote): { start: number; end: number } | null {
  const hits = findLiteral(source, quote.exact, quote.prefix, quote.suffix);
  if (hits.length !== 1) return null;
  return { start: hits[0], end: hits[0] + cpLen(quote.exact) };
}

export type {
  AnchorKind,
  AnchorMethod,
  AnchorState,
  BookAnchor,
  Candidate,
  ChapterAnchor,
  PassageAnchor,
  Position,
  Quote,
  ReanchorInput,
  ReanchorResult,
  SectionAnchor,
} from './types.ts';
