import type { AnnotationRepository } from './ports.ts';

export async function annotationThread(repo: AnnotationRepository, id: string) {
  const annotation = await repo.get(id);
  if (!annotation) return null;
  return { annotation, events: await repo.events(id) };
}
