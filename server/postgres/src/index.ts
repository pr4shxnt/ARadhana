import { ignite, getDbClient } from 'express-file-cluster';
import type { Server } from 'node:http';
import { foundationConfig } from '../efc.config.js';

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
  server = await ignite(foundationConfig());
  if (!server) throw new Error('Foundation must run in one process');
  const address = server.address();
  process.send?.({ kind: 'ready', port: typeof address === 'object' ? address?.port : undefined });
  process.once('SIGTERM', () => { void stop().then(() => process.exit(0), () => process.exit(1)); });
  process.once('SIGINT', () => { void stop().then(() => process.exit(0), () => process.exit(1)); });
}
main().catch(async () => { await stop().catch(() => {}); console.error('Foundation bootstrap failed'); process.exit(1); });
