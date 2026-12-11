import { connectTarget } from '../../postgres/tests/helpers/target.js';
import { up } from '../../src/migrations/20261211150000_user_onboarding.js';
import type { MigrationContext } from 'express-file-cluster';

/** Runtime-only additive schema; historical foundation tests keep their own registry. */
export async function applyRuntimeMigrations(url: string) {
  const db = await connectTarget(url);
  try { await up({ db: { connect: async () => ({ query: db.query.bind(db), release() {} }) } } as unknown as MigrationContext); }
  finally { await db.end(); }
}
