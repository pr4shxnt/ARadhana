import { ignite, gracefulShutdown } from "express-file-cluster";
import { attachPathfinderWebSocketServer } from "./ws/pathfinder.js";
import config from "../efc.config.js";

ignite(config)
  .then((server) => {
    // undefined in the cluster primary process — only real workers get a listening server.
    if (server) attachPathfinderWebSocketServer(server);
    gracefulShutdown(server);
  })
  .catch(console.error);
