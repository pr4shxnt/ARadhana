import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { ownedFixture, connectTarget, type PgClient } from './target.js';

export const foundationRoot = fileURLToPath(new URL('../..', import.meta.url));
export async function efc(url: string, args: string[]) {
  return promisify(execFile)(process.execPath, ['scripts/efc.mjs', ...args], {
    cwd: foundationRoot, timeout: 25_000, maxBuffer: 2_000_000,
    env: { PATH: process.env.PATH, NODE_ENV: 'test', ARADHANA_FOUNDATION_POSTGRES_URL: url },
  });
}
export async function migrated() {
  const fixture = await ownedFixture();
  try {
    await efc(fixture.url, ['migrate']);
    const db = await connectTarget(fixture.url);
    return { ...fixture, db, async close() { await db.end(); await fixture.cleanup(); } };
  } catch (error) { await fixture.cleanup(); throw error; }
}
export async function insert(db: PgClient, table: string, data: Record<string, unknown>) {
  if (!/^[a-z]+$/.test(table) || Object.keys(data).some(key => !/^[a-zA-Z_]+$/.test(key))) throw new Error('Invalid test identifier');
  const keys = Object.keys(data);
  const values = Object.values(data).map(value => Array.isArray(value) ? JSON.stringify(value) : value);
  return (await db.query(`INSERT INTO "${table}" (${keys.map(key => `"${key}"`).join(',')}) VALUES (${keys.map((_, i) => `$${i+1}`).join(',')}) RETURNING *`, values)).rows[0]!;
}
