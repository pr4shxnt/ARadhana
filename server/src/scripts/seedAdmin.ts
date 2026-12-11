import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { seedAdminAccount, withScriptPool, type SeedAdminResult } from '../lib/seedRuntime.js';

export async function runSeedAdmin(
  env: Record<string, string | undefined> = process.env,
): Promise<SeedAdminResult> {
  return withScriptPool((pool) => seedAdminAccount(pool, env), env);
}

const isEntrypoint =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]!) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  if (!process.env.DATABASE_URL && process.env.NODE_ENV !== 'test' && !process.env.VITEST) {
    process.loadEnvFile?.();
  }
  runSeedAdmin(process.env)
    .then((result) => {
      // Never print passwords, hashes, tokens, or connection URLs.
      console.log(
        `[seed:admin] ${result.created ? 'created' : 'preserved'} admin ${result.email} (id: ${result.id})`,
      );
    })
    .catch((err) => {
      console.error('[seed:admin] Failed:', err instanceof Error ? err.message : err);
      process.exitCode = 1;
    });
}
