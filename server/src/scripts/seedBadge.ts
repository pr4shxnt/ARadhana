import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { seedPlaceBadge, withScriptPool, type SeedBadgeResult } from '../lib/seedRuntime.js';

export async function runSeedBadge(
  env: Record<string, string | undefined> = process.env,
): Promise<SeedBadgeResult> {
  return withScriptPool((pool) => seedPlaceBadge(pool, env), env);
}

const isEntrypoint =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]!) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  if (!process.env.DATABASE_URL && process.env.NODE_ENV !== 'test' && !process.env.VITEST) {
    process.loadEnvFile?.();
  }
  runSeedBadge(process.env)
    .then((result) => {
      if (!result.updated) {
        console.log('[seed:badge] No visiting places found — create one first.');
        return;
      }
      console.log(`[seed:badge] Badge set on "${result.placeName}" (id: ${result.placeId})`);
    })
    .catch((err) => {
      console.error('[seed:badge] Failed:', err instanceof Error ? err.message : err);
      process.exitCode = 1;
    });
}
