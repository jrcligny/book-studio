/** One-off migration. Startup runs the same step; this is for a manual rerun. */
import { assertRuntime } from './src/lib/config.ts';
import { closePool, migrate } from './src/lib/db.ts';
import { initConfig } from './src/lib/runtime.ts';

const cfg = initConfig();
try {
  assertRuntime(cfg);
  await migrate(cfg);
  console.log('migrations applied');
} catch (err) {
  console.error((err as Error).message);
  process.exitCode = 1;
} finally {
  await closePool();
}
