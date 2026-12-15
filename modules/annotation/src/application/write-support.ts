import type { Principal } from '../domain/principal.ts';
import { Validation } from '../domain/errors.ts';
import type { BooksSource, Clock, IdGenerator } from './ports.ts';

export function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function optNum(value: unknown): number | null {
  return typeof value === 'number' ? value : null;
}

export function requireSha(books: BooksSource, sha: string): void {
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Validation('sha must be 40 hex characters');
  if (!books.isAncestor(sha)) throw new Validation('sha is not on the default branch', 'sha_not_default_branch');
}

export function categoryOrThrow(books: BooksSource, sha: string, book: string, id: string, creating: boolean) {
  const list = books.categories(books.tree(sha), book);
  const cat = list.find((c) => c.id === id);
  if (!cat) throw new Validation(`category ${id} is not in the book's list`);
  if (creating && cat.deprecated) throw new Validation(`category ${id} is deprecated`);
  return cat;
}

export function envelope(
  ids: IdGenerator,
  clock: Clock,
  principal: Principal,
  type: string,
  annotationId: string | undefined,
  fields: Record<string, unknown>,
): Record<string, unknown> {
  const eventId = ids.newId();
  const event: Record<string, unknown> = {
    schema_version: '1.0',
    event_id: eventId,
    annotation_id: type === 'created' ? eventId : annotationId,
    type,
    ts: clock.now(),
    actor: principal.actor,
    ...fields,
  };
  if (principal.onBehalfOf) event.on_behalf_of = principal.onBehalfOf;
  return event;
}
