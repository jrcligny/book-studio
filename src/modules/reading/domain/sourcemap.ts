// Rendered text ↔ Markdown source mapping.
// No dependencies: once types are stripped, this module runs as-is in the browser
// (the site serves it as assets/sourcemap.js for the annotation tool).

/** A run: `len` characters of the rendered block starting at `blockOffset` equal source[srcStart, srcStart+len). */
export type Run = [blockOffset: number, srcStart: number, len: number];

export interface SourceMapBlock {
  /** Block id, also present in the HTML as data-sid */
  sid: string;
  /** HTML tag of the block (p, h2, span, td, pre…) */
  tag: string;
  /** Extent of the block in the source (UTF-16) */
  start: number;
  end: number;
  /** Length of the block's textContent */
  length: number;
  runs: Run[];
}

export interface SourceMap {
  version: 1;
  /** Source file path, relative to the repository root (if known) */
  source?: string;
  /** Position unit: UTF-16 code units on the normalised source (LF, NFC) */
  unit: 'utf16';
  length: number;
  blocks: SourceMapBlock[];
}

/** Runs relative to a text node value: [valueOffset, srcStart, len]. */
export type ValueRun = [number, number, number];

/**
 * Aligns a text node value with the source range [start, end).
 * Tries a contiguous occurrence first (the common case, inline code, code blocks),
 * then a greedy alignment that skips Markdown marks in the source ("> ",
 * indentation, escapes) and value characters that have no source counterpart.
 */
export function alignText(value: string, source: string, start: number, end: number): ValueRun[] {
  if (!value) return [];
  const exact = source.indexOf(value, start);
  if (exact !== -1 && exact + value.length <= end) return [[0, exact, value.length]];
  const runs: ValueRun[] = [];
  let j = start;
  const WINDOW = 16;
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    let k = -1;
    for (let d = 0; d < WINDOW && j + d < end; d++) {
      if (source[j + d] === c) { k = j + d; break; }
    }
    if (k === -1) continue; // character with no source counterpart (decoded entity…)
    const last = runs[runs.length - 1];
    if (last && last[0] + last[2] === i && last[1] + last[2] === k) last[2]++;
    else runs.push([i, k, 1]);
    j = k + 1;
  }
  return runs;
}

/** Slices value runs between a and b (shifted to start at 0). */
export function sliceRuns(runs: ValueRun[], a: number, b: number): ValueRun[] {
  const out: ValueRun[] = [];
  for (const [v, s, l] of runs) {
    const lo = Math.max(v, a), hi = Math.min(v + l, b);
    if (lo < hi) out.push([lo - a, s + (lo - v), hi - lo]);
  }
  return out;
}

/** Source position (UTF-16) of an offset in a rendered block, or null when unmapped. */
export function blockOffsetToSource(block: SourceMapBlock, offset: number, bias: 'start' | 'end' = 'start'): number | null {
  for (const [b, s, l] of block.runs) {
    if (offset >= b && offset < b + l) return s + (offset - b);
    if (bias === 'end' && offset === b + l) return s + l;
  }
  // outside any run: fall back to the nearest run in the requested direction
  if (bias === 'start') {
    const next = block.runs.find(([b]) => b >= offset);
    return next ? next[1] : null;
  }
  const prev = [...block.runs].reverse().find(([b, , l]) => b + l <= offset);
  return prev ? prev[1] + prev[2] : null;
}

/**
 * Converts a rendered selection (block + offsets in the block's textContent) to a
 * source range, in UTF-16 units and in code points (the annotation SPEC §5.2
 * counts positions in code points).
 */
export function renderedRangeToSource(
  map: SourceMap,
  source: string,
  startSid: string, startOffset: number,
  endSid: string, endOffset: number,
): { start: number; end: number; startCp: number; endCp: number; exact: string } | null {
  const a = map.blocks.find((b) => b.sid === startSid);
  const z = map.blocks.find((b) => b.sid === endSid);
  if (!a || !z) return null;
  const start = blockOffsetToSource(a, startOffset, 'start');
  const end = blockOffsetToSource(z, endOffset, 'end');
  if (start == null || end == null || end < start) return null;
  return { start, end, startCp: utf16ToCodePoint(source, start), endCp: utf16ToCodePoint(source, end), exact: source.slice(start, end) };
}

/** Source range → list of (block, start, end) in the rendering, to highlight an existing annotation. */
export function sourceRangeToRendered(map: SourceMap, start: number, end: number): { sid: string; start: number; end: number }[] {
  const out: { sid: string; start: number; end: number }[] = [];
  for (const block of map.blocks) {
    if (block.end <= start || block.start >= end) continue;
    let lo = Infinity, hi = -Infinity;
    for (const [b, s, l] of block.runs) {
      const a = Math.max(s, start), z = Math.min(s + l, end);
      if (a < z) { lo = Math.min(lo, b + (a - s)); hi = Math.max(hi, b + (z - s)); }
    }
    if (lo < hi) out.push({ sid: block.sid, start: lo, end: hi });
  }
  return out;
}

/** UTF-16 index → code point index. */
export function utf16ToCodePoint(s: string, i: number): number {
  let cp = 0;
  for (let k = 0; k < i; k++) {
    const c = s.charCodeAt(k);
    if (c >= 0xd800 && c <= 0xdbff && k + 1 < i) k++;
    cp++;
  }
  return cp;
}

/** Code point index → UTF-16 index. */
export function codePointToUtf16(s: string, cp: number): number {
  let i = 0;
  for (let n = 0; n < cp && i < s.length; n++) {
    const c = s.charCodeAt(i);
    i += c >= 0xd800 && c <= 0xdbff ? 2 : 1;
  }
  return i;
}
