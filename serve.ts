/**
 * Production entry: refuse a bad auth mode, clone an empty books checkout, migrate, then listen.
 * The Astro server binds HOST (default from the image: 0.0.0.0) and PORT (default 3000).
 */
import { assertRuntime } from './src/config/config.ts';
import { provisionBooks } from './src/modules/annotation/infrastructure/books.ts';
import { migrate } from './src/modules/annotation/infrastructure/db.ts';
import { initConfig } from './src/config/runtime.ts';

const cfg = initConfig();
try {
  assertRuntime(cfg);
  const state = provisionBooks(cfg);
  console.log(`books checkout: ${state} at ${cfg.booksPath} (ref ${cfg.booksBranch})`);
  await migrate(cfg);
  console.log(`annotation service uid ${process.getuid?.() ?? 'unknown'} auth ${cfg.authMode}`);
} catch (err) {
  console.error((err as Error).message);
  process.exit(1);
}

// A variable keeps tsc from resolving the build output, which exists only after astro build.
const entry = './dist/server/entry.mjs';
await import(entry);
