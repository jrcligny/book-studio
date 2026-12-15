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
  tryLock(repoId: number): Promise<boolean>;
  state(repoId: number): Promise<{ processedSha: string | null; categoryAlert: unknown }>;
  stateForUpdate(repoId: number): Promise<{ processedSha: string | null; categoryAlert: unknown }>;
  markProcessed(repoId: number, sha: string): Promise<void>;
  finish(repoId: number, sha: string, alert: unknown): Promise<void>;
  openBatches(repoId: number): Promise<{ batchId: string; annotationIds: string[]; source: string }[]>;
  openAnnotations(repoId: number): Promise<Projection[]>;
  savePullRequest(row: { repoId: number; number: number; url: string | null; mergeSha: string; mergedBy: string | null }): Promise<void>;
  booksInUse(repoId: number): Promise<string[]>;
  categoryCounts(repoId: number, book: string): Promise<Map<string, number>>;
}

export interface HistorySource {
  moveToTip(): string;
  tip(): string;
  isAncestor(sha: string): boolean;
  log(from: string, to: string): { sha: string; message: string }[];
  show(sha: string, path: string): string | null;
  exists(sha: string, path: string): boolean;
  renames(before: string, after: string): { status: string; from?: string; to?: string }[];
  tree(sha: string): string;
  title(root: string, book: string): string | null;
  categories(root: string, book: string): { id: string }[];
}

export interface BookCategory {
  id: string;
  deprecated?: boolean;
}

/** A category as the pages show it; the REST listing returns every field of categories.yml. */
export interface CatalogCategory extends BookCategory {
  label: string;
  color: string;
}

export interface BuiltPassage {
  quote: { exact: string; prefix: string; suffix: string };
  headingPath: string[];
  position: { start: number; end: number };
}

export interface BookSummary {
  id: string;
  title: string;
  dir: string;
  status?: string;
}

export interface BookPiece {
  id: string;
  title: string;
  file: string;
  kind?: string;
  status?: string;
}

/** Read-only view of the books at one commit, for pages and the REST listing. */
export interface BookCatalog {
  books(sha: string): BookSummary[];
  book(sha: string, bookId: string): { book: { id: string; title: string; lang: string }; chapters: BookPiece[] } | null;
  categories(sha: string, bookId: string): CatalogCategory[];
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
