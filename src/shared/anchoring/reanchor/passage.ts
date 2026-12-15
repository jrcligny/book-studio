/** Re-anchoring a passage: literal match, then context, then fuzzy search. */
import type { Thresholds } from '../thresholds.ts';
import { collapseWhitespace, cpLen, cpSlice, cps, dropOuterLine, headingPathAt } from '../text.ts';
import { candidateFrom, disambiguate, findLiteral, fuzzyCandidates, mapHint, refreshQuote, surroundingOf } from './candidates.ts';
import type { AnchorMethod, AnchorState, Candidate, PassageAnchor, ReanchorResult } from './types.ts';

export function finishPassage(state: AnchorState, method: AnchorMethod, score: number, newText: string, start: number, end: number, old: PassageAnchor, opts: Thresholds, surrounding: 'changed' | 'unchanged', candidates?: Candidate[]): ReanchorResult {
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

export function reanchorPassage(input: PassageAnchor, opts: Thresholds): ReanchorResult {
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
