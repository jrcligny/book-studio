/** Literal and fuzzy candidate search, ranking, and quote refresh, shared by the passage anchors. */
import DiffMatchPatch from 'diff-match-patch';
import type { Thresholds } from '../thresholds.ts';
import { collapseWhitespace, cpLen, cpSlice, cps, headingPathAt, shadow, similarity, takeContext, zoneRange } from '../text.ts';
import type { Candidate, Position, Quote } from './types.ts';

export type Dmp = InstanceType<typeof DiffMatchPatch>;

export function dmp(): Dmp {
  const Ctor = (DiffMatchPatch as unknown as { new (): Dmp }).prototype
    ? (DiffMatchPatch as unknown as { new (): Dmp })
    : (DiffMatchPatch as unknown as { diff_match_patch: { new (): Dmp } }).diff_match_patch;
  const inst = new Ctor();
  inst.Match_Threshold = 0.5;
  inst.Match_Distance = 10_000;
  return inst;
}

export function contextMatches(text: string, index: number, exactLen: number, prefix: string, suffix: string): boolean {
  // The stored prefix and suffix are already shorter when the quote was captured
  // at the edge of the file (SPEC §5.1). A candidate must contain them in full:
  // a long stored context does not match a later copy that only shares its edge.
  const preLen = cpLen(prefix);
  const sufLen = cpLen(suffix);
  if (index < preLen) return false;
  if (cpSlice(text, index - preLen, index) !== prefix) return false;
  const after = index + exactLen;
  if (after + sufLen > cpLen(text)) return false;
  return cpSlice(text, after, after + sufLen) === suffix;
}

export function findLiteral(text: string, exact: string, prefix: string, suffix: string): number[] {
  if (!exact) return [];
  const hits: number[] = [];
  const chars = cps(text);
  const needle = cps(exact);
  const n = needle.length;
  outer: for (let i = 0; i + n <= chars.length; i++) {
    for (let k = 0; k < n; k++) if (chars[i + k] !== needle[k]) continue outer;
    if (contextMatches(text, i, n, prefix, suffix)) hits.push(i);
  }
  return hits;
}

export function refreshQuote(source: string, start: number, end: number, opts: Thresholds): Quote {
  let prefix = takeContext(source, start, end, 'prefix', opts);
  let suffix = takeContext(source, start, end, 'suffix', opts);
  const exact = cpSlice(source, start, end);
  // Lengthen until the hunk is unique or the cap is hit (SPEC §5.1, §9.4).
  let guard = 0;
  while (findLiteral(source, exact, prefix, suffix).length > 1 && guard++ < 8) {
    const longerPre = takeContext(source, start, end, 'prefix', { ...opts, contextLines: opts.contextLines + guard + 3, contextMin: opts.contextMax });
    const longerSuf = takeContext(source, start, end, 'suffix', { ...opts, contextLines: opts.contextLines + guard + 3, contextMin: opts.contextMax });
    if (longerPre === prefix && longerSuf === suffix) break;
    prefix = longerPre;
    suffix = longerSuf;
    if (cpLen(prefix) >= opts.contextMax && cpLen(suffix) >= opts.contextMax) break;
  }
  return { exact, prefix, suffix };
}

export function candidateFrom(source: string, start: number, end: number, score: number, contextScore: number, opts: Thresholds): Candidate {
  const quote = refreshQuote(source, start, end, opts);
  return {
    start,
    end,
    exact: quote.exact,
    prefix: quote.prefix,
    suffix: quote.suffix,
    headingPath: headingPathAt(source, start),
    score,
    contextScore,
  };
}

export function headingSimilarity(a: string[] | undefined, b: string[]): number {
  if (!a?.length) return 0;
  return similarity(a.join('\n'), b.join('\n'));
}

export interface Ranked {
  start: number;
  end: number;
  contextScore: number;
  headingScore: number;
  distance: number;
}

export function disambiguate(text: string, hits: { start: number; end: number; contextScore: number }[], headingPath: string[] | undefined, hint: number | undefined, opts: Thresholds): { unique?: Ranked; ambiguous: boolean; ranked: Ranked[] } {
  let ranked: Ranked[] = hits.map((h) => ({
    ...h,
    headingScore: headingSimilarity(headingPath, headingPathAt(text, h.start)),
    distance: hint == null ? 0 : Math.abs(h.start - hint),
  }));
  ranked.sort((a, b) => b.contextScore - a.contextScore || b.headingScore - a.headingScore || a.distance - b.distance || a.start - b.start);
  if (ranked.length === 1) return { unique: ranked[0], ambiguous: false, ranked };
  const best = ranked[0];
  const second = ranked[1];
  const sameContext = Math.abs(best.contextScore - second.contextScore) < 1e-9;
  const sameHeading = Math.abs(best.headingScore - second.headingScore) < 1e-9;
  const sameDistance = hint == null || best.distance === second.distance;
  if (sameContext && sameHeading && sameDistance) return { ambiguous: true, ranked };
  // A stored position only breaks a remaining tie (SPEC §9.4). Heading does too.
  if (!sameContext || !sameHeading || !sameDistance) return { unique: best, ambiguous: false, ranked };
  return { ambiguous: true, ranked };
}

export function mapHint(oldText: string, newText: string, position: Position | undefined): Position | undefined {
  if (!position) return undefined;
  const engine = dmp();
  const diffs = engine.diff_main(shadow(oldText), shadow(newText));
  engine.diff_cleanupSemantic(diffs);
  const start = engine.diff_xIndex(diffs, position.start);
  const end = engine.diff_xIndex(diffs, position.end);
  return { start, end: Math.max(end, start) };
}

export function matchPositions(text: string, pattern: string): number[] {
  if (!pattern) return [];
  const engine = dmp();
  const chars = shadow(text).split('');
  const found: number[] = [];
  for (let guard = 0; guard < 16; guard++) {
    const loc = found.length ? found[found.length - 1] + Math.max(1, cpLen(pattern)) : 0;
    const idx = engine.match_main(chars.join(''), shadow(pattern), Math.min(loc, chars.length));
    if (idx < 0 || found.includes(idx)) break;
    found.push(idx);
    for (let k = idx; k < idx + cpLen(pattern) && k < chars.length; k++) chars[k] = '\u0000';
  }
  // Literal hits of a short distinctive slice, so an exact copy is never missed.
  const slice = cpSlice(pattern, 0, Math.min(12, cpLen(pattern)));
  let from = 0;
  while (from < cpLen(text)) {
    const at = text.indexOf(slice, from);
    if (at < 0) break;
    // indexOf is UTF-16. Books are BMP; convert when they are not.
    const cpAt = Array.from(text.slice(0, at)).length;
    if (!found.includes(cpAt)) found.push(cpAt);
    from = at + slice.length;
  }
  return found;
}

export function fuzzyCandidates(newText: string, exact: string, prefix: string, suffix: string, hint: Position | undefined, opts: Thresholds): Candidate[] {
  const head = cpSlice(exact, 0, Math.min(32, cpLen(exact)));
  const tail = cpSlice(exact, Math.max(0, cpLen(exact) - 32));
  const starts = new Set(matchPositions(newText, head));
  const ends = new Set(matchPositions(newText, tail).map((i) => i + cpLen(tail)));
  if (hint) {
    starts.add(hint.start);
    ends.add(hint.end);
  }
  const lo = Math.ceil(cpLen(exact) * 0.5);
  const hi = Math.floor(cpLen(exact) * 2);
  const raw: { start: number; end: number; score: number; contextScore: number }[] = [];
  const window = hint
    ? { from: Math.max(0, hint.start - opts.searchWindow), to: hint.end + opts.searchWindow }
    : null;
  const consider = (start: number, end: number) => {
    if (end <= start) return;
    const len = end - start;
    if (len < lo || len > hi) return;
    const quote = cpSlice(newText, start, end);
    const before = cpSlice(newText, Math.max(0, start - cpLen(prefix)), start);
    const after = cpSlice(newText, end, end + cpLen(suffix));
    const contextScore = (similarity(prefix, before) + similarity(suffix, after)) / 2;
    const score = opts.wQuote * similarity(exact, quote) + opts.wContext * contextScore;
    raw.push({ start, end, score, contextScore });
  };
  for (const s of starts) {
    const near = [...ends].filter((e) => e > s && e - s >= lo && e - s <= hi).sort((a, b) => Math.abs(a - s - cpLen(exact)) - Math.abs(b - s - cpLen(exact)));
    for (const e of near.slice(0, 3)) consider(s, e);
  }
  raw.sort((a, b) => b.score - a.score);
  const inWindow = window ? raw.filter((c) => c.end >= window.from && c.start <= window.to && c.score >= opts.fuzzyAccept) : [];
  const pool = inWindow.length ? inWindow : raw;
  const seen = new Set<string>();
  const out: Candidate[] = [];
  for (const c of pool) {
    const key = `${c.start}:${c.end}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(candidateFrom(newText, c.start, c.end, c.score, c.contextScore, opts));
    if (out.length >= 8) break;
  }
  return out;
}

export function surroundingOf(oldText: string, oldStart: number, oldEnd: number, oldExact: string, newText: string, newStart: number, newEnd: number, newExact: string): 'changed' | 'unchanged' {
  const oldZone = zoneRange(oldText, oldStart, oldEnd);
  const newZone = zoneRange(newText, newStart, newEnd);
  const oldBody = cpSlice(oldText, oldZone.start, oldZone.end).replace(oldExact, '');
  const newBody = cpSlice(newText, newZone.start, newZone.end).replace(newExact, '');
  return collapseWhitespace(oldBody).text === collapseWhitespace(newBody).text ? 'unchanged' : 'changed';
}
