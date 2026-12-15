import type { AnnotationRepository } from './ports.ts';

export function getAnnotation(repo: AnnotationRepository, id: string) {
  return repo.get(id);
}
