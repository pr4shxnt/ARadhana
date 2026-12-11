import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import bcrypt from 'bcrypt';
import { createRequire } from 'node:module';
import { setDbClient } from 'express-file-cluster';
import { migrated, insert } from '../postgres/tests/helpers/schema.js';
import { confirmVisit } from '../src/lib/proximity.js';
import { runSeedAdmin } from '../src/scripts/seedAdmin.js';
import { runSeedOrchid } from '../src/scripts/seedOrchid.js';
import { runSeedPashupati } from '../src/scripts/seedPashupati.js';
import { runSeedQuiz } from '../src/scripts/seedQuiz.js';
import { runSeedBadge } from '../src/scripts/seedBadge.js';
import { runAuditPoints } from '../src/scripts/fixPoints.js';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);
type PgPool = { query: (sql: string, values?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>; end(): Promise<void> };
const { Pool } = require('pg') as { Pool: new (cfg: { connectionString: string; max: number }) => PgPool };

const SERVER_SRC_DIR = path.resolve(process.cwd(), 'src');

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full));
    } else if (entry.isFile() && /\.(?:ts|tsx|js|mjs|cjs)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

let fixture: Awaited<ReturnType<typeof migrated>>;
let directPool: PgPool;

beforeAll(async () => {
  fixture = await migrated();
  directPool = new Pool({ connectionString: fixture.url, max: 6 });
  setDbClient(directPool as unknown as Record<string, unknown>);
});

afterAll(async () => {
  await directPool?.end();
  await fixture?.close();
});

describe('pg scripts — operational scripts port & zero-mongoose proof (APP-02)', () => {
  it('proves zero mongoose imports and zero defineModel usages anywhere under server/src/', () => {
    const files = walkFiles(SERVER_SRC_DIR);
    expect(files.length).toBeGreaterThan(20);
    const offenders: string[] = [];
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      if (/\bfrom\s+['"]mongoose['"]|\brequire\s*\(\s*['"]mongoose['"]\s*\)|\bdefineModel\s*(?:<|\()/.test(content)) {
        offenders.push(path.relative(SERVER_SRC_DIR, file));
      }
    }
    expect(offenders).toEqual([]);
  });

  it('rejects missing or MongoDB URLs and runs all seed scripts repeatably without deleting activity or rotating admin credentials', async () => {
    await expect(runSeedOrchid({})).rejects.toThrow(/DATABASE_URL/i);
    await expect(runSeedOrchid({ DATABASE_URL: 'mongodb://127.0.0.1:27017/server' })).rejects.toThrow(/postgres/i);
    await expect(runAuditPoints({ DATABASE_URL: 'mongodb://127.0.0.1:27017/server' })).rejects.toThrow(/postgres/i);

    const env = {
      DATABASE_URL: fixture.url,
      SEED_ADMIN_EMAIL: 'ops-admin@aradhana.test',
      SEED_ADMIN_NAME: 'Ops Admin',
      SEED_ADMIN_PASSWORD: 'StrongPassword123!',
    };

    // First run seeds admin, Orchid, Pashupati, quizzes, and badge
    const admin1 = await runSeedAdmin(env);
    expect(admin1.created).toBe(true);
    const storedHash1 = String(
      (await fixture.db.query(`SELECT password FROM admins WHERE id = $1`, [admin1.id])).rows[0]!.password,
    );

    const orchid1 = await runSeedOrchid(env);
    expect(orchid1.placesCreated).toBe(1);
    expect(orchid1.waypointsCreated).toBe(8);
    expect(orchid1.quizzesCreated).toBe(1);

    const pashupati1 = await runSeedPashupati(env);
    expect(pashupati1.placesCreated).toBe(1);
    expect(pashupati1.waypointsCreated).toBe(7);
    expect(pashupati1.quizzesCreated).toBe(1);

    const quiz1 = await runSeedQuiz(env);
    expect(quiz1.quizzesPreserved).toBe(2);

    const badge1 = await runSeedBadge({
      ...env,
      SEED_BADGE_PLACE_KEY: 'place:orchid-college',
      SEED_BADGE_URL: 'https://example.test/custom-badge.png',
    });
    expect(badge1.updated).toBe(true);
    expect(badge1.placeName).toBe('Orchid College');

    // Record seeded place/waypoint IDs and create real user journey activity
    const orchidPlace = (await fixture.db.query(`SELECT id FROM places WHERE seed_key = 'place:orchid-college'`)).rows[0]!;
    const orchidWps = (
      await fixture.db.query(`SELECT id, index, lat, long FROM waypoints WHERE place = $1 ORDER BY index ASC`, [orchidPlace.id])
    ).rows;
    const password = await bcrypt.hash('visitor-pass', 4);
    const visitor = await insert(fixture.db, 'users', {
      name: 'Maya',
      email: 'maya@scripts.test',
      password,
      role: 'user',
      isActive: true,
      isVerified: true,
    });
    const progress = await insert(fixture.db, 'progresses', { user: visitor.id, place: orchidPlace.id });
    for (const wp of orchidWps) {
      await insert(fixture.db, 'progresssteps', {
        progress: progress.id,
        place: orchidPlace.id,
        waypoint: wp.id,
        index: Number(wp.index),
        visited: false,
      });
    }
    // Re-bind directPool before confirmVisit (scripts close their own short-lived pool)
    setDbClient(directPool as unknown as Record<string, unknown>);
    for (const wp of orchidWps.slice(0, 3)) {
      const res = await confirmVisit({
        userId: String(visitor.id),
        visitingPlaceId: String(orchidPlace.id),
        routeId: String(wp.id),
        lat: Number(wp.lat),
        long: Number(wp.long),
      });
      expect(res.confirmed).toBe(true);
    }

    // Re-run ALL seed scripts (even with a different password in env) — must preserve everything!
    const admin2 = await runSeedAdmin({
      ...env,
      SEED_ADMIN_PASSWORD: 'DifferentPassword999!',
    });
    expect(admin2.created).toBe(false);
    expect(admin2.id).toBe(admin1.id);
    const storedHash2 = String(
      (await fixture.db.query(`SELECT password FROM admins WHERE id = $1`, [admin1.id])).rows[0]!.password,
    );
    expect(storedHash2).toBe(storedHash1);

    const orchid2 = await runSeedOrchid(env);
    expect(orchid2.placesCreated).toBe(0);
    expect(orchid2.placesUpdated).toBe(1);
    expect(orchid2.waypointsCreated).toBe(0);
    expect(orchid2.quizzesPreserved).toBe(1);

    await runSeedPashupati(env);
    await runSeedQuiz(env);

    // Assert activity survived intact (IDs, progress, visits, wallet, rewardevents preserved)
    const orchidAfter = (await fixture.db.query(`SELECT id FROM places WHERE seed_key = 'place:orchid-college'`)).rows[0]!;
    expect(orchidAfter.id).toBe(orchidPlace.id);
    const visitedCount = Number(
      (await fixture.db.query(`SELECT count(*)::int AS n FROM visits WHERE "user" = $1`, [visitor.id])).rows[0]!.n,
    );
    expect(visitedCount).toBe(3);
    const walletTotal = Number(
      (await fixture.db.query(`SELECT total::int AS t FROM wallets WHERE "user" = $1`, [visitor.id])).rows[0]!.t,
    );
    expect(walletTotal).toBe(10); // milestone at index 2

    // Audit points passes cleanly on consistent ledger
    const cleanAudit = await runAuditPoints({ DATABASE_URL: fixture.url });
    expect(cleanAudit.ok).toBe(true);
    expect(cleanAudit.checkedWallets).toBe(1);
    expect(cleanAudit.mismatches).toEqual([]);

    // Tamper wallet total directly to simulate drift — fixPoints MUST report mismatch, exit non-zero, and NOT fabricate rows
    const eventsBefore = Number(
      (await fixture.db.query(`SELECT count(*)::int AS n FROM rewardevents WHERE "user" = $1`, [visitor.id])).rows[0]!.n,
    );
    await fixture.db.query(`UPDATE wallets SET total = total + 77 WHERE "user" = $1`, [visitor.id]);

    const driftedAudit = await runAuditPoints({ DATABASE_URL: fixture.url });
    expect(driftedAudit.ok).toBe(false);
    expect(driftedAudit.mismatches).toEqual([
      { userId: String(visitor.id), walletTotal: 87, ledgerSum: 10, consistent: false },
    ]);

    // Verify CLI entrypoint exits non-zero on drift without modifying DB rows
    const tsxBin = path.resolve(process.cwd(), 'node_modules/.bin/tsx');
    let cliExitCode = 0;
    let cliStdout = '';
    try {
      const out = await execFileAsync(tsxBin, ['src/scripts/fixPoints.ts'], {
        cwd: process.cwd(),
        env: { ...process.env, DATABASE_URL: fixture.url },
      });
      cliStdout = out.stdout;
    } catch (err: unknown) {
      const e = err as { code?: number; stdout?: string };
      cliExitCode = e.code ?? 1;
      cliStdout = e.stdout ?? '';
    }
    expect(cliExitCode).toBe(1);
    const parsedCli = JSON.parse(cliStdout) as { ok: boolean; mismatches: unknown[] };
    expect(parsedCli.ok).toBe(false);
    expect(parsedCli.mismatches).toHaveLength(1);

    const eventsAfter = Number(
      (await fixture.db.query(`SELECT count(*)::int AS n FROM rewardevents WHERE "user" = $1`, [visitor.id])).rows[0]!.n,
    );
    expect(eventsAfter).toBe(eventsBefore);
  });
});
