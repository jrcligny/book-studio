/** Chapter and book anchors: they follow the file, not a quote. */
import { collapseWhitespace, parseHeadings } from '../text.ts';
import type { BookAnchor, ChapterAnchor, ReanchorResult } from './types.ts';

export function firstH1(source: string): string | null {
  return parseHeadings(source).find((h) => h.level === 1)?.text ?? null;
}

export function reanchorChapter(input: ChapterAnchor): ReanchorResult {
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

export function reanchorBook(input: BookAnchor): ReanchorResult {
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
