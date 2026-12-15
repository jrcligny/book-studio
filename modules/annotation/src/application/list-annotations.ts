import type { AnnotationRepository, ListQuery } from './ports.ts';

export async function listAnnotations(repo: AnnotationRepository, filter: ListQuery) {
  const row = await repo.ensureRepo();
  return repo.list({ ...filter, repoId: row.id });
}
