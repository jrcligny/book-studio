// Browser API of the reading module: source-map helpers only, so page scripts stay small.
export {
  alignText, blockOffsetToSource, renderedRangeToSource, sourceRangeToRendered, utf16ToCodePoint, codePointToUtf16,
} from './domain/sourcemap.ts';
export type { SourceMap, SourceMapBlock, Run } from './domain/sourcemap.ts';
