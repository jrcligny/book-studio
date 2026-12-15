/** Public books repository. Used when an empty BOOKS_PATH is cloned and BOOKS_REMOTE is unset. */
export const DEFAULT_BOOKS_REMOTE = 'https://github.com/jrcligny/ai-generated-books';

export interface GitOptions {
  /** Working clone or bare mirror. */
  path: string;
  /** Directory for the credential copies and the git config that marks the checkout safe. */
  cacheDir: string;
  branch?: string;
  /** When set, reconcile fetches this remote and resets the local branch to its tip. */
  remote?: string;
  /**
   * Read-only deploy key: an existing file path, or the PEM text itself.
   * Optional. The public HTTPS remote needs none.
   */
  deployKey?: string;
  /** known_hosts file path, or the file contents. Optional. */
  knownHosts?: string;
  /** Base environment for git child processes. Defaults to the process environment, which is never modified. */
  env?: Readonly<Record<string, string | undefined>>;
}

export interface CheckoutOptions extends GitOptions {
  /** When the directory has files but no .git, commit them in place. Development mounts only. */
  snapshotIfDirty?: boolean;
}

export type CheckoutState = 'cloned' | 'snapshot' | 'present';

export interface NameStatus {
  status: string;
  from: string;
  to?: string;
}

export interface CommitInfo {
  sha: string;
  message: string;
}
