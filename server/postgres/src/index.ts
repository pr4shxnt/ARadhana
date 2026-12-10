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
  let record: FoundationProbe | undefined;
  if (process.env.ARADHANA_FOUNDATION_TRACER === 'true') {
    const created = await FoundationProbe.create({ data: { latitude: 27.7172, longitude: 85.324 } });
    record = await FoundationProbe.findUnique({ where: { id: created.id } }) ?? undefined;
  }
  const address = server.address();
  process.send?.({ kind: 'ready', port: typeof address === 'object' ? address?.port : undefined, record,
    budgets: { pool: config.databasePool, tasks: config.tasks, cache: config.cache, cluster: config.cluster, autoSync: config.autoSync } });
  process.once('SIGTERM', () => { void stop().then(() => process.exit(0), () => process.exit(1)); });
  process.once('SIGINT', () => { void stop().then(() => process.exit(0), () => process.exit(1)); });
}
main().catch(async () => { await stop().catch(() => {}); console.error('Foundation bootstrap failed'); process.exit(1); });
