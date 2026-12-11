import { ignite, getDbClient } from 'express-file-cluster';
import config from '../../dist/efc.config.js';
const server = await ignite({ ...config, port: 0, cluster: false, workers: 1,
  autoSync: false, tasks: false, cache: false, dashboard: false, websocket: false,
  logging: false, cors: false });
process.send({ port: server.address().port });
process.on('message', async () => {
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  await getDbClient().end();
  process.exit(0);
});
