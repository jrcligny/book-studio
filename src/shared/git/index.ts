// Read-only git mirror of the books repository. Configuration comes in as parameters; process.env is never changed.
export { ensureBooksCheckout } from './checkout.ts';
export { GitMirror } from './mirror.ts';
export { DEFAULT_BOOKS_REMOTE } from './types.ts';
export type { CheckoutOptions, CheckoutState, CommitInfo, GitOptions, NameStatus } from './types.ts';
