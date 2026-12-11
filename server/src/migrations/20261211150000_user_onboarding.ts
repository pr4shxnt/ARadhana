import type { MigrationContext } from 'express-file-cluster';

/** Additive: existing identities, credentials, timestamps and history are preserved. */
export async function up({ db }: MigrationContext): Promise<void> {
  const client = await (db as unknown as { connect(): Promise<import('../lib/pgTx.js').PgConnection> }).connect();
  try {
    await client.query('BEGIN');
    await client.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS username text,
      ADD COLUMN IF NOT EXISTS phone text, ADD COLUMN IF NOT EXISTS "onboardingCompletedAt" timestamptz`);
    await client.query('CREATE UNIQUE INDEX IF NOT EXISTS users_username_key ON users (username)');
    for (const [name, expression] of [
      ['users_username_format', `username IS NULL OR (username = lower(username) AND username ~ '^[a-z0-9_]{3,30}$')`],
      ['users_phone_format', `phone IS NULL OR phone ~ '^\\+[0-9]{7,15}$'`],
      ['users_onboarding_complete', `"onboardingCompletedAt" IS NULL OR (name IS NOT NULL AND btrim(name) <> '' AND username IS NOT NULL AND phone IS NOT NULL)`],
    ]) {
      const exists = await client.query(`SELECT 1 FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname=current_schema() AND t.relname='users' AND c.conname=$1`, [name]);
      if (!exists.rowCount) await client.query(`ALTER TABLE users ADD CONSTRAINT "${name}" CHECK (${expression})`);
    }
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}

/** Destructive rollback: removes collected profile details. Never run on retained data. */
export async function down({ db }: MigrationContext): Promise<void> {
  await (db as unknown as import('../lib/pgTx.js').PgPool).query(`ALTER TABLE users
    DROP CONSTRAINT IF EXISTS users_onboarding_complete,
    DROP CONSTRAINT IF EXISTS users_phone_format,
    DROP CONSTRAINT IF EXISTS users_username_format,
    DROP COLUMN IF EXISTS "onboardingCompletedAt", DROP COLUMN IF EXISTS phone, DROP COLUMN IF EXISTS username`);
}
