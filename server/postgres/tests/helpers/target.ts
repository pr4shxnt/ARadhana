import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { validateTarget } from '../../efc.config.js';

export interface PgClient {
  connect(): Promise<void>;
  query(sql: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
  end(): Promise<void>;
}
const { Client } = createRequire(import.meta.url)('pg') as {
  Client: new (config: { connectionString: string; connectionTimeoutMillis: number; query_timeout: number }) => PgClient;
};
export async function connectTarget(input: string) {
  const url = validateTarget(input);
  const client = new Client({ connectionString: url.href, connectionTimeoutMillis: 3000, query_timeout: 5000 });
  try { await client.connect(); return client; }
  catch (error) { await client.end().catch(() => {}); throw error; }
}
export interface OwnedFixture {
  readonly parentUrl: string;
  readonly url: string;
  readonly schema: string;
  readonly owner: string;
  cleanup(): Promise<void>;
}
export async function cleanupFixture(fixture: OwnedFixture): Promise<void> {
  const parent = validateTarget(fixture.parentUrl);
  const url = validateTarget(fixture.url);
  if (parent.search || !/^[a-f0-9]{32}$/.test(fixture.owner)
    || fixture.schema !== `aradhana_pg_test_${fixture.owner}`
    || url.searchParams.get('options') !== `-c search_path=${fixture.schema}`) throw new Error('Fixture identity mismatch');
  url.search = '';
  if (url.href !== parent.href) throw new Error('Fixture database mismatch');
  const client = await connectTarget(parent.href);
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [fixture.schema]);
    const found = await client.query(`SELECT obj_description(n.oid, 'pg_namespace') AS marker,
      pg_get_userbyid(n.nspowner) = current_user AS owned,
      current_database() AS database FROM pg_namespace n WHERE n.nspname=$1`, [fixture.schema]);
    if (found.rows.length) {
      const row = found.rows[0];
      if (row.marker !== fixture.owner || row.owned !== true || `/${row.database}` !== parent.pathname) throw new Error('Fixture ownership mismatch');
      await client.query(`DROP SCHEMA "${fixture.schema}" CASCADE`);
    }
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { await client.end(); }
}
export async function ownedFixture(afterCreate?: (schema: string) => Promise<void>): Promise<OwnedFixture> {
  const parent = validateTarget(process.env.ARADHANA_TEST_POSTGRES_URL);
  if (parent.search) throw new Error('Fixture parent must not select a schema');
  const owner = randomUUID().replaceAll('-', '');
  const schema = `aradhana_pg_test_${owner}`;
  const client = await connectTarget(parent.href);
  try {
    await client.query('BEGIN');
    await client.query(`CREATE SCHEMA "${schema}"`);
    await afterCreate?.(schema);
    await client.query(`COMMENT ON SCHEMA "${schema}" IS '${owner}'`);
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { await client.end(); }
  const url = new URL(parent);
  url.searchParams.set('options', `-c search_path=${schema}`);
  const fixture: OwnedFixture = { parentUrl: parent.href, url: url.href, owner, schema,
    cleanup: () => cleanupFixture(fixture) };
  return Object.freeze(fixture);
}
