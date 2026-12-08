import { ulid } from 'ulid';

const ULID_RE = /^[0-9A-HJKMNP-TV-Z]{26}$/;

export function newId(): string {
  return ulid();
}

export function isUlid(value: string): boolean {
  return ULID_RE.test(value);
}
