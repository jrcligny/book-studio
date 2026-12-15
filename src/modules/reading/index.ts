// Public API of the reading module. Pure: no file access.
// File loaders are in ./server.ts; page scripts use ./browser.ts.
export { render, DEFAULT_CALLOUTS } from './domain/render/index.ts';
export type { RenderOptions, RenderResult, Heading, CrossrefQuery, CrossrefType } from './domain/render/index.ts';
export {
  alignText, blockOffsetToSource, renderedRangeToSource, sourceRangeToRendered, utf16ToCodePoint, codePointToUtf16,
} from './domain/sourcemap.ts';
export type { SourceMap, SourceMapBlock, Run } from './domain/sourcemap.ts';
export { normalizeSource, slug } from './domain/text.ts';
export { chaptersOf, classify, normalizeBook, parseReadme, readerConfigFrom } from './domain/book.ts';
export type { BookEntry } from './domain/book.ts';
export { resolveCategories, PROTECTED_CATEGORIES } from './domain/categories.ts';
export type { BookCategories } from './domain/categories.ts';
export type * from './domain/types.ts';
