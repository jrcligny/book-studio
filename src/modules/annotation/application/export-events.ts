import type { AnnotationRepository, ListQuery } from './ports.ts';

export async function exportEvents(repo: AnnotationRepository, filter: ListQuery) {
  const row = await repo.ensureRepo();
  return repo.exportEvents({ ...filter, repoId: row.id });
}
