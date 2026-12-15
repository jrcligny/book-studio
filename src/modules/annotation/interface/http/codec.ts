import type { Projection } from '../../domain/projection.ts';
import { HttpError } from '../errors.ts';

export interface PublicTarget {
  kind?: string;
  source?: string;
  book?: string;
  heading_path?: string[];
  selector?: {
    quote?: { exact?: string; prefix?: string; suffix?: string };
    position?: { start?: number; end?: number };
    heading_path?: string[];
  };
}

export function publicAnnotation(a: Projection) {
  return {
    annotation_id: a.annotationId,
    book: a.book,
    scope: a.scope,
    source: a.source,
    lang: a.lang,
    status: a.status,
    anchor_state: a.anchorState,
    anchor_method: a.anchorMethod,
    anchor_score: a.anchorScore,
    triage: a.triage,
    surrounding: a.surrounding,
    target: a.target as PublicTarget | null,
    targets: a.targets,
    base_sha: a.baseSha,
    category: a.category,
    action: a.action,
    severity: a.severity,
    body: a.body,
    acceptance_criteria: a.acceptanceCriteria,
    suggested_text: a.suggestedText,
    style_rule: a.styleRule,
    tags: a.tags,
    resolution: a.resolution,
    supersedes: a.supersedes,
    created_at: a.createdAt,
    created_by: a.createdBy,
    last_seq: a.lastSeq,
  };
}

export function optStr(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

export function optNum(value: unknown, fallback: number): number {
  return typeof value === 'number' ? value : fallback;
}

export function strList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  if (!request.headers.get('content-type')?.includes('application/json')) {
    throw new HttpError(415, 'invalid_input', 'content type must be application/json');
  }
  try {
    return await request.json();
  } catch {
    throw new HttpError(422, 'invalid_input', 'body is not JSON');
  }
}

export function filterOf(url: URL) {
  const n = Number(url.searchParams.get('limit') || '50');
  return {
    repoId: 0,
    book: url.searchParams.get('book') || undefined,
    chapter: url.searchParams.get('chapter') || undefined,
    status: url.searchParams.get('status') || undefined,
    category: url.searchParams.get('category') || undefined,
    triage: url.searchParams.get('triage') || undefined,
    anchorState: url.searchParams.get('anchor_state') || undefined,
    limit: Math.min(500, Math.max(1, Number.isFinite(n) ? n : 50)),
    cursor: url.searchParams.get('cursor') || undefined,
  };
}
