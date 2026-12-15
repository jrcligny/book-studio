import type { Projection } from '../domain/projection.ts';

export interface FileAtRev {
  show(sha: string, path: string): string | null;
}

export function shouldSkipTriage(
  git: FileAtRev,
  oldSource: string,
  newSource: string,
  ann: Projection,
  batches: Map<string, { annotation_ids: string[]; source: string }>,
  commits: { sha: string; message: string }[],
): boolean {
  if (ann.status !== 'in_progress') return false;
  const changed = commits.filter((commit) => {
    const parent = `${commit.sha}~1`;
    return git.show(parent, oldSource) !== git.show(commit.sha, newSource) || git.show(parent, newSource) !== git.show(commit.sha, newSource);
  });
  if (!changed.length) return false;
  for (const commit of changed) {
    const batch = /Annotation-Batch:\s*(\S+)/.exec(commit.message)?.[1];
    const ids = /Annotation-Ids:\s*(\S+)/.exec(commit.message)?.[1]?.split(',').filter(Boolean) ?? [];
    if (!batch || !batches.has(batch)) return false;
    const row = batches.get(batch)!;
    if (!row.annotation_ids.includes(ann.annotationId)) return false;
    if (!ids.includes(ann.annotationId)) return false;
  }
  return true;
}
