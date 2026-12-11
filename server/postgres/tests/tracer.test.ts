import { expect, test } from 'vitest';
import { fork, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { ownedFixture, cleanupFixture, connectTarget } from './helpers/target.js';

const cwd = fileURLToPath(new URL('..', import.meta.url));
async function start(url: string | undefined) {
  const child = fork(fileURLToPath(new URL('../src/index.ts', import.meta.url)), [], {
    cwd, execArgv: ['--import', 'tsx'], silent: true,
    env: { PATH: process.env.PATH, NODE_ENV: 'test',
      ...(url ? { ARADHANA_FOUNDATION_POSTGRES_URL: url } : {}),
      ARADHANA_FOUNDATION_TRACER: 'true' },
  });
  let output = '';
  child.stdout!.on('data', chunk => { output += chunk; });
  child.stderr!.on('data', chunk => { output += chunk; });
  const exited = once(child, 'exit');
  const deadline = setTimeout(() => child.kill('SIGKILL'), 12_000);
  const ready = Promise.race([
    once(child, 'message').then(([message]) => message as { kind: string; port: number; record?: { id: string; latitude: number }; budgets?: unknown; runtimePool?: unknown }),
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
    await cli(fixture.url, ['migrate']);
    processHandle = await start(fixture.url);
    const ready = await processHandle.ready;
    expect(ready, processHandle.output()).toBeDefined();
    expect(ready?.record?.latitude).toBe(27.7172);
    expect(ready?.record?.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(ready?.budgets).toEqual({ pool: { max: 2, idleTimeoutMs: 5000, connectionTimeoutMs: 3000, preparedStatements: { max: 20 } }, tasks: false, cache: false, cluster: false, autoSync: false });
    expect(ready?.runtimePool).toEqual({ max: 2, idleTimeoutMillis: 5000, connectionTimeoutMillis: 3000 });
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

test('tracer runtime concurrent owners preserve foreign sentinels and reject forged cleanup', async () => {
  const [first, second] = await Promise.all([ownedFixture(), ownedFixture()]);
  const client = await connectTarget(second.url);
  try {
    await client.query('CREATE TABLE sentinel (value integer NOT NULL)');
    await client.query('INSERT INTO sentinel VALUES (42)');
    await expect(cleanupFixture({ ...first, schema: second.schema, url: second.url })).rejects.toThrow('identity');
    await first.cleanup();
    expect((await client.query('SELECT value FROM sentinel')).rows).toEqual([{ value: 42 }]);
  } finally { await client.end(); await first.cleanup(); await second.cleanup(); }
});

test('tracer runtime missing or foreign marker blocks cleanup and probe sync', async () => {
  const fixture = await ownedFixture();
  const client = await connectTarget(fixture.parentUrl);
  try {
    for (const marker of ['NULL', "'foreign'"]) {
      await client.query(`COMMENT ON SCHEMA "${fixture.schema}" IS ${marker}`);
      await expect(fixture.cleanup()).rejects.toThrow('ownership');
      const processHandle = await start(fixture.url);
      expect(await processHandle.ready).toBeUndefined();
      expect(await processHandle.stop()).toEqual([1, null]);
    }
  } finally {
    await client.query(`COMMENT ON SCHEMA "${fixture.schema}" IS '${fixture.owner}'`);
    await client.end(); await fixture.cleanup();
  }
});

test('tracer runtime interruption during setup rolls back the partial schema', async () => {
  const child = fork(fileURLToPath(new URL('./helpers/target.ts', import.meta.url)), [], {
    cwd, execArgv: ['--import', 'tsx', '--input-type=module', '--eval',
      `import { ownedFixture } from './tests/helpers/target.ts'; await ownedFixture(async schema => { process.send({schema}); await new Promise(() => {}); });`],
    env: { PATH: process.env.PATH, ARADHANA_TEST_POSTGRES_URL: process.env.ARADHANA_TEST_POSTGRES_URL }, silent: true,
  });
  const exited = once(child, 'exit');
  const deadline = setTimeout(() => child.kill('SIGKILL'), 5000);
  try {
    const event = await Promise.race([once(child, 'message'), exited.then(() => { throw new Error('Interruption child failed'); })]);
    const { schema } = event[0] as { schema: string };
    child.kill('SIGKILL'); await exited;
    const client = await connectTarget(process.env.ARADHANA_TEST_POSTGRES_URL!);
    try { expect((await client.query('SELECT nspname FROM pg_namespace WHERE nspname=$1', [schema])).rows).toEqual([]); }
    finally { await client.end(); }
  } finally { clearTimeout(deadline); if (child.exitCode === null && child.signalCode === null) { child.kill('SIGKILL'); await exited; } }
});

test('tracer runtime normal boot never auto-creates probe schema and failed connections terminate', async () => {
  const fixture = await ownedFixture();
  try {
    const processHandle = await start(fixture.url);
    expect(await processHandle.ready).toBeUndefined();
    expect(await processHandle.stop()).toEqual([1, null]);
    const client = await connectTarget(fixture.url);
    try { expect((await client.query("SELECT tablename FROM pg_tables WHERE schemaname=current_schema()" )).rows).toEqual([]); }
    finally { await client.end(); }
    const url = new URL(fixture.url); url.port = '1';
    const failed = await start(url.href);
    expect(await failed.ready).toBeUndefined(); expect(await failed.stop()).toEqual([1, null]);
  } finally { await fixture.cleanup(); }
});

const execFileAsync = promisify(execFile);
async function cli(url: string | undefined, args: string[]) {
  return execFileAsync(process.execPath, ['scripts/efc.mjs', ...args], {
    cwd, timeout: 20_000, maxBuffer: 1_000_000,
    env: { PATH: process.env.PATH, NODE_ENV: 'test',
      ...(url ? { ARADHANA_FOUNDATION_POSTGRES_URL: url } : {}),
      DATABASE_URL: 'postgres://example.com/retained', MONGO_URI: 'mongodb://example.com/retained' },
  });
}

test('tracer cli isolated migration replay, verify and drift permit normal boot without auto-sync', async () => {
  const fixture = await ownedFixture();
  try {
    await cli(fixture.url, ['migrate']);
    await cli(fixture.url, ['migrate']);
    await cli(fixture.url, ['generate', '--verify']);
    await cli(fixture.url, ['sync', '--dry-run', '--exit-code']);
    const client = await connectTarget(fixture.url);
    try {
      const tables = (await client.query('SELECT tablename FROM pg_tables WHERE schemaname=current_schema() ORDER BY tablename')).rows.map(row => row.tablename);
      expect(tables).toContain('foundationprobes');
      expect(tables).toContain('efc_migrations');
      expect(tables).toEqual([
        'admins', 'efc_migrations', 'foundationprobes', 'importmanifests', 'legacymaps',
        'milestoneobservations', 'oauthaccounts', 'options', 'places', 'progresses', 'progresssteps',
        'questions', 'quizattempts', 'quizes', 'redemptions', 'rewardevents', 'roles',
        'sessions', 'sourcearchives', 'users', 'visits', 'wallets', 'waypoints',
      ]);
      const migrations = await client.query('SELECT * FROM efc_migrations');
      expect(migrations.rows).toHaveLength(4);
    } finally { await client.end(); }
    const processHandle = await start(fixture.url);
    const ready = await processHandle.ready;
    expect(ready, processHandle.output()).toBeDefined();
    expect(ready?.record?.latitude).toBe(27.7172);
    expect(ready?.budgets).toMatchObject({ autoSync: false });
    expect(await processHandle.stop()).toEqual([0, null]);
  } finally { await fixture.cleanup(); }
});

test('tracer cli rejects missing, unsafe targets and undocumented mutation commands', async () => {
  for (const url of [undefined, 'postgres://localhost/retained', 'postgres://example.com/aradhana_pg_test']) {
    await expect(cli(url, ['migrate'])).rejects.toMatchObject({ code: 1 });
  }
  const fixture = await ownedFixture();
  try {
    for (const args of [['sync'], ['studio', '--write'], ['migrate', '--database-url', 'postgres://localhost/retained'], ['generate', '--allow-drop']]) {
      await expect(cli(fixture.url, args)).rejects.toMatchObject({ code: 1 });
    }
  } finally { await fixture.cleanup(); }
});
