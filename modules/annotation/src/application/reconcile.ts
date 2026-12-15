import { reanchor, type Quote, type ReanchorInput, type ReanchorResult, type Thresholds } from '@book-studio/anchoring';
import type { Principal } from '../domain/principal.ts';
import type { Projection } from '../domain/projection.ts';
import { Conflict } from '../domain/errors.ts';
import { authorize } from './authorize.ts';
import type { AnnotationRepository, Clock, HistorySource, IdGenerator } from './ports.ts';
import { shouldSkipTriage } from './triage-skip.ts';
import { envelope } from './write-support.ts';

export interface ReconcileBody {
  repo?: string;
  default_branch?: string;
  before?: string;
  after?: string;
  merge_sha?: string;
  pr?: number;
  pr_url?: string;
  merged_by?: string;
  pull_requests?: { number: number; url?: string; merge_sha: string; merged_by?: string }[];
}

export async function reconcile(
  repo: AnnotationRepository,
  history: HistorySource,
  ids: IdGenerator,
  clock: Clock,
  principal: Principal,
  body: ReconcileBody,
  thresholds: Thresholds,
) {
  authorize(principal, 'reconcile');
  const row = await repo.ensureRepo();
  if (!(await repo.tryLock(row.id))) throw new Conflict('a reconcile is already running');
  const tip = history.moveToTip();
  const state = await repo.stateForUpdate(row.id);
  const merged = await recordPullRequests(repo, history, row.id, body);
  if (!state.processedSha) {
    await repo.markProcessed(row.id, tip);
    return { processed_sha: tip, tip, first: true, reanchored: 0, merged_pull_requests: merged, category_alert: null };
  }
  if (state.processedSha === tip) {
    return { processed_sha: state.processedSha, tip, first: false, reanchored: 0, merged_pull_requests: merged, category_alert: state.categoryAlert };
  }
  if (!history.isAncestor(state.processedSha)) {
    throw new Conflict('processed SHA is not an ancestor of the default-branch tip');
  }
  const reanchored = await reanchorOpen(repo, history, ids, clock, principal, row.id, state.processedSha, tip, thresholds);
  const alert = await categoryAlerts(repo, history, row.id, tip);
  await repo.finish(row.id, tip, alert);
  return { processed_sha: tip, tip, first: false, reanchored, merged_pull_requests: merged, category_alert: alert };
}

async function reanchorOpen(
  repo: AnnotationRepository,
  history: HistorySource,
  ids: IdGenerator,
  clock: Clock,
  principal: Principal,
  repoId: number,
  processed: string,
  tip: string,
  thresholds: Thresholds,
) {
  const batches = await repo.openBatches(repoId);
  const batchById = new Map(batches.map((row) => [row.batchId, { annotation_ids: row.annotationIds, source: row.source }]));
  const commits = history.log(processed, tip);
  let reanchored = 0;
  const seen = new Set<string>();
  for (const ann of await repo.openAnnotations(repoId)) {
    if (seen.has(ann.annotationId)) continue;
    seen.add(ann.annotationId);
    if (await reanchorOne(repo, history, ids, clock, principal, repoId, ann, processed, tip, thresholds, batchById, commits)) reanchored += 1;
  }
  return reanchored;
}

async function reanchorOne(
  repo: AnnotationRepository,
  history: HistorySource,
  ids: IdGenerator,
  clock: Clock,
  principal: Principal,
  repoId: number,
  ann: Projection,
  processed: string,
  tip: string,
  thresholds: Thresholds,
  batchById: Map<string, { annotation_ids: string[]; source: string }>,
  commits: { sha: string; message: string }[],
) {
  const bookFile = `${ann.book}/book.yml`;
  const rename = ann.source ? renamedTo(history, processed, tip, ann.source) : null;
  const source = rename ?? ann.source;
  const before = ann.source ? history.show(processed, ann.source) : '';
  const after = source ? history.show(tip, source) : null;
  const fileChanged = before !== after || Boolean(rename);
  const oldTitle = history.title(history.tree(processed), ann.book) ?? ann.book;
  const newTitle = history.exists(tip, bookFile) ? history.title(history.tree(tip), ann.book) ?? ann.book : oldTitle;
  if (unchanged(ann, history, tip, bookFile, fileChanged, oldTitle, newTitle)) return false;
  const headingPath = headingOf(ann);
  const input = anchorInput(ann, before ?? '', after, Boolean(rename), oldTitle, newTitle, history.exists(tip, bookFile), headingPath);
  if (!input) return false;
  const result = reanchor(input, thresholds);
  const triageSkip = Boolean(source) && result.needsTriage && shouldSkipTriage(history, ann.source ?? source!, source!, ann, batchById, commits);
  const fields = reanchorFields(ann, result, source, tip, triageSkip);
  const event = envelope(ids, clock, servicePrincipal(principal), 'reanchored', ann.annotationId, fields);
  const written = await repo.append({
    repoId,
    book: ann.book,
    event,
    principal: 'service:reanchor',
    dedupeKey: `reanchor:${ann.annotationId}:${processed}:${tip}`,
  });
  return !written.skipped && !written.replayed;
}

function unchanged(ann: Projection, history: HistorySource, tip: string, bookFile: string, fileChanged: boolean, oldTitle: string, newTitle: string) {
  if (ann.scope === 'passage' || ann.scope === 'section') return !fileChanged;
  if (ann.scope === 'chapter') return !fileChanged && oldTitle === newTitle && history.exists(tip, `${ann.book}/book.yml`);
  if (ann.scope === 'book') return oldTitle === newTitle && history.exists(tip, bookFile);
  return !fileChanged;
}

function reanchorFields(ann: Projection, result: ReanchorResult, source: string | null, tip: string, triageSkip: boolean) {
  const fields: Record<string, unknown> = {
    base_sha: tip,
    previous_base_sha: ann.baseSha,
    anchor_state: result.anchorState,
    method: result.method,
    score: result.score,
    needs_triage: result.needsTriage && !triageSkip,
    surrounding: result.surrounding,
  };
  if (triageSkip) fields.triage_skip = 'ai_batch';
  const proposed = proposedTarget(ann, result, source);
  if (result.anchorState !== 'orphaned' && proposed) fields.target = proposed;
  return fields;
}

function servicePrincipal(principal: Principal): Principal {
  return {
    ...principal,
    kind: 'service',
    role: 'notifier',
    channel: 'ci',
    actor: { kind: 'service', id: 'annotation-service' },
    principal: 'service:reanchor',
  };
}

function headingOf(ann: Projection): string[] {
  return (ann.target?.heading_path as string[]) ?? (ann.target?.selector as { heading_path?: string[] })?.heading_path ?? [];
}

function anchorInput(
  ann: Projection,
  oldText: string,
  newText: string | null,
  renamed: boolean,
  oldTitle: string,
  newTitle: string,
  bookExists: boolean,
  headingPath: string[],
): ReanchorInput | null {
  if (ann.scope === 'passage') {
    const quote = quoteOf(ann);
    if (!quote) return null;
    return { kind: 'passage', quote, headingPath, oldText, newText, renamed };
  }
  if (ann.scope === 'section') {
    if (!headingPath.length) return null;
    return { kind: 'section', headingPath, oldText, newText, renamed };
  }
  if (ann.scope === 'chapter') return { kind: 'chapter', oldText, newText, renamed, oldTitle, newTitle };
  if (ann.scope === 'book') return { kind: 'book', deleted: !bookExists, renamed, oldTitle, newTitle };
  return null;
}

function proposedTarget(ann: Projection, result: ReanchorResult, source: string | null): Record<string, unknown> | null {
  if (!source || result.anchorState === 'orphaned') return null;
  if (ann.scope === 'passage' && result.quote) {
    return {
      kind: 'passage',
      source,
      selector: {
        quote: { type: 'TextQuoteSelector', exact: result.quote.exact, prefix: result.quote.prefix, suffix: result.quote.suffix },
        ...(result.position ? { position: { type: 'TextPositionSelector', start: result.position.start, end: result.position.end } } : {}),
        ...(result.headingPath?.length ? { heading_path: result.headingPath } : {}),
      },
    };
  }
  if (ann.scope === 'section') {
    const path = result.headingPath ?? (ann.target?.heading_path as string[] | undefined);
    return path ? { kind: 'section', source, heading_path: path } : null;
  }
  if (ann.scope === 'chapter') return { kind: 'chapter', source };
  return ann.target;
}

function renamedTo(history: HistorySource, before: string, after: string, source: string): string | null {
  if (history.exists(after, source)) return null;
  for (const row of history.renames(before, after)) {
    if (row.status.startsWith('R') && row.from === source) return row.to ?? null;
  }
  return null;
}

function quoteOf(ann: Projection): Quote | undefined {
  return (ann.target?.selector as { quote?: Quote } | undefined)?.quote;
}

async function recordPullRequests(repo: AnnotationRepository, history: HistorySource, repoId: number, body: ReconcileBody) {
  const items = [...(body.pull_requests ?? [])];
  if (body.pr && body.merge_sha) items.push({ number: body.pr, url: body.pr_url, merge_sha: body.merge_sha, merged_by: body.merged_by });
  let stored = 0;
  for (const pr of items) {
    if (!/^[0-9a-f]{40}$/.test(pr.merge_sha) || !history.isAncestor(pr.merge_sha)) continue;
    await repo.savePullRequest({ repoId, number: pr.number, url: pr.url ?? null, mergeSha: pr.merge_sha, mergedBy: pr.merged_by ?? null });
    stored += 1;
  }
  return stored;
}

async function categoryAlerts(repo: AnnotationRepository, history: HistorySource, repoId: number, sha: string) {
  const root = history.tree(sha);
  const alerts: { book: string; category: string; count: number }[] = [];
  for (const book of await repo.booksInUse(repoId)) {
    let live: Set<string>;
    try {
      live = new Set(history.categories(root, book).map((category) => category.id));
    } catch {
      continue;
    }
    for (const [category, count] of await repo.categoryCounts(repoId, book)) {
      if (!live.has(category)) alerts.push({ book, category, count });
    }
  }
  return alerts.length ? alerts : null;
}
