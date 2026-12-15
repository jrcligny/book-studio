import type { AnnotationRepository, HistorySource } from './ports.ts';

export async function repoStatus(
  repo: AnnotationRepository,
  history: HistorySource,
  identity: { owner: string; name: string; branch: string },
) {
  const row = await repo.ensureRepo();
  const state = await repo.state(row.id);
  let tip: string | null = null;
  let error: string | null = null;
  try {
    tip = history.tip();
  } catch (err) {
    error = (err as Error).message;
  }
  return {
    repo: `${identity.owner}/${identity.name}`,
    default_branch: identity.branch,
    processed_sha: state.processedSha,
    tip,
    behind: Boolean(tip && state.processedSha && tip !== state.processedSha),
    category_alert: state.categoryAlert,
    error,
  };
}
