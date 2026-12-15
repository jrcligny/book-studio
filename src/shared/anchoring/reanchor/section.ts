/** Re-anchoring a section by its heading path. */
import type { Thresholds } from '../thresholds.ts';
import { collapseWhitespace, cpLen, cpSlice, parseHeadings, pathOfHeading, similarity } from '../text.ts';
import type { ReanchorResult, SectionAnchor } from './types.ts';

export function reanchorSection(input: SectionAnchor, opts: Thresholds): ReanchorResult {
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

export function sectionZone(source: string, headingPath: string[]): { start: number; end: number } | null {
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
