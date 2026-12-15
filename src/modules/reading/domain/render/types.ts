/** Render options, results, and the context the steps share. */
import type { SourceMap } from '../sourcemap.ts';

// hast nodes are walked untyped, as before the move to domain/. Typing them with @types/hast is a separate change.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type HNode = any;

export type CrossrefType = 'chapter' | 'part' | 'appendix' | 'figure' | 'table' | 'example';
export interface CrossrefQuery { type: CrossrefType; /** chapter number, part number (Roman numeral converted), appendix letter (lower case) or "2-1" */ key: string }

export interface RenderOptions {
  /** Source path, copied into the source map */
  path?: string;
  /** Rewrites Markdown links (e.g. 03-ch02.md#x → /book/chapter-2/#x). Returning null leaves the link unchanged. */
  resolveLink?: (href: string) => string | null;
  /** Resolves textual cross-references ("le Chapitre 4", "Figure 2-1"). null: no link. false: disabled. */
  crossref?: ((q: CrossrefQuery) => string | null) | false;
  /** Callout label → type ("Point clé" → key) */
  callouts?: Record<string, string>;
}

export interface Heading { depth: number; id: string; text: string }

export interface RenderResult {
  html: string;
  sourceMap: SourceMap;
  /** Normalised source (LF, NFC) that positions refer to */
  source: string;
  title: string;
  headings: Heading[];
  /** Ids present in the page (headings, captions) */
  anchors: string[];
  /** Links produced by textual cross-references */
  crossrefs: { text: string; href: string }[];
}

export interface Ctx {
  source: string;
  opts: RenderOptions;
  headings: Heading[];
  anchors: string[];
  crossrefs: { text: string; href: string }[];
  title: string;
}
