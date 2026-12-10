import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { ownedFixture, connectTarget, type PgClient } from './target.js';

export const foundationRoot = fileURLToPath(new URL('../..', import.meta.url));
export async function efc(url: string, args: string[], extraEnv: Record<string, string> = {}) {
  return promisify(execFile)(process.execPath, ['scripts/efc.mjs', ...args], {
    cwd: foundationRoot, timeout: 25_000, maxBuffer: 2_000_000,
    env: { PATH: process.env.PATH, NODE_ENV: 'test', ARADHANA_FOUNDATION_POSTGRES_URL: url, ...extraEnv },
  });
}
export async function modelCheck(url: string, code: string) {
  const program = `import assert from 'node:assert/strict';
    import {ignite,getDbClient} from 'express-file-cluster';
    import {foundationConfig} from './efc.config.ts';
    const server=await ignite(foundationConfig());
    try { ${code} } finally {
      if(server) await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));
      await getDbClient().end();
    }`;
  return promisify(execFile)(process.execPath, ['--import', 'tsx', '--input-type=module', '--eval', program], {
    cwd: foundationRoot, timeout: 15_000, maxBuffer: 1_000_000,
    env: { PATH: process.env.PATH, NODE_ENV: 'test', ARADHANA_FOUNDATION_POSTGRES_URL: url },
  });
}
export async function graph(db: PgClient) {
  const user = await insert(db, 'users', { name: 'Visitor', email: 'v@example.test', password: 'hash', role: 'user', isVerified: true, isActive: true });
  const place = await insert(db, 'places', { name: 'Campus', description: 'Tour', lat: 27.7, long: 85.3, visit_threshold_meters: 10, visitor_count: 0 });
  const waypoint = await insert(db, 'waypoints', { place: place.id, name: 'Gate', description: 'Gate', type: 'milestone', lat: 27.7, long: 85.3, index: 0 });
  return { user, place, waypoint };
}
export async function quizGraph(db: PgClient, place: unknown) {
  await db.query('BEGIN');
  try {
    const quiz = await insert(db, 'quizes', { place });
    const snapshot = [];
    for (let index = 0; index < 5; index++) {
      const question = await insert(db, 'questions', { quiz: quiz.id, index, question: `Question ${index}`, correct_index: 1 });
      for (let option = 0; option < 2; option++) await insert(db, 'options', { question: question.id, index: option, label: `Option ${option}` });
      snapshot.push({ question: `Question ${index}`, options: ['Option 0', 'Option 1'], correct_index: 1 });
    }
    await db.query('COMMIT');
    return { quiz, snapshot };
  } catch (error) { await db.query('ROLLBACK'); throw error; }
}
export async function catalog(db: PgClient, tables: string[]) {
  const result = await db.query(`SELECT conname, convalidated, contype FROM pg_constraint c JOIN pg_namespace n ON n.oid=c.connamespace WHERE n.nspname=current_schema() AND contype IN ('f','c')`);
  if (!result.rows.length || result.rows.some(row => !row.convalidated)) throw new Error('Unvalidated constraints');
  return (await db.query(`SELECT table_name, column_name, is_nullable, data_type FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=ANY($1)`, [tables])).rows;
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
  if (!/^[a-z]+$/.test(table) || Object.keys(data).some(key => !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(key))) throw new Error('Invalid test identifier');
  const keys = Object.keys(data);
  const values = Object.values(data).map(value => Array.isArray(value) ? JSON.stringify(value) : value);
  return (await db.query(`INSERT INTO "${table}" (${keys.map(key => `"${key}"`).join(',')}) VALUES (${keys.map((_, i) => `$${i+1}`).join(',')}) RETURNING *`, values)).rows[0]!;
}
