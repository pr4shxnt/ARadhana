import type { EFCConfig } from "express-file-cluster";

// The EFC CLI loads .env; runtime values must be passed to ignite explicitly.
const config: EFCConfig = {
  port: process.env.PORT ? Number(process.env.PORT) : 3000,
  database: "postgresql",
  databaseUrl: process.env.DATABASE_URL,
  autoSync: false,
  databasePool: { max: 2, idleTimeoutMs: 5000, connectionTimeoutMs: 3000, preparedStatements: { max: 20 } },
  jwtSecret: process.env.JWT_SECRET,
  authStrategy: "http-only",
  workers: 2,
  cors: {
    origin: process.env.CORS_ORIGINS?.split(",").map((origin) => origin.trim()).filter(Boolean) ?? [
      "http://localhost:5173",
      "http://127.0.0.1:5173",
      "https://q4n8mbr4-5173.inc1.devtunnels.ms",
      "https://d0b2-103-180-241-10.ngrok-free.app",
    ],
    credentials: true,
  },
  tasks: { backend: "bullmq", redisUrl: process.env.REDIS_URL, concurrency: 5 },
  globalMiddlewares: [],
};

export default config;
