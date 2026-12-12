import type pg from 'pg';
import { GitMirror } from '@book-studio/platform';
import { reanchor, type Quote, type ReanchorInput, type ReanchorResult } from '@book-studio/anchoring';
import { authorize, type Principal } from './auth.ts';
import { bookTitle, mirrorOf, readSource, treeAt, categoriesAt } from './books.ts';
import type { AppConfig } from './config.ts';
import { HttpError } from './errors.ts';
import type { Projection } from './projection.ts';
import { appendEvent, envelope, ensureRepo, usedCategories } from './store.ts';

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

export async function reconcile(client: pg.PoolClient, cfg: AppConfig, principal: Principal, body: ReconcileBody) {
  authorize(principal, 'reconcile');
  const repo = await ensureRepo(client, cfg.booksOwner, cfg.booksName, cfg.booksBranch);
  const lock = await client.query(`SELECT pg_try_advisory_xact_lock($1) AS ok`, [repo.id]);
  if (!lock.rows[0].ok) throw new HttpError(409, 'conflict', 'a reconcile is already running');
  const git = mirrorOf(cfg);
  git.fetch();
  const tip = git.tip();
  const state = await client.query(`SELECT processed_sha, category_alert FROM annotation.repo_state WHERE repo_id = $1 FOR UPDATE`, [repo.id]);
  const processed = state.rows[0]?.processed_sha as string | null;
  const merged = await recordPullRequests(client, repo.id, git, body, tip);
  if (!processed) {
    await client.query(`UPDATE annotation.repo_state SET processed_sha = $2, last_reconciled_at = now() WHERE repo_id = $1`, [repo.id, tip]);
    return { processed_sha: tip, tip, first: true, reanchored: 0, merged_pull_requests: merged, category_alert: null };
  }
  if (processed === tip) {
    return { processed_sha: processed, tip, first: false, reanchored: 0, merged_pull_requests: merged, category_alert: state.rows[0].category_alert };
  }
  if (!git.isAncestor(processed)) {
    throw new HttpError(409, 'conflict', 'processed SHA is not an ancestor of the default-branch tip');
  }
  const commits = git.log(processed, tip);
  const batches = await client.query(`SELECT batch_id, annotation_ids, source FROM annotation.batches WHERE repo_id = $1 AND state = 'open'`, [repo.id]);
  const batchById = new Map(batches.rows.map((r) => [r.batch_id as string, r]));
  const open = await client.query(
    `SELECT * FROM annotation.annotations WHERE repo_id = $1 AND status IN ('open', 'in_progress') ORDER BY last_seq`,
    [repo.id],
  );
  let reanchored = 0;
  const seen = new Set<string>();
  for (const row of open.rows) {
    const ann = projectionOf(row, repo.id);
    if (seen.has(ann.annotationId)) continue;
    seen.add(ann.annotationId);
    const bookFile = `${ann.book}/book.yml`;
    const rename = ann.source ? renamedTo(git, processed, tip, ann.source) : null;
    const source = rename ?? ann.source;
    const before = ann.source ? git.show(processed, ann.source) : '';
    const after = source ? git.show(tip, source) : null;
    const fileChanged = before !== after || Boolean(rename);
    const oldTitle = bookTitle(treeAt(cfg, processed), ann.book) ?? ann.book;
    const newTitle = git.exists(tip, bookFile) ? bookTitle(treeAt(cfg, tip), ann.book) ?? ann.book : oldTitle;
    if (ann.scope === 'passage' || ann.scope === 'section') {
      if (!fileChanged) continue;
    } else if (ann.scope === 'chapter') {
      if (!fileChanged && oldTitle === newTitle && git.exists(tip, `${ann.book}/book.yml`)) continue;
    } else if (ann.scope === 'book') {
      if (oldTitle === newTitle && git.exists(tip, bookFile)) continue;
    } else if (!fileChanged) continue;
    const headingPath = (ann.target?.heading_path as string[]) ?? (ann.target?.selector as { heading_path?: string[] })?.heading_path ?? [];
    const input = anchorInput(ann, before ?? '', after, Boolean(rename), oldTitle, newTitle, git.exists(tip, bookFile), headingPath);
    if (!input) continue;
    const result = reanchor(input, cfg.thresholds);
    const triageSkip = Boolean(source) && result.needsTriage && shouldSkipTriage(git, ann.source ?? source!, source!, ann, batchById, commits);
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
    const event = envelope(
      { ...principal, kind: 'service', role: 'notifier', channel: 'ci', actor: { kind: 'service', id: 'annotation-service' }, principal: 'service:reanchor' },
      'reanchored',
      ann.annotationId,
      fields,
    );
    const written = await appendEvent(client, {
      repoId: repo.id,
      book: ann.book,
      event,
      principal: 'service:reanchor',
      dedupeKey: `reanchor:${ann.annotationId}:${processed}:${tip}`,
    });
    if (!written.skipped && !written.replayed) reanchored += 1;
  }
  const alert = await categoryAlerts(client, cfg, repo.id, tip);
  await client.query(
    `UPDATE annotation.repo_state SET processed_sha = $2, category_alert = $3::jsonb, last_reconciled_at = now() WHERE repo_id = $1`,
    [repo.id, tip, alert ? JSON.stringify(alert) : null],
  );
  return { processed_sha: tip, tip, first: false, reanchored, merged_pull_requests: merged, category_alert: alert };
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

function renamedTo(git: GitMirror, before: string, after: string, source: string): string | null {
  if (git.exists(after, source)) return null;
  for (const row of git.nameStatus(before, after)) {
    if (row.status.startsWith('R') && row.from === source) return row.to ?? null;
  }
  return null;
}

function shouldSkipTriage(
  git: GitMirror,
  oldSource: string,
  newSource: string,
  ann: Projection,
  batches: Map<string, { annotation_ids: string[]; source: string }>,
  commits: { sha: string; body: string }[],
): boolean {
  if (ann.status !== 'in_progress') return false;
  const changed = commits.filter((c) => {
    const parent = `${c.sha}~1`;
    return git.show(parent, oldSource) !== git.show(c.sha, newSource) || git.show(parent, newSource) !== git.show(c.sha, newSource);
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

async function recordPullRequests(client: pg.PoolClient, repoId: number, git: GitMirror, body: ReconcileBody, tip: string): Promise<number> {
  const items = [...(body.pull_requests ?? [])];
  if (body.pr && body.merge_sha) items.push({ number: body.pr, url: body.pr_url, merge_sha: body.merge_sha, merged_by: body.merged_by });
  let stored = 0;
  for (const pr of items) {
    if (!/^[0-9a-f]{40}$/.test(pr.merge_sha) || !git.isAncestor(pr.merge_sha)) continue;
    await client.query(
      `INSERT INTO annotation.merged_pull_requests (repo_id, pr, pr_url, merge_sha, merged_by)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (repo_id, pr) DO UPDATE SET pr_url = EXCLUDED.pr_url, merge_sha = EXCLUDED.merge_sha, merged_by = EXCLUDED.merged_by`,
      [repoId, pr.number, pr.url ?? null, pr.merge_sha, pr.merged_by ?? null],
    );
    stored += 1;
  }
  void tip;
  return stored;
}

async function categoryAlerts(client: pg.PoolClient, cfg: AppConfig, repoId: number, sha: string) {
  const root = treeAt(cfg, sha);
  const alerts: { book: string; category: string; count: number }[] = [];
  const books = await client.query(`SELECT DISTINCT book FROM annotation.annotations WHERE repo_id = $1`, [repoId]);
  for (const row of books.rows) {
    const book = row.book as string;
    let live: Set<string>;
    try {
      live = new Set(categoriesAt(root, book).map((c) => c.id));
    } catch {
      continue;
    }
    const used = await usedCategories(client, repoId, book);
    for (const [category, count] of used) {
      if (!live.has(category)) alerts.push({ book, category, count });
    }
  }
  return alerts.length ? alerts : null;
}

function quoteOf(ann: Projection): Quote | undefined {
  const quote = (ann.target?.selector as { quote?: Quote } | undefined)?.quote;
  return quote;
}

function projectionOf(row: Record<string, any>, repoId: number): Projection {
  return {
    annotationId: row.annotation_id,
    repoId,
    book: row.book,
    scope: row.scope,
    source: row.source,
    lang: row.lang,
    status: row.status,
    anchorState: row.anchor_state,
    triage: row.triage,
    anchorMethod: row.anchor_method,
    anchorScore: row.anchor_score == null ? null : Number(row.anchor_score),
    surrounding: row.surrounding,
    target: row.target,
    targets: row.targets,
    baseSha: row.base_sha,
    category: row.category,
    action: row.action,
    severity: row.severity,
    body: row.body,
    acceptanceCriteria: row.acceptance_criteria,
    suggestedText: row.suggested_text,
    styleRule: row.style_rule,
    tags: row.tags,
    resolution: row.resolution,
    supersedes: row.supersedes,
    createdAt: new Date(row.created_at).toISOString(),
    createdBy: row.created_by,
    lastSeq: Number(row.last_seq),
  };
}

export async function repoStatus(client: pg.PoolClient, cfg: AppConfig) {
  const repo = await ensureRepo(client, cfg.booksOwner, cfg.booksName, cfg.booksBranch);
  const state = await client.query(`SELECT processed_sha, category_alert FROM annotation.repo_state WHERE repo_id = $1`, [repo.id]);
  let tip: string | null = null;
  let error: string | null = null;
  try {
    tip = mirrorOf(cfg).tip();
  } catch (err) {
    error = (err as Error).message;
  }
  return {
    repo: `${cfg.booksOwner}/${cfg.booksName}`,
    default_branch: cfg.booksBranch,
    processed_sha: state.rows[0]?.processed_sha ?? null,
    tip,
    behind: Boolean(tip && state.rows[0]?.processed_sha && tip !== state.rows[0].processed_sha),
    category_alert: state.rows[0]?.category_alert ?? null,
    error,
  };
}
