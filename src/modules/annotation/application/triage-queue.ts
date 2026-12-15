import type { Projection } from '../domain/projection.ts';
import type { AnnotationRepository, BooksSource, StoredEvent } from './ports.ts';
import { quoteOf } from './zone.ts';

export interface TriageItem {
  annotation: Projection;
  original: string | null;
  proposed: string | null;
  missing: boolean;
}

export async function triageQueue(repo: AnnotationRepository, books: BooksSource, tip: string | null): Promise<TriageItem[]> {
  const items: TriageItem[] = [];
  for (const id of await repo.openTriageIds()) {
    const ann = await repo.get(id);
    if (!ann) continue;
    items.push(await triageItem(repo, books, ann, tip));
  }
  return items;
}

async function triageItem(repo: AnnotationRepository, books: BooksSource, ann: Projection, tip: string | null): Promise<TriageItem> {
  const events = await repo.events(ann.annotationId);
  const proposed = quoteOf(ann)?.exact ?? null;
  const current = await currentText(books, ann, tip);
  return {
    annotation: ann,
    original: createdExact(events),
    proposed,
    missing: !current.includes(proposed ?? '\u0000') && ann.anchorState === 'orphaned',
  };
}

function createdExact(events: StoredEvent[]): string | null {
  const created = events.find((event) => event.payload.type === 'created');
  const target = created?.payload.target as { selector?: { quote?: { exact?: string } } } | undefined;
  return target?.selector?.quote?.exact ?? null;
}

async function currentText(books: BooksSource, ann: Projection, tip: string | null): Promise<string> {
  if (!ann.source || !tip) return '';
  try {
    return books.read(tip, ann.source);
  } catch {
    return '';
  }
}
