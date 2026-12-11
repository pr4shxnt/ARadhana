import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fork, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const clientRoot = path.resolve(import.meta.dirname, '..');
const repoRoot = path.resolve(clientRoot, '..');
const serverRoot = path.join(repoRoot, 'server');
const serverRequire = createRequire(path.join(serverRoot, 'package.json'));
const { Pool } = serverRequire('pg');
const bcrypt = serverRequire('bcrypt');

const basePgUrl = process.env.ARADHANA_TEST_POSTGRES_URL?.trim();
if (!basePgUrl) {
  console.error('ARADHANA_TEST_POSTGRES_URL must be set to run integrated PostgreSQL E2E tests.');
  process.exit(1);
}

const schemaName = `aradhana_e2e_${crypto.randomBytes(6).toString('hex')}`;
const schemaUrlObj = new URL(basePgUrl);
schemaUrlObj.searchParams.set('options', `-c search_path=${schemaName},public`);
const schemaUrl = schemaUrlObj.toString();

const adminPool = new Pool({ connectionString: basePgUrl, max: 2 });
let schemaPool;
let child;

try {
  await adminPool.query(`CREATE SCHEMA "${schemaName}"`);
  schemaPool = new Pool({ connectionString: schemaUrl, max: 4 });
  await schemaPool.query(`SET search_path TO "${schemaName}", public`);

  // Run all compiled PostgreSQL migrations in order
  const migrationsDir = path.join(serverRoot, 'dist', 'src', 'migrations');
  const migrationFiles = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.js'))
    .sort();
  for (const file of migrationFiles) {
    const mod = await import(pathToFileURL(path.join(migrationsDir, file)).href);
    const up = mod.up ?? mod.default?.up;
    if (typeof up === 'function') {
      await up({ db: schemaPool });
    }
  }

  // Seed verified visitor + 3-checkpoint heritage tour + 5-question quiz in one transaction
  // (satisfies PostgreSQL deferred check_quiz_content trigger).
  const seedClient = await schemaPool.connect();
  let userRow;
  let placeRow;
  try {
    await seedClient.query('BEGIN');
    const passHash = await bcrypt.hash('IntegratedPass123!', 4);
    userRow = (
      await seedClient.query(
        `INSERT INTO users (name, email, password, role, "isActive", "isVerified", "createdAt", "updatedAt", username, phone, "onboardingCompletedAt")
         VALUES ('Integrated Pilgrim', 'integrated@aradhana.test', $1, 'user', true, true, now(), now(), 'integrated_pilgrim', '+9779801234567', now())
         RETURNING id`,
        [passHash],
      )
    ).rows[0];

    placeRow = (
      await seedClient.query(
        `INSERT INTO places (name, description, lat, long, badge, seed_key, visit_threshold_meters, visitor_count, "createdAt", "updatedAt")
         VALUES ('Integrated Heritage Walk', 'Full-stack PostgreSQL E2E trail', 27.702, 85.348, 'https://example.test/e2e-badge.png', 'place:e2e-walk', 15, 0, now(), now())
         RETURNING id`,
      )
    ).rows[0];

    const waypoints = [
      { name: 'E2E Start Gate', description: 'Begin your walk here.', type: 'start', index: 0, lat: 27.702, long: 85.348 },
      { name: 'E2E Courtyard Milestone', description: 'Historic courtyard checkpoint.', type: 'milestone', index: 1, lat: 27.7022, long: 85.348 },
      { name: 'E2E Temple End', description: 'Final sanctuary checkpoint.', type: 'end', index: 2, lat: 27.7024, long: 85.348 },
    ];
    for (const wp of waypoints) {
      await seedClient.query(
        `INSERT INTO waypoints (place, name, description, type, lat, long, index, seed_key, "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now(), now())`,
        [placeRow.id, wp.name, wp.description, wp.type, wp.lat, wp.long, wp.index, `wp:e2e:${wp.index}`],
      );
    }

    const quizRow = (
      await seedClient.query(
        `INSERT INTO quizes (place, seed_key, "createdAt", "updatedAt") VALUES ($1, 'quiz:e2e-walk', now(), now()) RETURNING id`,
        [placeRow.id],
      )
    ).rows[0];

    for (let i = 0; i < 5; i += 1) {
      const correctIdx = i % 4;
      const qRow = (
        await seedClient.query(
          `INSERT INTO questions (quiz, index, question, correct_index, "createdAt", "updatedAt")
           VALUES ($1, $2, $3, $4, now(), now()) RETURNING id`,
          [quizRow.id, i, `E2E Heritage Question ${i + 1}?`, correctIdx],
        )
      ).rows[0];
      const labels = ['Alpha', 'Beta', 'Gamma', 'Delta'];
      for (let oi = 0; oi < 4; oi += 1) {
        await seedClient.query(
          `INSERT INTO options (question, index, label, "createdAt", "updatedAt") VALUES ($1, $2, $3, now(), now())`,
          [qRow.id, oi, `Q${i + 1} ${labels[oi]}`],
        );
      }
    }
    await seedClient.query('COMMIT');
  } catch (err) {
    await seedClient.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    seedClient.release();
  }

  // Boot the real compiled PostgreSQL backend runtime
  const runtimePath = path.join(serverRoot, 'tests', 'helpers', 'pg-runtime.mjs');
  child = fork(runtimePath, [], {
    cwd: path.join(serverRoot, 'dist'),
    env: {
      PATH: process.env.PATH,
      NODE_ENV: 'test',
      DATABASE_URL: schemaUrl,
      JWT_SECRET: 'pg-integrated-e2e-test-secret-only',
      CROSS_SITE_COOKIES: 'false',
      CORS_ORIGINS: 'http://127.0.0.1:4181',
    },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let serverLog = '';
  child.stdout?.on('data', (d) => { serverLog += d; });
  child.stderr?.on('data', (d) => { serverLog += d; });

  const ready = await Promise.race([
    once(child, 'message'),
    once(child, 'exit').then(() => {
      throw new Error(`Integrated PG server exited early: ${serverLog}`);
    }),
  ]);
  const port = ready[0].port;
  const apiUrl = `http://127.0.0.1:${port}/v1/api`;
  const wsUrl = `ws://127.0.0.1:${port}`;

  // Execute Playwright integrated tour against the live PostgreSQL backend
  const pwBin = path.join(clientRoot, 'node_modules', '.bin', 'playwright');
  const res = spawnSync(pwBin, ['test', '--config', 'playwright.integrated.config.ts'], {
    cwd: clientRoot,
    stdio: 'inherit',
    env: {
      ...process.env,
      VITE_API_URL: apiUrl,
      VITE_WS_URL: wsUrl,
      E2E_PLACE_ID: String(placeRow.id),
      E2E_USER_ID: String(userRow.id),
    },
  });

  if (res.status !== 0) {
    process.exitCode = res.status ?? 1;
  } else {
    // Assert database-level wallet === SUM(rewardevents.points) reconciliation directly in PostgreSQL!
    const recon = (
      await schemaPool.query(
        `SELECT w.total::int AS wallet_total, COALESCE(SUM(e.points), 0)::int AS ledger_sum
         FROM wallets w
         LEFT JOIN rewardevents e ON e."user" = w."user"
         WHERE w."user" = $1
         GROUP BY w.total`,
        [userRow.id],
      )
    ).rows[0];
    if (!recon || recon.wallet_total !== 35 || recon.ledger_sum !== 35) {
      console.error('Integrated PostgreSQL ledger reconciliation mismatch:', recon);
      process.exitCode = 1;
    } else {
      console.log('[integrated-e2e] PostgreSQL wallet/ledger reconciled cleanly:', JSON.stringify(recon));
    }
  }
} finally {
  if (child && child.exitCode === null) {
    child.send('close');
    await Promise.race([once(child, 'exit'), new Promise((r) => setTimeout(r, 3_000))]);
    if (child.exitCode === null) child.kill('SIGKILL');
  }
  await schemaPool?.end();
  await adminPool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`).catch(() => {});
  await adminPool.end();
}
