import { randomUUID } from 'node:crypto';
import { DomainError } from '../domain/errors.ts';

export { Conflict, DomainError, Forbidden, InvalidState, NotFound, Unauthorized, Validation } from '../domain/errors.ts';

/** Transport failures that are not domain: unsupported media, a route that does not exist. */
export class HttpError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

const REQUEST_ID = /^[A-Za-z0-9._-]{1,80}$/;

export function requestIdOf(header: string | null | undefined): string {
  const raw = header?.trim() ?? '';
  return REQUEST_ID.test(raw) ? raw : randomUUID();
}

export interface MappedError {
  status: number;
  code: string;
  message: string;
  requestId?: string;
}

export function mapError(err: unknown, requestId: string): MappedError {
  if (err instanceof DomainError || err instanceof HttpError) {
    return { status: err.status, code: err.code, message: err.message };
  }
  const detail = err instanceof Error ? err.message : String(err);
  console.error(JSON.stringify({ level: 'error', request_id: requestId, message: detail }));
  return { status: 500, code: 'internal', message: 'internal error', requestId };
}

export function errorBody(mapped: MappedError): { error: { code: string; message: string; request_id?: string } } {
  const error: { code: string; message: string; request_id?: string } = {
    code: mapped.code,
    message: mapped.message,
  };
  if (mapped.requestId) error.request_id = mapped.requestId;
  return { error };
}
