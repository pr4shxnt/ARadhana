import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const cwd = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const allowed = args.join(' ');
if (!/^(migrate|status|rollback(?: --steps [1-9][0-9]?)?|generate --verify|generate [a-z][a-z0-9_]* --tighten(?: --verify)?|sync --dry-run --exit-code|seed(?: (?:content|admin))?)$/.test(allowed)) {
  console.error('Unsupported foundation EFC command or flags');
  process.exit(1);
}
let url;
try {
  if (!process.env.ARADHANA_FOUNDATION_POSTGRES_URL) throw new Error();
  url = new URL(process.env.ARADHANA_FOUNDATION_POSTGRES_URL);
  if (!['postgres:', 'postgresql:'].includes(url.protocol)
    || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    || !/^\/aradhana_pg_test(?:_[a-z0-9_]+)?$/.test(url.pathname)
    || [...url.searchParams.keys()].some(key => key !== 'options')
    || !/^-c search_path=aradhana_pg_test_[a-f0-9]{32}$/.test(url.searchParams.get('options') ?? '')) throw new Error();
} catch {
  console.error('Explicit owned loopback PostgreSQL foundation fixture required');
  process.exit(1);
}
const { Client } = require('pg');
const client = new Client({ connectionString: url.href, connectionTimeoutMillis: 3000, query_timeout: 3000 });
try {
  await client.connect();
  const schema = url.searchParams.get('options').slice('-c search_path='.length);
  const result = await client.query(`SELECT current_database() AS database, current_schema() AS schema,
    obj_description(oid, 'pg_namespace') AS marker, pg_get_userbyid(nspowner)=current_user AS owned
    FROM pg_namespace WHERE nspname=$1`, [schema]);
  const row = result.rows[0];
  if (!row || row.schema !== schema || `/${row.database}` !== url.pathname
    || row.marker !== schema.slice('aradhana_pg_test_'.length) || row.owned !== true) throw new Error();
} catch {
  console.error('Foundation fixture identity/ownership check failed');
  process.exitCode = 1;
} finally { await client.end(); }
if (process.exitCode) process.exit(process.exitCode);

// The public package's documented executable; no shell and no caller-selected SQL.
const executable = path.join(path.dirname(require.resolve('express-file-cluster')), 'cli/index.js');
const seedEnv = args[0] === 'seed'
  ? Object.fromEntries(
      ['SEED_ADMIN_EMAIL', 'SEED_ADMIN_NAME', 'SEED_ADMIN_PASSWORD']
        .filter((key) => process.env[key] !== undefined)
        .map((key) => [key, process.env[key]]),
    )
  : {};
const child = spawn(process.execPath, [executable, 'db', ...args], {
  cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
  env: { PATH: process.env.PATH, NODE_ENV: 'test', DATABASE_URL: url.href, ...seedEnv },
});
const secrets = [url.href, url.password, decodeURIComponent(url.password), process.env.SEED_ADMIN_PASSWORD].filter(Boolean);
function redact(chunk) {
  let result = String(chunk);
  for (const secret of secrets) result = result.replaceAll(secret, '[redacted]');
  return result;
}
child.stdout.on('data', chunk => process.stdout.write(redact(chunk)));
child.stderr.on('data', chunk => process.stderr.write(redact(chunk)));
let interrupted = false;
function terminate() {
  interrupted = true;
  try { process.kill(-child.pid, 'SIGTERM'); } catch { /* already exited */ }
  setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already exited */ } }, 1000).unref();
}
const deadline = setTimeout(terminate, 15_000);
process.once('SIGTERM', terminate);
process.once('SIGINT', terminate);
child.once('error', () => { clearTimeout(deadline); console.error('Foundation EFC child failed'); process.exitCode = 1; });
child.once('exit', (code) => { clearTimeout(deadline); process.exitCode = interrupted ? 1 : (code ?? 1); });
