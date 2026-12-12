import DiffMatchPatch from 'diff-match-patch';
import { DEFAULT_THRESHOLDS, type Thresholds } from './thresholds.ts';
import {
  collapseWhitespace,
  cpLen,
  cpSlice,
  cps,
  dropOuterLine,
  headingPathAt,
  parseHeadings,
  pathOfHeading,
  shadow,
  similarity,
  takeContext,
  zoneRange,
} from './text.ts';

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

type Dmp = InstanceType<typeof DiffMatchPatch>;

function dmp(): Dmp {
  const Ctor = (DiffMatchPatch as unknown as { new (): Dmp }).prototype
    ? (DiffMatchPatch as unknown as { new (): Dmp })
    : (DiffMatchPatch as unknown as { diff_match_patch: { new (): Dmp } }).diff_match_patch;
  const inst = new Ctor();
  inst.Match_Threshold = 0.5;
  inst.Match_Distance = 10_000;
  return inst;
}

function contextMatches(text: string, index: number, exactLen: number, prefix: string, suffix: string): boolean {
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

function findLiteral(text: string, exact: string, prefix: string, suffix: string): number[] {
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

function refreshQuote(source: string, start: number, end: number, opts: Thresholds): Quote {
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

function candidateFrom(source: string, start: number, end: number, score: number, contextScore: number, opts: Thresholds): Candidate {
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

function headingSimilarity(a: string[] | undefined, b: string[]): number {
  if (!a?.length) return 0;
  return similarity(a.join('\n'), b.join('\n'));
}

interface Ranked {
  start: number;
  end: number;
  contextScore: number;
  headingScore: number;
  distance: number;
}

function disambiguate(text: string, hits: { start: number; end: number; contextScore: number }[], headingPath: string[] | undefined, hint: number | undefined, opts: Thresholds): { unique?: Ranked; ambiguous: boolean; ranked: Ranked[] } {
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

function mapHint(oldText: string, newText: string, position: Position | undefined): Position | undefined {
  if (!position) return undefined;
  const engine = dmp();
  const diffs = engine.diff_main(shadow(oldText), shadow(newText));
  engine.diff_cleanupSemantic(diffs);
  const start = engine.diff_xIndex(diffs, position.start);
  const end = engine.diff_xIndex(diffs, position.end);
  return { start, end: Math.max(end, start) };
}

function matchPositions(text: string, pattern: string): number[] {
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

function fuzzyCandidates(newText: string, exact: string, prefix: string, suffix: string, hint: Position | undefined, opts: Thresholds): Candidate[] {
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

function surroundingOf(oldText: string, oldStart: number, oldEnd: number, oldExact: string, newText: string, newStart: number, newEnd: number, newExact: string): 'changed' | 'unchanged' {
  const oldZone = zoneRange(oldText, oldStart, oldEnd);
  const newZone = zoneRange(newText, newStart, newEnd);
  const oldBody = cpSlice(oldText, oldZone.start, oldZone.end).replace(oldExact, '');
  const newBody = cpSlice(newText, newZone.start, newZone.end).replace(newExact, '');
  return collapseWhitespace(oldBody).text === collapseWhitespace(newBody).text ? 'unchanged' : 'changed';
}

function finishPassage(state: AnchorState, method: AnchorMethod, score: number, newText: string, start: number, end: number, old: PassageAnchor, opts: Thresholds, surrounding: 'changed' | 'unchanged', candidates?: Candidate[]): ReanchorResult {
  const quote = refreshQuote(newText, start, end, opts);
  const renamed = !!old.renamed;
  const needsTriage = state !== 'exact' || surrounding === 'changed';
  return {
    anchorState: state,
    method: renamed && method !== 'ambiguous' && method !== 'fuzzy' ? 'rename' : method,
    score,
    needsTriage,
    surrounding,
    quote,
    position: { start, end },
    headingPath: headingPathAt(newText, start),
    candidates,
  };
}

function reanchorPassage(input: PassageAnchor, opts: Thresholds): ReanchorResult {
  if (input.newText == null) {
    return { anchorState: 'orphaned', method: 'deleted', score: 0, needsTriage: true, surrounding: 'changed' };
  }
  const oldText = input.oldText;
  const newText = input.newText;
  if (oldText === newText && !input.renamed) {
    const start = input.position?.start ?? newText.indexOf(input.quote.exact);
    const end = start + cpLen(input.quote.exact);
    return finishPassage('exact', 'exact', 1, newText, start < 0 ? 0 : start, start < 0 ? 0 : end, input, opts, 'unchanged');
  }
  const hint = mapHint(oldText, newText, input.position);
  const oldStart = input.position?.start ?? Math.max(0, oldText.indexOf(input.quote.exact));
  const oldEnd = input.position?.end ?? oldStart + cpLen(input.quote.exact);

  const considerHits = (hits: number[], exact: string, methodIfUnique: AnchorMethod, score: number): ReanchorResult | null => {
    if (!hits.length) return null;
    const items = hits.map((start) => ({
      start,
      end: start + cpLen(exact),
      contextScore: 1,
    }));
    const ranked = disambiguate(newText, items, input.headingPath, hint?.start, opts);
    if (ranked.ambiguous) {
      const candidates = ranked.ranked.slice(0, 5).map((r) => candidateFrom(newText, r.start, r.end, score, r.contextScore, opts));
      const best = candidates[0];
      const surrounding = surroundingOf(oldText, oldStart, oldEnd, input.quote.exact, newText, best.start, best.end, best.exact);
      return {
        anchorState: 'drifted',
        method: 'ambiguous',
        score,
        needsTriage: true,
        surrounding,
        quote: { exact: best.exact, prefix: best.prefix, suffix: best.suffix },
        position: { start: best.start, end: best.end },
        headingPath: best.headingPath,
        candidates,
      };
    }
    const hit = ranked.unique!;
    const method = hits.length > 1 ? 'disambiguated' : methodIfUnique;
    const state: AnchorState = 'exact';
    const surrounding = surroundingOf(oldText, oldStart, oldEnd, input.quote.exact, newText, hit.start, hit.end, exact);
    return finishPassage(state, method, score, newText, hit.start, hit.end, input, opts, surrounding);
  };

  let prefix = input.quote.prefix;
  let suffix = input.quote.suffix;
  for (let fuzz = 0; fuzz <= opts.contextLines; fuzz++) {
    const found = considerHits(findLiteral(newText, input.quote.exact, prefix, suffix), input.quote.exact, 'exact', 1);
    if (found) return found;
    prefix = dropOuterLine(prefix, 'prefix');
    suffix = dropOuterLine(suffix, 'suffix');
  }

  const collapsedNew = collapseWhitespace(newText);
  const collapsedExact = collapseWhitespace(input.quote.exact).text;
  const collapsedPrefix = collapseWhitespace(input.quote.prefix).text.trim();
  const collapsedSuffix = collapseWhitespace(input.quote.suffix).text.trim();
  const edgeMatch = (have: string, want: string, side: 'before' | 'after') => {
    const h = have.trim();
    const w = want.trim();
    if (!w) return true;
    if (h === w) return true;
    return side === 'before' ? w.endsWith(h) || h.endsWith(w) : w.startsWith(h) || h.startsWith(w);
  };
  // Search the collapsed text. A hit is exact when the collapsed context still agrees.
  const wsHits: number[] = [];
  const needle = cps(collapsedExact);
  const hay = cps(collapsedNew.text);
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    for (let k = 0; k < needle.length; k++) if (hay[i + k] !== needle[k]) continue outer;
    const before = hay.slice(Math.max(0, i - cps(collapsedPrefix).length - 1), i).join('');
    const after = hay.slice(i + needle.length, i + needle.length + cps(collapsedSuffix).length + 1).join('');
    if (!edgeMatch(before, collapsedPrefix, 'before')) continue;
    if (!edgeMatch(after, collapsedSuffix, 'after')) continue;
    wsHits.push(collapsedNew.map[i]);
  }
  if (wsHits.length) {
    const items = wsHits.map((start) => {
      // Recover the raw end from the collapsed map.
      const collapsedAt = collapsedNew.map.indexOf(start);
      // map may point at the start of a whitespace run; find the collapsed index whose map is start.
      let cs = collapsedNew.map.findIndex((m) => m === start);
      if (cs < 0) cs = collapsedAt;
      const ce = cs + cps(collapsedExact).length;
      const end = ce < collapsedNew.map.length ? collapsedNew.map[ce] : cpLen(newText);
      return { start, end, contextScore: 1 };
    });
    const ranked = disambiguate(newText, items, input.headingPath, hint?.start, opts);
    if (ranked.ambiguous) {
      const candidates = ranked.ranked.slice(0, 5).map((r) => candidateFrom(newText, r.start, r.end, 1, 1, opts));
      const best = candidates[0];
      return {
        anchorState: 'drifted',
        method: 'ambiguous',
        score: 1,
        needsTriage: true,
        surrounding: surroundingOf(oldText, oldStart, oldEnd, input.quote.exact, newText, best.start, best.end, best.exact),
        quote: { exact: best.exact, prefix: best.prefix, suffix: best.suffix },
        position: { start: best.start, end: best.end },
        headingPath: best.headingPath,
        candidates,
      };
    }
    const hit = ranked.unique!;
    const exact = cpSlice(newText, hit.start, hit.end);
    const surrounding = surroundingOf(oldText, oldStart, oldEnd, input.quote.exact, newText, hit.start, hit.end, exact);
    return finishPassage('exact', wsHits.length > 1 ? 'disambiguated' : 'whitespace', 1, newText, hit.start, hit.end, input, opts, surrounding);
  }

  const fuzzy = fuzzyCandidates(newText, input.quote.exact, input.quote.prefix, input.quote.suffix, hint, opts);
  fuzzy.sort((a, b) => b.score - a.score);
  const best = fuzzy[0];
  const second = fuzzy[1]?.score ?? 0;
  if (best && best.score >= opts.fuzzyAccept && best.score - second >= opts.ambiguityDelta) {
    const surrounding = surroundingOf(oldText, oldStart, oldEnd, input.quote.exact, newText, best.start, best.end, best.exact);
    return finishPassage('drifted', 'fuzzy', best.score, newText, best.start, best.end, input, opts, surrounding);
  }
  if (best && best.score >= opts.fuzzyAccept) {
    const candidates = fuzzy.filter((c) => best.score - c.score < opts.ambiguityDelta).slice(0, 5);
    const surrounding = surroundingOf(oldText, oldStart, oldEnd, input.quote.exact, newText, best.start, best.end, best.exact);
    return {
      anchorState: 'drifted',
      method: 'ambiguous',
      score: best.score,
      needsTriage: true,
      surrounding,
      quote: { exact: best.exact, prefix: best.prefix, suffix: best.suffix },
      position: { start: best.start, end: best.end },
      headingPath: best.headingPath,
      candidates,
    };
  }
  return { anchorState: 'orphaned', method: input.renamed ? 'rename' : 'deleted', score: best?.score ?? 0, needsTriage: true, surrounding: 'changed' };
}

function reanchorSection(input: SectionAnchor, opts: Thresholds): ReanchorResult {
  if (input.newText == null) {
    return { anchorState: 'orphaned', method: 'deleted', score: 0, needsTriage: true, surrounding: 'changed' };
  }
  const oldHeadings = parseHeadings(input.oldText);
  const newHeadings = parseHeadings(input.newText);
  let oldLevel: number | null = null;
  for (let i = 0; i < oldHeadings.length; i++) {
    const path = pathOfHeading(oldHeadings, i);
    if (path.length === input.headingPath.length && path.every((t, k) => t === input.headingPath[k])) {
      oldLevel = oldHeadings[i].level;
      break;
    }
  }
  const parent = input.headingPath.slice(0, -1);
  const last = input.headingPath[input.headingPath.length - 1] ?? '';
  let exactHit: { path: string[]; level: number } | null = null;
  let fuzzyHit: { path: string[]; score: number; level: number } | null = null;
  for (let i = 0; i < newHeadings.length; i++) {
    const path = pathOfHeading(newHeadings, i);
    if (parent.length && (path.length < parent.length || !parent.every((t, k) => path[k] === t))) continue;
    if (oldLevel != null && newHeadings[i].level !== oldLevel) continue;
    const title = path[path.length - 1] ?? '';
    if (path.length === input.headingPath.length && title === last && parent.every((t, k) => path[k] === t)) {
      exactHit = { path, level: newHeadings[i].level };
      break;
    }
    const score = similarity(last, title);
    if (score >= opts.fuzzyAccept && (!fuzzyHit || score > fuzzyHit.score)) fuzzyHit = { path, score, level: newHeadings[i].level };
  }
  const oldZone = sectionZone(input.oldText, input.headingPath);
  const bodyChanged = (path: string[]) => {
    const neu = sectionZone(input.newText!, path);
    if (!oldZone || !neu) return true;
    return collapseWhitespace(cpSlice(input.oldText, oldZone.start, oldZone.end)).text !== collapseWhitespace(cpSlice(input.newText!, neu.start, neu.end)).text;
  };
  if (exactHit) {
    return {
      anchorState: 'exact',
      method: input.renamed ? 'rename' : 'exact',
      score: 1,
      needsTriage: !!input.renamed,
      surrounding: bodyChanged(exactHit.path) ? 'changed' : 'unchanged',
      headingPath: exactHit.path,
    };
  }
  if (fuzzyHit) {
    return {
      anchorState: 'drifted',
      method: input.renamed ? 'rename' : 'fuzzy',
      score: fuzzyHit.score,
      needsTriage: true,
      surrounding: bodyChanged(fuzzyHit.path) ? 'changed' : 'unchanged',
      headingPath: fuzzyHit.path,
    };
  }
  return { anchorState: 'orphaned', method: input.renamed ? 'rename' : 'deleted', score: 0, needsTriage: true, surrounding: 'changed' };
}

function sectionZone(source: string, headingPath: string[]): { start: number; end: number } | null {
  const headings = parseHeadings(source);
  for (let i = 0; i < headings.length; i++) {
    const path = pathOfHeading(headings, i);
    if (path.length === headingPath.length && path.every((t, k) => t === headingPath[k])) {
      let end = cpLen(source);
      for (let j = i + 1; j < headings.length; j++) {
        if (headings[j].level <= headings[i].level) {
          end = headings[j].start;
          break;
        }
      }
      return { start: headings[i].start, end };
    }
  }
  return null;
}

function firstH1(source: string): string | null {
  return parseHeadings(source).find((h) => h.level === 1)?.text ?? null;
}

function reanchorChapter(input: ChapterAnchor): ReanchorResult {
  if (input.newText == null) {
    return { anchorState: 'orphaned', method: 'deleted', score: 0, needsTriage: true, surrounding: 'changed' };
  }
  const oldH1 = firstH1(input.oldText);
  const newH1 = firstH1(input.newText);
  const h1Changed = oldH1 !== newH1;
  const titleChanged = (input.oldTitle ?? null) !== (input.newTitle ?? null) && input.oldTitle != null && input.newTitle != null;
  const bodyChanged = collapseWhitespace(input.oldText).text !== collapseWhitespace(input.newText).text;
  return {
    anchorState: 'exact',
    method: input.renamed ? 'rename' : 'exact',
    score: 1,
    needsTriage: !!input.renamed || h1Changed || titleChanged,
    surrounding: bodyChanged ? 'changed' : 'unchanged',
    headingPath: newH1 ? [newH1] : undefined,
  };
}

function reanchorBook(input: BookAnchor): ReanchorResult {
  if (input.deleted) {
    return { anchorState: 'orphaned', method: 'deleted', score: 0, needsTriage: true, surrounding: 'changed' };
  }
  const titleChanged = (input.oldTitle ?? null) !== (input.newTitle ?? null) && input.oldTitle != null && input.newTitle != null;
  return {
    anchorState: 'exact',
    method: input.renamed ? 'rename' : 'exact',
    score: 1,
    needsTriage: !!input.renamed || titleChanged,
    surrounding: 'unchanged',
  };
}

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
