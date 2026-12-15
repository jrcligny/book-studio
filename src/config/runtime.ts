import { config, type AppConfig } from './config.ts';

let current: AppConfig | undefined;

/** One config for the process. The first call reads the environment; later calls return that object. */
export function initConfig(): AppConfig {
  if (!current) current = config();
  return current;
}
