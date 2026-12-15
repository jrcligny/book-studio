// Public API of the reader.
export { render, DEFAULT_CALLOUTS } from './render.ts';
export type { RenderOptions, RenderResult, Heading, CrossrefQuery, CrossrefType } from './render.ts';
export {
  alignText, blockOffsetToSource, renderedRangeToSource, sourceRangeToRendered, utf16ToCodePoint, codePointToUtf16,
} from './sourcemap.ts';
export type { SourceMap, SourceMapBlock, Run } from './sourcemap.ts';
export { normalizeSource, slug } from './text.ts';
export { listBooks, loadBook, loadReaderConfig, bookFromReadme, chaptersOf, classify } from './books.ts';
export { getCategories, resolveCategories, loadBaseCategories, loadBookCategories, PROTECTED_CATEGORIES } from './categories.ts';
export type * from './types.ts';
