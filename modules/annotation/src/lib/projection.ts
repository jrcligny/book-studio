/**
 * Pure projection of one annotation (SPEC §7.3). The write path and
 * `annot rebuild-projection` both call this function.
 */
export interface Projection {
  annotationId: string;
  repoId?: number;
  book: string;
  scope: string;
  source: string | null;
  lang: string;
  status: 'open' | 'in_progress' | 'resolved';
  anchorState: 'exact' | 'drifted' | 'orphaned';
  triage: 'none' | 'needed';
  anchorMethod: string | null;
  anchorScore: number | null;
  surrounding: string | null;
  target: Record<string, unknown> | null;
  targets: unknown[] | null;
  baseSha: string | null;
  category: string;
  action: string;
  severity: string;
  body: string;
  acceptanceCriteria: string | null;
  suggestedText: string | null;
  styleRule: string | null;
  tags: string[] | null;
  resolution: Record<string, unknown> | null;
  supersedes: string | null;
  createdAt: string;
  createdBy: Record<string, unknown>;
  lastSeq: number;
}

interface EventActor {
  kind?: string;
  id?: string;
  model?: string;
}

interface EventTarget {
  source?: string;
  kind?: string;
  book?: string;
}

/** One stored event payload. Unknown keys stay on the object; the projection reads these fields. */
export interface AnnotationEvent {
  type: string;
  annotation_id: string;
  actor?: EventActor;
  scope?: string;
  target?: (EventTarget & Record<string, unknown>) | null;
  targets?: (EventTarget & Record<string, unknown>)[] | null;
  base_sha?: string;
  category?: string;
  action?: string;
  severity?: string;
  body?: string;
  acceptance_criteria?: string | null;
  suggested_text?: string | null;
  style_rule?: string | null;
  tags?: string[] | null;
  supersedes?: string | null;
  ts?: string;
  anchor_state?: Projection['anchorState'];
  needs_triage?: boolean;
  method?: string | null;
  score?: number | null;
  surrounding?: string | null;
  to?: string;
  from?: string;
  decision?: string;
  resolution_type?: string;
  resolved_in_sha?: string;
  pr?: unknown;
  pr_url?: unknown;
  duplicate_of?: unknown;
  note?: unknown;
}

type Event = AnnotationEvent;

function text(value: string | undefined): string {
  return value ?? '';
}

function asStatus(value: string | undefined, fallback: Projection['status']): Projection['status'] {
  if (value === 'open' || value === 'in_progress' || value === 'resolved') return value;
  return fallback;
}

export function sourceOf(event: Event): string | null {
  return event.target?.source ?? event.targets?.find((t) => t.source)?.source ?? null;
}

export function bookOf(event: Event, fallback?: string): string {
  if (fallback) return fallback;
  if (event.target?.kind === 'book' && event.target.book) return event.target.book;
  const source = sourceOf(event);
  if (source) return source.split('/')[0];
  throw new Error('cannot derive book');
}

export function langOf(source: string | null): string {
  const m = source?.match(/\/i18n\/([a-z]{2})(?:-[A-Za-z]{2})?\//);
  return m ? m[1] : 'fr';
}

function resolutionOf(event: Event): Record<string, unknown> {
  return {
    resolution_type: event.resolution_type,
    resolved_in_sha: event.resolved_in_sha,
    pr: event.pr ?? null,
    pr_url: event.pr_url ?? null,
    duplicate_of: event.duplicate_of ?? null,
    note: event.note ?? null,
    resolved_by: event.actor,
  };
}

function applyModify(state: Projection, event: Event): void {
  if (event.body) state.body = event.body;
  if (event.category) state.category = event.category;
  if (event.action) state.action = event.action;
  if (event.severity) state.severity = event.severity;
  if (event.acceptance_criteria) state.acceptanceCriteria = event.acceptance_criteria;
  if (event.suggested_text !== undefined && event.decision === 'modify') state.suggestedText = event.suggested_text;
  if (event.style_rule) state.styleRule = event.style_rule;
  if (event.tags) state.tags = event.tags;
}

/** Returns the next state. `book` is the events.book column, which is not inside the payload. */
export function applyEvent(state: Projection | null, event: Event, seq: number, book?: string): Projection {
  if (event.type === 'created') {
    const source = sourceOf(event);
    return {
      annotationId: event.annotation_id,
      book: bookOf(event, book),
      scope: text(event.scope),
      source,
      lang: langOf(source),
      status: 'open',
      anchorState: 'exact',
      triage: 'none',
      anchorMethod: null,
      anchorScore: null,
      surrounding: null,
      target: event.target ?? null,
      targets: event.targets ?? null,
      baseSha: event.base_sha ?? null,
      category: text(event.category),
      action: text(event.action),
      severity: text(event.severity),
      body: text(event.body),
      acceptanceCriteria: event.acceptance_criteria ?? null,
      suggestedText: event.suggested_text ?? null,
      styleRule: event.style_rule ?? null,
      tags: event.tags ?? null,
      resolution: null,
      supersedes: event.supersedes ?? null,
      createdAt: text(event.ts),
      createdBy: { ...(event.actor ?? {}) },
      lastSeq: seq,
    };
  }
  if (!state) throw new Error(`event ${event.type} before created`);
  const next: Projection = { ...state, lastSeq: seq };
  switch (event.type) {
    case 'commented':
      return next;
    case 'reanchored':
      next.anchorState = event.anchor_state ?? next.anchorState;
      next.triage = event.needs_triage ? 'needed' : 'none';
      next.baseSha = event.base_sha ?? next.baseSha;
      next.anchorMethod = event.method ?? null;
      next.anchorScore = event.score ?? null;
      next.surrounding = event.surrounding ?? null;
      if (event.target) {
        next.target = event.target;
        next.source = event.target.source ?? next.source;
      }
      if (event.anchor_state === 'orphaned') next.target = event.target ?? next.target;
      return next;
    case 'status_changed':
      next.status = asStatus(event.to, next.status);
      return next;
    case 'resolved':
      next.status = 'resolved';
      next.triage = 'none';
      next.resolution = resolutionOf(event);
      return next;
    case 'triaged':
      if (event.decision === 'resolve') {
        next.status = 'resolved';
        next.triage = 'none';
        next.resolution = resolutionOf(event);
        return next;
      }
      next.triage = 'none';
      next.anchorState = 'exact';
      if (event.target) {
        next.target = event.target;
        next.source = event.target.source ?? next.source;
      }
      if (event.base_sha) next.baseSha = event.base_sha;
      if (event.decision === 'modify') applyModify(next, event);
      return next;
    case 'recategorized':
      next.category = text(event.to);
      return next;
    case 'reopened':
      next.status = 'open';
      next.triage = 'none';
      next.resolution = null;
      return next;
    default:
      throw new Error(`unknown event type ${event.type}`);
  }
}

export function foldEvents(events: { seq: number; book: string; payload: Event }[]): Map<string, Projection> {
  const map = new Map<string, Projection>();
  for (const row of events) {
    const id = row.payload.annotation_id;
    map.set(id, applyEvent(map.get(id) ?? null, row.payload, row.seq, row.book));
  }
  return map;
}

/** Transition check of SPEC §7.2. Throws Error with a code prefix. */
export function assertTransition(state: Projection, event: Event): void {
  const human = event.actor?.kind === 'human';
  if (['resolved', 'reopened', 'triaged', 'recategorized'].includes(event.type) && !human) {
    throw new Error('invalid_state: only a human can resolve, reopen, triage or recategorize');
  }
  if (event.type === 'status_changed') {
    if (state.triage === 'needed') throw new Error('invalid_state: triage is required before a status change');
    if (event.from !== state.status) throw new Error(`invalid_state: from is ${event.from}, current status is ${state.status}`);
    if (state.status === 'resolved') throw new Error('invalid_state: a resolved annotation cannot change status this way');
  }
  if (event.type === 'resolved' || (event.type === 'triaged' && event.decision === 'resolve')) {
    if (state.status === 'resolved') throw new Error('invalid_state: already resolved');
  }
  if (event.type === 'triaged' && state.triage !== 'needed') {
    throw new Error('invalid_state: triage is not needed');
  }
  if (event.type === 'reopened' && state.status !== 'resolved') {
    throw new Error('invalid_state: only a resolved annotation can be reopened');
  }
  if (event.type === 'recategorized') {
    if (state.status === 'resolved') throw new Error('invalid_state: resolved annotation');
    if (state.triage === 'needed') throw new Error('invalid_state: change the category with a modify triage');
    if (event.from !== state.category) throw new Error('invalid_state: from does not match the current category');
    if (event.to === state.category) throw new Error('invalid_state: category is unchanged');
  }
  if (event.type === 'reanchored' && event.actor?.kind === 'human' && event.method !== 'manual') {
    throw new Error('invalid_state: a human re-anchor uses method manual');
  }
}
