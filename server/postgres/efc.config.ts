import type { EFCConfig } from 'express-file-cluster';

export function validateTarget(input: string | undefined): URL {
  if (!input) throw new Error('Explicit PostgreSQL test target required');
  let url: URL;
  try { url = new URL(input); } catch { throw new Error('Invalid PostgreSQL target'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)
    || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    || !/^\/aradhana_pg_test(?:_[a-z0-9_]+)?$/.test(url.pathname)
    || [...url.searchParams.keys()].some(key => key !== 'options')
    || (url.searchParams.has('options') && !/^-c search_path=aradhana_pg_test_[a-f0-9]{32}$/.test(url.searchParams.get('options')!))) {
    throw new Error('Unsafe PostgreSQL test target');
  }
  return url;
}

export function foundationConfig(): EFCConfig {
  const url = validateTarget(process.env.ARADHANA_FOUNDATION_POSTGRES_URL);
  const fixtureSync = process.env.ARADHANA_OWNED_FIXTURE_PROBE_SYNC === 'true';
  if (fixtureSync && !url.searchParams.has('options')) throw new Error('Probe sync requires owned fixture');
  return {
    database: 'postgresql', databaseUrl: url.href,
    databasePool: { max: 2, idleTimeoutMs: 5000, connectionTimeoutMs: 3000, preparedStatements: { max: 20 } },
    cluster: false, tasks: false, cache: false, dashboard: false, websocket: false,
    autoSync: fixtureSync, port: 0, logging: false, cors: false,
  };
}
