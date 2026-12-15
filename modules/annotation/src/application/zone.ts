import { cpLen, sectionRange, zoneRange, type Quote } from '@book-studio/anchoring';
import type { Projection } from '../domain/projection.ts';

export function quoteOf(annotation: Projection): Quote | null {
  const selector = annotation.target?.selector as { quote?: Quote } | undefined;
  return selector?.quote ?? null;
}

export function zoneOfText(annotation: Projection, text: string): { start: number; end: number } | null {
  if (annotation.scope === 'chapter') return { start: 0, end: cpLen(text) };
  if (annotation.scope === 'section') {
    const path = annotation.target?.heading_path as string[] | undefined;
    return path ? sectionRange(text, path) : null;
  }
  const quote = quoteOf(annotation);
  if (!quote) return null;
  const at = text.indexOf(quote.exact);
  if (at < 0) return zoneRange(text, 0, Math.min(cpLen(text), 1));
  const start = Array.from(text.slice(0, at)).length;
  return zoneRange(text, start, start + cpLen(quote.exact));
}

export function zonesTouch(a: { start: number; end: number } | null, b: { start: number; end: number } | null): boolean {
  if (!a || !b) return false;
  return a.start <= b.end + 2 && b.start <= a.end + 2;
}
