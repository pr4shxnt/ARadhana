import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PASHUPATI_TOUR, upsertSeedContent, withScriptPool, type SeedContentSummary } from '../lib/seedRuntime.js';

export async function runSeedPashupati(
  env: Record<string, string | undefined> = process.env,
): Promise<SeedContentSummary> {
  return withScriptPool((pool) => upsertSeedContent(pool, [PASHUPATI_TOUR]), env);
}

const isEntrypoint =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]!) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  if (!process.env.DATABASE_URL && process.env.NODE_ENV !== 'test' && !process.env.VITEST) {
    process.loadEnvFile?.();
  }
  runSeedPashupati(process.env)
    .then((summary) => {
      console.log('[seed:pashupati] Done:', JSON.stringify(summary));
    })
    .catch((err) => {
      console.error('[seed:pashupati] Failed:', err instanceof Error ? err.message : err);
      process.exitCode = 1;
    });
}
