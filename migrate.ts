/** One-off migration. Startup runs the same step; this is for a manual rerun. */
import { assertRuntime } from './src/config/config.ts';
import { closePool, migrate } from './src/modules/annotation/infrastructure/db.ts';
import { initConfig } from './src/config/runtime.ts';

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
