/** Composition root. The interface reaches Postgres and git only through this module. */
export { annotationRepo, booksSource, historySource } from './infrastructure/adapters.ts';
export {
  booksCheckoutReady,
  categoriesAt,
  clearTreeCache,
  locate,
  mirrorOf,
  provisionBooks,
  readSource,
  treeAt,
} from './infrastructure/books.ts';
export { closePool, ensureReady, getPool, migrate, ping, resetDatabase, withTx } from './infrastructure/db.ts';
export { createAnnotation, postEvent, recordVerdict, startBatch } from './compose/actions.ts';
export { authenticateApiKey, createApiKey, listApiKeys, revokeApiKey } from './compose/keys.ts';
export type { ApiKeyRole } from './compose/keys.ts';
export { reconcile, repoStatus, shouldSkipTriage } from './compose/reconcile.ts';
export type { ReconcileBody } from './compose/reconcile.ts';
