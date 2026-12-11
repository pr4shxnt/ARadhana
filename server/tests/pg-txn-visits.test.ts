import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import bcrypt from 'bcrypt';
import { createRequire } from 'node:module';
import { setDbClient } from 'express-file-cluster';
import { WebSocket } from 'ws';
import { migrated, insert } from '../postgres/tests/helpers/schema.js';
import { startPgHttp, CookieJar } from './helpers/pgHttp.js';
import { confirmVisit } from '../src/lib/proximity.js';
import { reconcileAllWallets } from '../src/lib/rewards.js';

const require = createRequire(import.meta.url);
const { Pool } = require('pg') as { Pool: new (cfg: { connectionString: string; max: number }) => { end(): Promise<void> } };

let fixture: Awaited<ReturnType<typeof migrated>>;
let http: Awaited<ReturnType<typeof startPgHttp>>;
let directPool: { end(): Promise<void> };
let visitor: CookieJar;
let admin: CookieJar;
let userId: string;

beforeAll(async () => {
  fixture = await migrated();
  directPool = new Pool({ connectionString: fixture.url, max: 10 });
  setDbClient(directPool as unknown as Record<string, unknown>);

  const password = await bcrypt.hash('visit-password', 4);
  const user = await insert(fixture.db, 'users', {
    name: 'Walker',
    email: 'walker@txn.test',
    password,
    role: 'user',
    isActive: true,
    isVerified: true,
  });
  userId = String(user.id);
  await insert(fixture.db, 'admins', {
    name: 'Admin',
    email: 'admin@txn.test',
    password,
    role: 'admin',
    isActive: true,
    permissions: '{}',
  });

  http = await startPgHttp(fixture.url);
  visitor = new CookieJar();
  admin = new CookieJar();
  expect((await http.request('/auth/login', { method: 'POST', jar: visitor, body: { email: 'walker@txn.test', password: 'visit-password' } })).status).toBe(200);
  expect((await http.request('/auth/login', { method: 'POST', jar: admin, body: { email: 'admin@txn.test', password: 'visit-password' } })).status).toBe(200);
});

afterAll(async () => {
  await http?.close();
  await directPool?.end();
  await fixture?.close();
});

async function createTour(name: string) {
  const place = await insert(fixture.db, 'places', {
    name,
    description: `${name} heritage route`,
    lat: 27.7,
    long: 85.3,
    visit_threshold_meters: 15,
    visitor_count: 0,
  });
  const start = await insert(fixture.db, 'waypoints', { place: place.id, name: 'Gate', description: 'Start', type: 'start', lat: 27.7, long: 85.3, index: 0 });
  const milestone = await insert(fixture.db, 'waypoints', { place: place.id, name: 'Shrine', description: 'Milestone', type: 'milestone', lat: 27.7, long: 85.3, index: 1 });
  const sideQuest = await insert(fixture.db, 'waypoints', { place: place.id, name: 'Courtyard', description: 'Side quest', type: 'side_quest', lat: 27.7, long: 85.3, index: 2 });
  const end = await insert(fixture.db, 'waypoints', { place: place.id, name: 'Sanctum', description: 'End', type: 'end', lat: 27.7, long: 85.3, index: 3 });
  return {
    placeId: String(place.id),
    startId: String(start.id),
    milestoneId: String(milestone.id),
    sideQuestId: String(sideQuest.id),
    endId: String(end.id),
  };
}

function openSocket(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const timer = setTimeout(() => { ws.terminate(); reject(new Error('WS timeout')); }, 4000);
    ws.once('open', () => { clearTimeout(timer); resolve(ws); });
    ws.once('error', (err) => { clearTimeout(timer); reject(err); });
  });
}

describe('txn visit concurrency, rollback, and reset preservation', () => {
  it('txn visit awards milestone, side_quest, and place_complete once under 10x concurrent calls and reconciles /user/points', async () => {
    const tour = await createTour('Concurrency Courtyard');

    // Step 0 (start): confirm normally
    const r0 = await confirmVisit({ userId, visitingPlaceId: tour.placeId, routeId: tour.startId, lat: 27.7, long: 85.3 });
    expect(r0.confirmed).toBe(true);

    // Step 1 (milestone): 10 simultaneous concurrent confirmations -> exactly 1 confirmed, 1 visit, 1 milestone award (+10)
    const r1s = await Promise.all(
      Array.from({ length: 10 }, () =>
        confirmVisit({ userId, visitingPlaceId: tour.placeId, routeId: tour.milestoneId, lat: 27.7, long: 85.3 }),
      ),
    );
    expect(r1s.filter((r) => r.confirmed)).toHaveLength(1);
    expect(r1s.filter((r) => !r.confirmed)).toHaveLength(9);

    // Step 2 (side_quest): confirm (+25)
    const r2 = await confirmVisit({ userId, visitingPlaceId: tour.placeId, routeId: tour.sideQuestId, lat: 27.7, long: 85.3 });
    expect(r2.confirmed).toBe(true);

    // Step 3 (end -> place_complete): 10 simultaneous concurrent confirmations -> exactly 1 confirmed, +20 place_complete, visitor_count === 1
    const r3s = await Promise.all(
      Array.from({ length: 10 }, () =>
        confirmVisit({ userId, visitingPlaceId: tour.placeId, routeId: tour.endId, lat: 27.7, long: 85.3 }),
      ),
    );
    expect(r3s.filter((r) => r.confirmed)).toHaveLength(1);

    const placeRow = (await fixture.db.query(`SELECT visitor_count FROM places WHERE id = $1`, [tour.placeId])).rows[0]!;
    expect(Number(placeRow.visitor_count)).toBe(1);

    const pointsRes = await http.request('/user/points', { jar: visitor });
    expect(pointsRes.status).toBe(200);
    expect(pointsRes.body.total).toBe(55); // 10 + 25 + 20
    expect(pointsRes.body.entries).toHaveLength(3);
    expect(pointsRes.body.rewards.length).toBeGreaterThanOrEqual(4);

    // Admin calling /user/points returns safe zeroed catalog without FK violation
    const adminPoints = await http.request('/user/points', { jar: admin });
    expect(adminPoints.status).toBe(200);
    expect(adminPoints.body.total).toBe(0);

    // Wallet reconciles identically to SUM(rewardevents.points)
    const rec = await reconcileAllWallets();
    expect(rec.ok).toBe(true);
    expect(rec.mismatches).toHaveLength(0);
  });

  it('txn visit rolls back progresssteps, visits, rewardevents, wallets, and visitor_count on injected mid-tx failures', async () => {
    const tour = await createTour('Rollback Temple');
    const walletBefore = Number((await fixture.db.query(`SELECT total FROM wallets WHERE "user" = $1`, [userId])).rows[0]?.total ?? 0);

    // Confirm start cleanly so milestone is next
    expect((await confirmVisit({ userId, visitingPlaceId: tour.placeId, routeId: tour.startId, lat: 27.7, long: 85.3 })).confirmed).toBe(true);

    // 1. Fail right after visit insert -> milestone step, visit, rewardevent, and wallet must all roll back!
    await expect(
      confirmVisit(
        { userId, visitingPlaceId: tour.placeId, routeId: tour.milestoneId, lat: 27.7, long: 85.3 },
        { failAt: 'after_visit' },
      ),
    ).rejects.toThrow('Injected failure: after_visit');

    expect(Number((await fixture.db.query(`SELECT count(*)::int AS n FROM visits WHERE "user" = $1 AND waypoint = $2`, [userId, tour.milestoneId])).rows[0]?.n)).toBe(0);
    expect(Number((await fixture.db.query(`SELECT total FROM wallets WHERE "user" = $1`, [userId])).rows[0]?.total)).toBe(walletBefore);

    // 2. Fail right after milestone award -> entire milestone confirmation rolls back (0 visits, 0 events, wallet unchanged)
    await expect(
      confirmVisit(
        { userId, visitingPlaceId: tour.placeId, routeId: tour.milestoneId, lat: 27.7, long: 85.3 },
        { failAt: 'after_milestone_award' },
      ),
    ).rejects.toThrow('Injected failure: after_milestone_award');

    expect(Number((await fixture.db.query(`SELECT count(*)::int AS n FROM visits WHERE "user" = $1 AND waypoint = $2`, [userId, tour.milestoneId])).rows[0]?.n)).toBe(0);
    expect(Number((await fixture.db.query(`SELECT total FROM wallets WHERE "user" = $1`, [userId])).rows[0]?.total)).toBe(walletBefore);

    // Complete milestone and side_quest normally
    expect((await confirmVisit({ userId, visitingPlaceId: tour.placeId, routeId: tour.milestoneId, lat: 27.7, long: 85.3 })).confirmed).toBe(true);
    expect((await confirmVisit({ userId, visitingPlaceId: tour.placeId, routeId: tour.sideQuestId, lat: 27.7, long: 85.3 })).confirmed).toBe(true);
    const walletBeforeEnd = Number((await fixture.db.query(`SELECT total FROM wallets WHERE "user" = $1`, [userId])).rows[0]?.total);

    // 3. Fail right after place_complete award -> end step, visit, place_complete event, wallet, and visitor_count ALL roll back!
    await expect(
      confirmVisit(
        { userId, visitingPlaceId: tour.placeId, routeId: tour.endId, lat: 27.7, long: 85.3 },
        { failAt: 'after_place_award' },
      ),
    ).rejects.toThrow('Injected failure: after_place_award');

    expect(Number((await fixture.db.query(`SELECT visitor_count FROM places WHERE id = $1`, [tour.placeId])).rows[0]?.visitor_count)).toBe(0);
    expect(Number((await fixture.db.query(`SELECT total FROM wallets WHERE "user" = $1`, [userId])).rows[0]?.total)).toBe(walletBeforeEnd);
    expect(Number((await fixture.db.query(`SELECT count(*)::int AS n FROM visits WHERE "user" = $1 AND waypoint = $2`, [userId, tour.endId])).rows[0]?.n)).toBe(0);

    // Retry cleanly -> succeeds once
    expect((await confirmVisit({ userId, visitingPlaceId: tour.placeId, routeId: tour.endId, lat: 27.7, long: 85.3 })).confirmed).toBe(true);
    expect(Number((await fixture.db.query(`SELECT visitor_count FROM places WHERE id = $1`, [tour.placeId])).rows[0]?.visitor_count)).toBe(1);
    expect((await reconcileAllWallets()).ok).toBe(true);
  });

  it('txn visit preserves once-ever award and visitor_count rules across progress reset and full re-walk via WS', async () => {
    const tour = await createTour('Reset Replay Stupa');
    const walletStart = Number((await fixture.db.query(`SELECT total FROM wallets WHERE "user" = $1`, [userId])).rows[0]?.total ?? 0);

    // First complete walk (+10 +25 +20 = +55)
    for (const id of [tour.startId, tour.milestoneId, tour.sideQuestId, tour.endId]) {
      const r = await confirmVisit({ userId, visitingPlaceId: tour.placeId, routeId: id, lat: 27.7, long: 85.3 });
      expect(r.confirmed).toBe(true);
    }
    const walletAfterFirstWalk = Number((await fixture.db.query(`SELECT total FROM wallets WHERE "user" = $1`, [userId])).rows[0]?.total);
    expect(walletAfterFirstWalk).toBe(walletStart + 55);
    expect(Number((await fixture.db.query(`SELECT visitor_count FROM places WHERE id = $1`, [tour.placeId])).rows[0]?.visitor_count)).toBe(1);

    // Reset progress via real HTTP endpoint
    const resetRes = await http.request('/user-progress/reset', {
      method: 'POST',
      jar: visitor,
      body: { visiting_place_id: tour.placeId },
    });
    expect(resetRes.status).toBe(200);
    expect(resetRes.body.progress.route_progress.every((s: { visited: boolean }) => !s.visited)).toBe(true);

    // Re-walk the entire tour over real WebSocket -> confirms every step, ZERO new points, visitor_count stays 1!
    const ticket = (await http.request('/ws/ticket', { jar: visitor })).body.ticket;
    const ws = await openSocket(`${http.wsUrl}?ticket=${encodeURIComponent(ticket)}&visiting_place_id=${tour.placeId}`);
    try {
      const frames: Record<string, unknown>[] = [];
      const waiters: ((f: Record<string, unknown>) => void)[] = [];
      ws.on('message', (raw: Buffer) => {
        const parsed = JSON.parse(raw.toString()) as Record<string, unknown>;
        const w = waiters.shift();
        if (w) w(parsed);
        else frames.push(parsed);
      });
      const next = () =>
        frames.length
          ? Promise.resolve(frames.shift()!)
          : new Promise<Record<string, unknown>>((res, rej) => {
              const t = setTimeout(() => rej(new Error('WS timeout')), 4000);
              waiters.push((f) => { clearTimeout(t); res(f); });
            });

      ws.send(JSON.stringify({ type: 'location', lat: 27.7, long: 85.3 }));
      await next();

      for (const id of [tour.startId, tour.milestoneId, tour.sideQuestId, tour.endId]) {
        ws.send(JSON.stringify({ type: 'confirm_visit', route_id: id }));
        const vr = await next();
        expect(vr).toMatchObject({ type: 'visit_result', confirmed: true, route_id: id });
        await next(); // progress frame
      }
    } finally {
      ws.terminate();
    }

    expect(Number((await fixture.db.query(`SELECT total FROM wallets WHERE "user" = $1`, [userId])).rows[0]?.total)).toBe(walletAfterFirstWalk);
    expect(Number((await fixture.db.query(`SELECT visitor_count FROM places WHERE id = $1`, [tour.placeId])).rows[0]?.visitor_count)).toBe(1);
    expect((await reconcileAllWallets()).ok).toBe(true);
  });
});
