import { randomUUID } from 'node:crypto';

export class DomainError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = new.target.name;
    this.status = status;
    this.code = code;
  }
}

export class InvalidState extends DomainError {
  constructor(message: string) {
    super(409, 'invalid_state', message);
  }
}

export class NotFound extends DomainError {
  constructor(message: string) {
    super(404, 'not_found', message);
  }
}

export class Conflict extends DomainError {
  constructor(message: string) {
    super(409, 'conflict', message);
  }
}

export class Forbidden extends DomainError {
  constructor(message: string) {
    super(403, 'forbidden', message);
  }
}

export class Unauthorized extends DomainError {
  constructor(message: string) {
    super(401, 'unauthorized', message);
  }
}

export class Validation extends DomainError {
  constructor(message: string, code = 'invalid_input') {
    super(422, code, message);
  }
}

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
