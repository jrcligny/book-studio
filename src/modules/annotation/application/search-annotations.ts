import type { Projection } from '../domain/projection.ts';
import type { AnnotationRepository } from './ports.ts';

export async function searchAnnotations(repo: AnnotationRepository, query: string): Promise<Projection[]> {
  const items: Projection[] = [];
  for (const id of await repo.searchIds(query)) {
    const ann = await repo.get(id);
    if (ann) items.push(ann);
  }
  return items;
}
