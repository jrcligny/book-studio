// Shared text utilities: normalisation, slugs, Roman numerals.
import GithubSlugger, { slug as githubSlug } from 'github-slugger';

export { normalizeSource } from '@book-studio/anchoring';

/** GitHub-compatible slug (no de-duplication). */
export function slug(text: string): string {
  return githubSlug(text);
}

export { GithubSlugger };

const FUNCTION_WORDS = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'à', 'au', 'aux', 'en', 'par', 'pour', 'et', 'ou', 'sur', 'sans', 'avec', 'un', 'une']);

const ROMAN: Record<string, number> = { I: 1, V: 5, X: 10, L: 50 };
export function romanToInt(r: string): number {
  let n = 0;
  for (let i = 0; i < r.length; i++) {
    const v = ROMAN[r[i]], w = ROMAN[r[i + 1]] ?? 0;
    n += v < w ? -v : v;
  }
  return n;
}
