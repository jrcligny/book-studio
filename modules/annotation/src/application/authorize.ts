import type { Principal } from '../domain/principal.ts';
import { Forbidden } from '../domain/errors.ts';

const HUMAN_WRITE = new Set(['created', 'commented', 'status_changed', 'resolved', 'reopened', 'triaged', 'recategorized', 'reanchored']);

export function authorize(principal: Principal, action: string): void {
  const role = principal.role;
  if (action === 'read') return read(role);
  if (action === 'export') return canExport(role);
  if (action === 'reconcile') return reconcile(role);
  if (action === 'manage_keys') return keys(role);
  if (action === 'created') return create(role);
  if (action === 'commented' || action === 'verdict') return comment(role);
  if (action === 'start_batch' || action === 'status_changed') return batch(role);
  if (HUMAN_WRITE.has(action) && ['resolved', 'reopened', 'triaged', 'recategorized'].includes(action)) return human(role);
  if (action === 'reanchored') return reanchor(role);
  throw new Forbidden(`not allowed: ${action}`);
}

function read(role: Principal['role']): void {
  if (role === 'notifier') throw new Forbidden('notifier cannot read annotations');
}

function canExport(role: Principal['role']): void {
  if (role === 'viewer' || role === 'notifier') throw new Forbidden('export is not allowed');
}

function reconcile(role: Principal['role']): void {
  if (role === 'reviewer' || role === 'notifier') return;
  throw new Forbidden('reconcile is not allowed');
}

function keys(role: Principal['role']): void {
  if (role === 'reviewer') return;
  throw new Forbidden('only a reviewer manages API keys');
}

function create(role: Principal['role']): void {
  if (role === 'reviewer') return;
  throw new Forbidden('only a reviewer creates annotations in the MVP');
}

function comment(role: Principal['role']): void {
  if (role === 'reviewer' || role === 'ai-judge' || role === 'ai-writer') return;
  throw new Forbidden('comment is not allowed');
}

function batch(role: Principal['role']): void {
  if (role === 'reviewer' || role === 'ai-writer') return;
  throw new Forbidden('batch start is not allowed');
}

function human(role: Principal['role']): void {
  if (role === 'reviewer') return;
  throw new Forbidden('only a human reviewer can do that');
}

function reanchor(role: Principal['role']): void {
  if (role === 'reviewer') return;
  throw new Forbidden('manual re-anchor is human only');
}
