import { ignite, getDbClient } from 'express-file-cluster';
import type { Server } from 'node:http';
import { foundationConfig } from '../efc.config.js';
import { FoundationProbe } from './model/FoundationProbe.js';

let server: Server | undefined;
async function stop() {
  if (server) {
    server.closeIdleConnections();
    await new Promise<void>((resolve, reject) => server!.close(error => error ? reject(error) : resolve()));
  }
  const client = getDbClient();
  if (typeof client.end === 'function') await client.end();
}
async function main() {
  const config = foundationConfig();
  server = await ignite(config);
  if (!server) throw new Error('Foundation must run in one process');
  if (process.env.ARADHANA_FOUNDATION_TRACER === 'true') {
    const schema = new URL(config.databaseUrl!).searchParams.get('options')!.slice('-c search_path='.length);
    const client = getDbClient();
    if (typeof client.query !== 'function') throw new Error('Missing PostgreSQL client');
    const result = await client.query(`SELECT obj_description(oid, 'pg_namespace') AS marker,
      pg_get_userbyid(nspowner) = current_user AS owned FROM pg_namespace WHERE nspname = current_schema()`);
    if (result.rows[0]?.marker !== schema.slice('aradhana_pg_test_'.length) || result.rows[0]?.owned !== true) throw new Error('Probe fixture ownership mismatch');
  }
  let record: FoundationProbe | undefined;
  if (process.env.ARADHANA_FOUNDATION_TRACER === 'true') {
    const created = await FoundationProbe.create({ data: { latitude: 27.7172, longitude: 85.324 } });
    record = await FoundationProbe.findUnique({ where: { id: created.id } }) ?? undefined;
  }
  const address = server.address();
  const nativeOptions = getDbClient().options as Record<string, unknown>;
  process.send?.({ kind: 'ready', port: typeof address === 'object' ? address?.port : undefined, record,
    budgets: { pool: config.databasePool, tasks: config.tasks, cache: config.cache, cluster: config.cluster, autoSync: config.autoSync },
    runtimePool: { max: nativeOptions.max, idleTimeoutMillis: nativeOptions.idleTimeoutMillis, connectionTimeoutMillis: nativeOptions.connectionTimeoutMillis } });
  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    setTimeout(() => process.exit(1), 5000).unref();
    void stop().then(() => process.exit(0), () => process.exit(1));
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}
main().catch(async () => { await stop().catch(() => {}); console.error('Foundation bootstrap failed'); process.exit(1); });
