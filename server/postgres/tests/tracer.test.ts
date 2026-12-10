import { expect, test } from 'vitest';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { validateTarget } from '../efc.config.js';

// A small structural port avoids adding an unreviewed declaration dependency.
interface PgClient {
  connect(): Promise<void>;
  query(sql: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
  end(): Promise<void>;
}
const { Client } = createRequire(import.meta.url)('pg') as {
  Client: new (config: { connectionString: string; connectionTimeoutMillis: number; query_timeout: number }) => PgClient;
};
async function ownedFixture() {
  const url = validateTarget(process.env.ARADHANA_TEST_POSTGRES_URL);
  if (url.search) throw new Error('Fixture parent must not select a schema');
  const client = new Client({ connectionString: url.href, connectionTimeoutMillis: 3000, query_timeout: 5000 });
  await client.connect();
  const owner = randomUUID().replaceAll('-', '');
  const schema = `aradhana_pg_test_${owner}`;
  try {
    await client.query('BEGIN');
    await client.query(`CREATE SCHEMA "${schema}"`);
    await client.query(`COMMENT ON SCHEMA "${schema}" IS '${owner}'`);
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); await client.end(); throw error; }
  const fixtureUrl = new URL(url);
  fixtureUrl.searchParams.set('options', `-c search_path=${schema}`);
  return { url: fixtureUrl.href, async cleanup() {
    try {
      const found = await client.query('SELECT obj_description(oid, \'pg_namespace\') AS owner FROM pg_namespace WHERE nspname=$1', [schema]);
      if (found.rows[0]?.owner !== owner) throw new Error('Fixture ownership mismatch');
      await client.query(`DROP SCHEMA "${schema}" CASCADE`);
    } finally { await client.end(); }
  } };
}
const cwd = fileURLToPath(new URL('..', import.meta.url));
async function start(url: string | undefined, sync = true) {
  const child = fork(fileURLToPath(new URL('../src/index.ts', import.meta.url)), [], {
    cwd, execArgv: ['--import', 'tsx'], silent: true,
    env: { PATH: process.env.PATH, NODE_ENV: 'test',
      ...(url ? { ARADHANA_FOUNDATION_POSTGRES_URL: url } : {}),
      ARADHANA_OWNED_FIXTURE_PROBE_SYNC: String(sync), ARADHANA_FOUNDATION_TRACER: 'true' },
  });
  let output = '';
  child.stdout!.on('data', chunk => { output += chunk; });
  child.stderr!.on('data', chunk => { output += chunk; });
  const exited = once(child, 'exit');
  const deadline = setTimeout(() => child.kill('SIGKILL'), 12_000);
  const ready = Promise.race([
    once(child, 'message').then(([message]) => message as { kind: string; port: number; record?: { id: string; latitude: number }; budgets?: unknown }),
    exited.then(() => undefined),
  ]);
  return { child, ready, output: () => output, async stop() {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
    const result = await exited;
    clearTimeout(deadline);
    return result;
  } };
}

test('tracer runtime round-trips a numeric UUID record through public ignite and closes resources', async () => {
  const fixture = await ownedFixture();
  let processHandle: Awaited<ReturnType<typeof start>> | undefined;
  try {
    processHandle = await start(fixture.url);
    const ready = await processHandle.ready;
    expect(ready, processHandle.output()).toBeDefined();
    expect(ready?.record?.latitude).toBe(27.7172);
    expect(ready?.record?.id).toMatch(/^[0-9a-f-]{36}$/);
    const response = await fetch(`http://127.0.0.1:${ready!.port}/foundation-unknown`);
    expect(response.status).toBe(404);
    expect(await processHandle.stop()).toEqual([0, null]);
  } finally { await processHandle?.stop(); await fixture.cleanup(); }
});

test('tracer runtime rejects absent and unsafe targets before boot', async () => {
  for (const target of [undefined, 'postgres://localhost/retained', 'postgres://example.com/aradhana_pg_test', 'mongodb://localhost/aradhana_pg_test']) {
    const processHandle = await start(target);
    expect(await processHandle.ready).toBeUndefined();
    expect(await processHandle.stop()).toEqual([1, null]);
    expect(processHandle.output()).toContain('Foundation bootstrap failed');
  }
});

test('tracer runtime repeated owned cleanup is safe', async () => {
  const fixture = await ownedFixture();
  await fixture.cleanup();
  await expect(fixture.cleanup()).resolves.toBeUndefined();
});
