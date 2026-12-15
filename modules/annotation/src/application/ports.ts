import type { ApiKeyPublic, ApiKeyRole, StoredApiKey } from '../domain/api-key.ts';
import type { Projection } from '../domain/projection.ts';

export interface KeyStore {
  list(): Promise<ApiKeyPublic[]>;
  insert(input: { prefix: string; hash: Uint8Array; name: string; role: ApiKeyRole }): Promise<ApiKeyPublic | 'duplicate'>;
  revoke(id: number): Promise<ApiKeyPublic | null>;
  findByPrefix(prefix: string): Promise<StoredApiKey | null>;
  markUsed(id: number): Promise<void>;
}

export interface Tokens {
  issue(): string;
  digest(value: string): Uint8Array;
  equal(computed: Uint8Array, stored: Uint8Array): boolean;
  zero(): Uint8Array;
}

export interface Clock {
  now(): string;
}

export interface IdGenerator {
  newId(): string;
}

export interface AppendInput {
  repoId: number;
  book?: string;
  event: Record<string, unknown>;
  principal?: string | null;
  dedupeKey?: string | null;
  expectedSeq?: number | null;
}

export interface AppendResult {
  skipped?: boolean;
  eventId: string;
  seq: number;
  annotation: Projection;
  replayed?: boolean;
}

export interface OpenExactRow {
  annotationId: string;
  scope: string;
  target: Record<string, unknown> | null;
  severity: string;
  source: string | null;
  baseSha: string | null;
}

export interface ListQuery {
  repoId: number;
  book?: string;
  chapter?: string;
  status?: string;
  category?: string;
  triage?: string;
  anchorState?: string;
  limit: number;
  cursor?: string;
}

export interface StoredEvent {
  seq: number;
  recordedAt: string;
  payload: {
    type?: string;
    body?: string;
    verdict?: string;
    target?: { source?: string; selector?: { quote?: { exact?: string; prefix?: string; suffix?: string } } };
    decision?: string;
    pr?: number | string;
    pr_url?: string;
    event_id?: string;
    proposed_resolved_in_sha?: string;
    actor?: { kind?: string; id?: string };
    on_behalf_of?: { id?: string };
  };
}

export interface ExportPage {
  jsonl: string;
  lineCount: number;
  maxSeq: number;
  nextCursor: string | null;
}

export interface AnnotationRepository {
  ensureRepo(): Promise<{ id: number }>;
  get(id: string): Promise<Projection | null>;
  append(input: AppendInput): Promise<AppendResult>;
  batchOf(batchId: string): Promise<{ annotationIds: string[] } | null>;
  batchForRequest(auditKey: string, dedupeKey: string): Promise<{ batchId: string; annotationIds: string[] } | null>;
  openExact(repoId: number, source: string): Promise<OpenExactRow[]>;
  insertBatch(row: { batchId: string; repoId: number; book: string; source: string | null; annotationIds: string[]; principal: string }): Promise<void>;
  retargetDedupe(nextKey: string, currentKey: string): Promise<void>;
  list(filter: ListQuery): Promise<{ items: Projection[]; nextCursor: string | null }>;
  events(id: string): Promise<StoredEvent[]>;
  exportEvents(filter: ListQuery): Promise<ExportPage>;
  counts(): Promise<{ triage: number; verdicts: number }>;
  openTriage(repoId: number): Promise<Projection[]>;
  openTriageIds(): Promise<string[]>;
  pendingVerdictIds(): Promise<string[]>;
  searchIds(query: string): Promise<string[]>;
}

export interface BookCategory {
  id: string;
  deprecated?: boolean;
}

export interface BuiltPassage {
  quote: { exact: string; prefix: string; suffix: string };
  headingPath: string[];
  position: { start: number; end: number };
}

export interface BooksSource {
  tip(): string;
  isAncestor(sha: string): boolean;
  tree(sha: string): string;
  annotatable(root: string, source: string): { book: string };
  read(sha: string, source: string): string;
  categories(root: string, book: string): BookCategory[];
  passage(text: string, start: number, end: number): BuiltPassage;
}
