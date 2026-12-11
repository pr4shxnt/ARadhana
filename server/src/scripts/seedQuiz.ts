import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SAMPLE_TOURS, upsertSeedContent, withScriptPool, type SeedContentSummary } from '../lib/seedRuntime.js';

export async function runSeedQuiz(
  env: Record<string, string | undefined> = process.env,
): Promise<SeedContentSummary> {
  return withScriptPool((pool) => upsertSeedContent(pool, SAMPLE_TOURS), env);
}

const isEntrypoint =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]!) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  if (!process.env.DATABASE_URL && process.env.NODE_ENV !== 'test' && !process.env.VITEST) {
    process.loadEnvFile?.();
  }
  runSeedQuiz(process.env)
    .then((summary) => {
      console.log('[seed:quiz] Done:', JSON.stringify(summary));
    })
    .catch((err) => {
      console.error('[seed:quiz] Failed:', err instanceof Error ? err.message : err);
      process.exitCode = 1;
    });
}
