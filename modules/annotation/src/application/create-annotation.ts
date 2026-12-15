import { sectionRange } from '@book-studio/anchoring';
import type { Principal } from '../domain/principal.ts';
import type { Projection } from '../domain/projection.ts';
import { Validation } from '../domain/errors.ts';
import { authorize } from './authorize.ts';
import type { AnnotationRepository, BooksSource, Clock, IdGenerator } from './ports.ts';
import { categoryOrThrow, envelope, requireSha, str } from './write-support.ts';

const SCOPES = ['passage', 'section', 'chapter', 'book', 'cross_chapter'];
const OPTIONAL = ['acceptance_criteria', 'suggested_text', 'style_rule', 'tags', 'supersedes'] as const;

export async function createAnnotation(
  repo: AnnotationRepository,
  books: BooksSource,
  ids: IdGenerator,
  clock: Clock,
  principal: Principal,
  body: Record<string, unknown>,
): Promise<Projection> {
  authorize(principal, 'created');
  const row = await repo.ensureRepo();
  const baseSha = str(body.base_sha) || books.tip();
  requireSha(books, baseSha);
  const scope = body.scope as string;
  if (!SCOPES.includes(scope)) throw new Validation('unknown scope');
  const placed = placeTarget(books, body, scope, baseSha);
  categoryOrThrow(books, baseSha, placed.book, str(body.category), true);
  const event = envelope(ids, clock, principal, 'created', undefined, createdFields(body, baseSha, scope, placed.target));
  const result = await repo.append({ repoId: row.id, book: placed.book, event, principal: principal.principal });
  return result.annotation;
}

function placeTarget(books: BooksSource, body: Record<string, unknown>, scope: string, baseSha: string) {
  if (scope === 'book') return bookTarget(body);
  if (scope === 'cross_chapter') {
    throw new Validation('cross_chapter capture is not in the MVP UI; send targets through a later revision');
  }
  return sourceTarget(books, body, scope, baseSha);
}

function bookTarget(body: Record<string, unknown>) {
  const book = body.book as string | undefined;
  if (!book) throw new Validation('book is required');
  return { book, target: { kind: 'book', book } };
}

function sourceTarget(books: BooksSource, body: Record<string, unknown>, scope: string, baseSha: string) {
  const source = str(body.source);
  if (!source) throw new Validation('source is required');
  const root = books.tree(baseSha);
  const info = books.annotatable(root, source);
  const text = books.read(baseSha, source);
  return { book: info.book, target: targetFor(books, body, scope, source, text) };
}

function targetFor(books: BooksSource, body: Record<string, unknown>, scope: string, source: string, text: string) {
  if (scope === 'passage') return passageTarget(books, body, source, text);
  if (scope === 'section') return sectionTarget(body, source, text);
  return { kind: 'chapter', source };
}

function passageTarget(books: BooksSource, body: Record<string, unknown>, source: string, text: string) {
  const built = books.passage(text, Number(body.start), Number(body.end));
  return {
    kind: 'passage',
    source,
    selector: {
      quote: { type: 'TextQuoteSelector', ...built.quote },
      position: { type: 'TextPositionSelector', ...built.position },
      heading_path: built.headingPath,
    },
  };
}

function sectionTarget(body: Record<string, unknown>, source: string, text: string) {
  const heading = body.heading_path as string[];
  if (!heading?.length) throw new Validation('heading_path is required');
  if (!sectionRange(text, heading)) throw new Validation('heading path was not found');
  return { kind: 'section', source, heading_path: heading };
}

function createdFields(body: Record<string, unknown>, baseSha: string, scope: string, target: Record<string, unknown>) {
  const fields: Record<string, unknown> = {
    base_sha: baseSha,
    scope,
    category: body.category,
    action: body.action,
    severity: body.severity,
    body: body.body,
    target,
  };
  for (const key of OPTIONAL) {
    if (body[key] != null && body[key] !== '') fields[key] = body[key];
  }
  return fields;
}
