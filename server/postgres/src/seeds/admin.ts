import bcrypt from 'bcrypt';
import type { MigrationContext } from 'express-file-cluster';
import type { SeedPool } from '../lib/seedContent.js';

export interface SeedAdminResult {
  created: boolean;
  id: string;
  email: string;
}

export async function seedAdmin(
  pool: SeedPool,
  env: Record<string, string | undefined> = process.env,
): Promise<SeedAdminResult> {
  const rawEmail = env.SEED_ADMIN_EMAIL?.trim().toLowerCase() ?? '';
  const rawName = env.SEED_ADMIN_NAME?.trim() ?? '';
  const rawPassword = env.SEED_ADMIN_PASSWORD ?? '';

  if (!rawEmail || !rawEmail.includes('@')) {
    throw new Error('SEED_ADMIN_EMAIL must be a valid non-empty email address');
  }

  const conn = await pool.connect();
  try {
    await conn.query('BEGIN');
    await conn.query(`SELECT pg_advisory_xact_lock(hashtext('aradhana_seed_admin'))`);

    const existing = (
      await conn.query(`SELECT id, email FROM admins WHERE email = $1`, [rawEmail])
    ).rows[0];
    if (existing) {
      // Preserve existing admin credentials, name, role, and permissions unconditionally.
      await conn.query('COMMIT');
      return { created: false, id: String(existing.id), email: String(existing.email) };
    }

    if (!rawName) {
      throw new Error('SEED_ADMIN_NAME is required when creating a new admin account');
    }
    if (rawPassword.trim().length < 8) {
      throw new Error('SEED_ADMIN_PASSWORD (at least 8 non-whitespace characters) is required when creating a new admin account');
    }

    const hashed = await bcrypt.hash(rawPassword, 10);
    const inserted = (
      await conn.query(
        `INSERT INTO admins (name, email, password, role, permissions, "isActive", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, 'admin', $4, true, now(), now())
         RETURNING id, email`,
        [rawName, rawEmail, hashed, ['*']],
      )
    ).rows[0]!;
    await conn.query('COMMIT');
    return { created: true, id: String(inserted.id), email: String(inserted.email) };
  } catch (error) {
    await conn.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    conn.release?.();
  }
}

export default async function seed({ db }: MigrationContext): Promise<void> {
  const result = await seedAdmin(db as SeedPool);
  // Never print passwords, hashes, tokens, or connection URLs.
  console.log(`[seed:admin] ${result.created ? 'created' : 'preserved'} admin ${result.email} (${result.id})`);
}
