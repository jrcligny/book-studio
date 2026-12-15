import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { GitOptions } from './types.ts';

function quoteArg(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/** Copy a key or known_hosts value to a mode-0600 file in cacheDir. Accepts a path or inline text. */
function materializeCredential(value: string | undefined, name: string, cacheDir: string): string | undefined {
  if (!value) return undefined;
  mkdirSync(cacheDir, { recursive: true });
  const dest = join(cacheDir, name);
  let body: string;
  if (existsSync(value)) body = readFileSync(value, 'utf8');
  else if (value.startsWith('/') || value.startsWith('~')) throw new Error(`${name} path does not exist`);
  else body = value;
  if (!body.endsWith('\n')) body += '\n';
  writeFileSync(dest, body, { mode: 0o600 });
  chmodSync(dest, 0o600);
  return dest;
}

/**
 * Environment for one git child process. When the base environment has no usable
 * GIT_CONFIG_GLOBAL, the child gets one in cacheDir; the caller's environment is not changed.
 */
export function gitEnv(opts: GitOptions): NodeJS.ProcessEnv {
  const base = opts.env ?? process.env;
  const env: NodeJS.ProcessEnv = { ...base, GIT_TERMINAL_PROMPT: '0' };
  const currentConfig = base.GIT_CONFIG_GLOBAL;
  if (!currentConfig || !existsSync(currentConfig)) {
    mkdirSync(opts.cacheDir, { recursive: true });
    const file = join(opts.cacheDir, 'gitconfig');
    if (!existsSync(file)) writeFileSync(file, '');
    env.GIT_CONFIG_GLOBAL = file;
  }
  const deployKey = materializeCredential(opts.deployKey, 'books_deploy_key', opts.cacheDir);
  const knownHosts = materializeCredential(opts.knownHosts, 'books_known_hosts', opts.cacheDir);
  if (deployKey) {
    const known = knownHosts
      ? `-o UserKnownHostsFile=${quoteArg(knownHosts)} -o StrictHostKeyChecking=yes`
      : '-o StrictHostKeyChecking=accept-new';
    env.GIT_SSH_COMMAND = `ssh -i ${quoteArg(deployKey)} -o IdentitiesOnly=yes ${known}`;
  }
  return env;
}
