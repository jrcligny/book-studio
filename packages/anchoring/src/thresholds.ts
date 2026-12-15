/** Starting values from annotation SPEC §5.1 and §9.2. All of them are configuration. */
export interface Thresholds {
  contextLines: number;
  contextMin: number;
  contextMax: number;
  fuzzyAccept: number;
  ambiguityDelta: number;
  searchWindow: number;
  wQuote: number;
  wContext: number;
  renameSimilarity: number;
}

export const DEFAULT_THRESHOLDS: Thresholds = {
  contextLines: 3,
  contextMin: 32,
  contextMax: 200,
  fuzzyAccept: 0.75,
  ambiguityDelta: 0.05,
  searchWindow: 2000,
  wQuote: 0.7,
  wContext: 0.3,
  renameSimilarity: 50,
};
