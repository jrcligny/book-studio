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

export function thresholdsFromEnv(env: NodeJS.ProcessEnv = process.env): Thresholds {
  const num = (key: string, fallback: number) => {
    const raw = env[key];
    if (raw == null || raw === '') return fallback;
    const n = Number(raw);
    if (!Number.isFinite(n)) throw new Error(`${key} must be a number, got ${raw}`);
    return n;
  };
  return {
    contextLines: num('ANNOT_CONTEXT_LINES', DEFAULT_THRESHOLDS.contextLines),
    contextMin: num('ANNOT_CONTEXT_MIN', DEFAULT_THRESHOLDS.contextMin),
    contextMax: num('ANNOT_CONTEXT_MAX', DEFAULT_THRESHOLDS.contextMax),
    fuzzyAccept: num('ANNOT_FUZZY_ACCEPT', DEFAULT_THRESHOLDS.fuzzyAccept),
    ambiguityDelta: num('ANNOT_AMBIGUITY_DELTA', DEFAULT_THRESHOLDS.ambiguityDelta),
    searchWindow: num('ANNOT_SEARCH_WINDOW', DEFAULT_THRESHOLDS.searchWindow),
    wQuote: num('ANNOT_W_QUOTE', DEFAULT_THRESHOLDS.wQuote),
    wContext: num('ANNOT_W_CONTEXT', DEFAULT_THRESHOLDS.wContext),
    renameSimilarity: num('ANNOT_RENAME_SIMILARITY', DEFAULT_THRESHOLDS.renameSimilarity),
  };
}
