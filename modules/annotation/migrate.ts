/** One-off migration. Startup runs the same step; this is for a manual rerun. */
import { assertRuntime, config } from './src/lib/config.ts';
import { closePool, migrate } from './src/lib/db.ts';

const cfg = config();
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
