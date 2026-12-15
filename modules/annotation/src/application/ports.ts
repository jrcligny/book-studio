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

export interface AnnotationRepository {
  ensureRepo(): Promise<{ id: number }>;
  get(id: string): Promise<Projection | null>;
  append(input: AppendInput): Promise<AppendResult>;
  batchOf(batchId: string): Promise<{ annotationIds: string[] } | null>;
  batchForRequest(auditKey: string, dedupeKey: string): Promise<{ batchId: string; annotationIds: string[] } | null>;
  openExact(repoId: number, source: string): Promise<OpenExactRow[]>;
  insertBatch(row: { batchId: string; repoId: number; book: string; source: string | null; annotationIds: string[]; principal: string }): Promise<void>;
  retargetDedupe(nextKey: string, currentKey: string): Promise<void>;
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
