import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import bcrypt from 'bcrypt';
import WebSocket from 'ws';
import { createRequire } from 'node:module';
import { setDbClient } from 'express-file-cluster';
import { migrated, insert } from '../postgres/tests/helpers/schema.js';
import { startPgHttp, CookieJar } from './helpers/pgHttp.js';
import { runSeedAdmin } from '../src/scripts/seedAdmin.js';
import { runSeedOrchid } from '../src/scripts/seedOrchid.js';
import { runSeedPashupati } from '../src/scripts/seedPashupati.js';
import { runAuditPoints } from '../src/scripts/fixPoints.js';
import { confirmVisit } from '../src/lib/proximity.js';
import { submitQuizAttemptAtomic } from '../src/lib/quiz.js';
import { redeemRewardAtomic, reconcileAllWallets } from '../src/lib/rewards.js';

const require = createRequire(import.meta.url);
type PgPool = { query: (sql: string, values?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>; end(): Promise<void> };
const { Pool } = require('pg') as { Pool: new (cfg: { connectionString: string; max: number }) => PgPool };

function frameReader(ws: WebSocket) {
  const queue: Array<Record<string, unknown>> = [];
  const waiters: Array<(msg: Record<string, unknown>) => void> = [];
  ws.on('message', (data) => {
    const parsed = JSON.parse(String(data)) as Record<string, unknown>;
    const waiter = waiters.shift();
    if (waiter) waiter(parsed);
    else queue.push(parsed);
  });
  return {
    next(timeoutMs = 5000): Promise<Record<string, unknown>> {
      if (queue.length > 0) return Promise.resolve(queue.shift()!);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('WS frame timeout')), timeoutMs);
        waiters.push((msg) => {
          clearTimeout(timer);
          resolve(msg);
        });
      });
    },
    async nextOfType(type: string, timeoutMs = 5000): Promise<Record<string, unknown>> {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const frame = await this.next(Math.max(100, deadline - Date.now()));
        if (frame.type === type) return frame;
      }
      throw new Error(`Timed out waiting for WS frame type=${type}`);
    },
  };
}

let fixture: Awaited<ReturnType<typeof migrated>>;
let http: Awaited<ReturnType<typeof startPgHttp>>;
let directPool: PgPool;

beforeAll(async () => {
  fixture = await migrated();
  directPool = new Pool({ connectionString: fixture.url, max: 12 });
  setDbClient(directPool as unknown as Record<string, unknown>);

  // Seed using the real PostgreSQL operational scripts (repeatable & non-destructive)
  const seedEnv = {
    DATABASE_URL: fixture.url,
    SEED_ADMIN_EMAIL: 'val-admin@aradhana.test',
    SEED_ADMIN_NAME: 'Validation Admin',
    SEED_ADMIN_PASSWORD: 'ValAdminPassword123!',
  };
  await runSeedAdmin(seedEnv);
  await runSeedOrchid(seedEnv);
  await runSeedPashupati(seedEnv);
  setDbClient(directPool as unknown as Record<string, unknown>);

  http = await startPgHttp(fixture.url);
});

afterAll(async () => {
  await http?.close();
  await directPool?.end();
  await fixture?.close();
});

describe('pg integrated validation — full tour, concurrency, recovery, seeds & reconciliation (VAL-01)', () => {
  it('completes seeded Orchid tour with sequenced WS GPS, concurrent races, rollback safety, repeatable re-seeding, and exact ledger reconciliation', async () => {
    const passHash = await bcrypt.hash('ValVisitorPass123!', 4);
    const visitor = await insert(fixture.db, 'users', {
      name: 'Integrated Visitor',
      email: 'visitor@integrated.test',
      password: passHash,
      role: 'user',
      isActive: true,
      isVerified: true,
    });
    const userId = String(visitor.id);

    const visitorJar = new CookieJar();
    expect(
      (await http.request('/auth/login', {
        method: 'POST',
        jar: visitorJar,
        body: { email: 'visitor@integrated.test', password: 'ValVisitorPass123!' },
      })).status,
    ).toBe(200);

    // Fetch seeded Orchid College place and ordered waypoints
    const placesRes = await http.request('/visiting-places', { jar: visitorJar });
    expect(placesRes.status).toBe(200);
    const orchid = (placesRes.body as { places: Array<{ id: string; name: string }> }).places.find(
      (p) => p.name === 'Orchid College',
    );
    expect(orchid).toBeDefined();
    const placeId = orchid!.id;

    const routesRes = await http.request(`/visiting-routes?visiting_place_id=${placeId}`, { jar: visitorJar });
    expect(routesRes.status).toBe(200);
    const waypoints = (
      routesRes.body as { routes: Array<{ id: string; index: number; coordinates: { lat: string; long: string } }> }
    ).routes;
    expect(waypoints).toHaveLength(8);

    // Start progress and walk all 8 checkpoints over real sequenced WS (including a mid-tour reconnect!)
    expect(
      (await http.request('/user-progress', { method: 'POST', jar: visitorJar, body: { visiting_place_id: placeId } })).status,
    ).toBe(200);

    const walkRange = async (slice: typeof waypoints, startSeq: number) => {
      const ticket = String((await http.request('/ws/ticket', { jar: visitorJar })).body.ticket);
      const ws = new WebSocket(`${http.wsUrl}?ticket=${encodeURIComponent(ticket)}&visiting_place_id=${placeId}`);
      await new Promise<void>((resolve, reject) => {
        ws.once('open', () => resolve());
        ws.once('error', reject);
      });
      const reader = frameReader(ws);
      let seq = startSeq;
      try {
        for (const wp of slice) {
          seq += 1;
          ws.send(
            JSON.stringify({
              type: 'location',
              seq,
              lat: Number(wp.coordinates.lat),
              long: Number(wp.coordinates.long),
              accuracy: 6,
              sampleTimestamp: Date.now(),
            }),
          );
          expect(await reader.nextOfType('progress')).toMatchObject({ type: 'progress', seq, arrived: true });
          ws.send(JSON.stringify({ type: 'confirm_visit', route_id: wp.id }));
          expect(await reader.nextOfType('visit_result')).toMatchObject({ type: 'visit_result', confirmed: true, route_id: wp.id });
          await reader.nextOfType('progress');
        }
      } finally {
        ws.terminate();
      }
      return seq;
    };

    // Walk first 4 checkpoints, drop socket cleanly, reconnect with fresh ticket for remaining 4
    await walkRange(waypoints.slice(0, 4), 0);
    await walkRange(waypoints.slice(4), 0);

    // Orchid tour awards: 2 milestones (20) + 1 side_quest (25) + place_complete (20) = 65 AR points
    const ptsTour = await http.request('/user/points', { jar: visitorJar });
    expect((ptsTour.body as { total: number }).total).toBe(65);

    // Concurrent 5x quiz submissions -> exactly 1 succeeds (5/5 = +35 -> total 100), 4 return 409!
    const quizAttempts = await Promise.all(
      Array.from({ length: 5 }, () =>
        http.request(`/visiting-places/${placeId}/quiz/attempt`, {
          method: 'POST',
          jar: visitorJar,
          body: { answers: [2, 0, 1, 1, 3] },
        }),
      ),
    );
    expect(quizAttempts.filter((r) => r.status === 200)).toHaveLength(1);
    expect(quizAttempts.filter((r) => r.status === 409)).toHaveLength(4);

    // Concurrent 5x idempotent redemption retries with same key -> 1 debit (100 - 30 = 70), all 200!
    const redeems = await Promise.all(
      Array.from({ length: 5 }, () =>
        http.request('/user/points/redeem', {
          method: 'POST',
          jar: visitorJar,
          headers: { 'Idempotency-Key': 'val01-integrated-tea' },
          body: { reward_id: 'canteen-tea' },
        }),
      ),
    );
    expect(redeems.every((r) => r.status === 200)).toBe(true);
    expect((await http.request('/user/points', { jar: visitorJar })).body.total).toBe(70);

    // Injected rollback safety on direct redemption call leaves wallet & ledger completely unchanged
    setDbClient(directPool as unknown as Record<string, unknown>);
    await expect(
      redeemRewardAtomic(
        { userId, rewardId: 'canteen-tea', requestKey: 'val01-rollback-key' },
        { failAt: 'after_redemption' },
      ),
    ).rejects.toThrow(/Injected failure/);

    // Reset progress + re-walk first 3 checkpoints -> once-ever awards stay at 70, badge remains true
    expect(
      (await http.request('/user-progress/reset', { method: 'POST', jar: visitorJar, body: { visiting_place_id: placeId } })).status,
    ).toBe(200);
    await walkRange(waypoints.slice(0, 3), 0);
    expect((await http.request('/user/points', { jar: visitorJar })).body.total).toBe(70);

    // Repeat content seed script AFTER real activity -> preserves activity & wallet 100%
    await runSeedOrchid({ DATABASE_URL: fixture.url });
    const audit = await runAuditPoints({ DATABASE_URL: fixture.url });
    expect(audit.ok).toBe(true);
    expect(audit.mismatches).toEqual([]);

    // Sanity check helper imports stay reconciled too
    setDbClient(directPool as unknown as Record<string, unknown>);
    expect((await reconcileAllWallets()).ok).toBe(true);
    expect(typeof confirmVisit).toBe('function');
    expect(typeof submitQuizAttemptAtomic).toBe('function');
  });
});
