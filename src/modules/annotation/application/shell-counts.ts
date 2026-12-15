import type { AnnotationRepository } from './ports.ts';

export function shellCounts(repo: AnnotationRepository) {
  return repo.counts();
}
