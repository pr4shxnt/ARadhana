import { ignite, getDbClient } from 'express-file-cluster';
import config from '../../dist/efc.config.js';
import { setEnqueueImpl } from 'express-file-cluster/tasks';
import { attachPathfinderWebSocketServer } from '../../dist/src/ws/pathfinder.js';
const server = await ignite({ ...config, port: 0, cluster: false, workers: 1,
  autoSync: false, tasks: false, cache: false, dashboard: false, websocket: false,
  logging: false, cors: process.env.CORS_ORIGINS ? config.cors : false });
// External email delivery is a captured boundary; HTTP handlers and PostgreSQL stay real.
setEnqueueImpl(async (name, payload) => { process.send({ email: { name, payload } }); });
attachPathfinderWebSocketServer(server);
process.send({ port: server.address().port });
process.on('message', async () => {
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  await getDbClient().end();
  process.exit(0);
});
