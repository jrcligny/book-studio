import type { AnnotationRepository } from './ports.ts';

export async function listOpenTriage(repo: AnnotationRepository) {
  const row = await repo.ensureRepo();
  return repo.openTriage(row.id);
}
