import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ORCHID_TOUR, upsertSeedContent, withScriptPool, type SeedContentSummary } from '../lib/seedRuntime.js';

export async function runSeedOrchid(
  env: Record<string, string | undefined> = process.env,
): Promise<SeedContentSummary> {
  return withScriptPool((pool) => upsertSeedContent(pool, [ORCHID_TOUR]), env);
}

const isEntrypoint =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]!) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  if (!process.env.DATABASE_URL && process.env.NODE_ENV !== 'test' && !process.env.VITEST) {
    process.loadEnvFile?.();
  }
  runSeedOrchid(process.env)
    .then((summary) => {
      console.log('[seed:orchid] Done:', JSON.stringify(summary));
    })
    .catch((err) => {
      console.error('[seed:orchid] Failed:', err instanceof Error ? err.message : err);
      process.exitCode = 1;
    });
}
