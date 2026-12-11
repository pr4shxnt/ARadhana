import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import bcrypt from 'bcrypt';
import WebSocket from 'ws';
import { createRequire } from 'node:module';
import { setDbClient } from 'express-file-cluster';
import { migrated, insert } from '../postgres/tests/helpers/schema.js';
import { startPgHttp, CookieJar } from './helpers/pgHttp.js';
import { reconcileAllWallets } from '../src/lib/rewards.js';

const require = createRequire(import.meta.url);
type PgPool = { end(): Promise<void> };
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
  directPool = new Pool({ connectionString: fixture.url, max: 6 });
  setDbClient(directPool as unknown as Record<string, unknown>);

  const adminPass = await bcrypt.hash('cutover-admin-pass', 4);
  await insert(fixture.db, 'admins', {
    name: 'Cutover Admin',
    email: 'admin@cutover.test',
    password: adminPass,
    role: 'admin',
    isActive: true,
    permissions: '{*}',
  });

  // Boot compiled production server strictly on PostgreSQL — zero MongoDB env or connection required.
  http = await startPgHttp(fixture.url);
});

afterAll(async () => {
  await http?.close();
  await directPool?.end();
  await fixture?.close();
});

describe('pg cutover — full visitor + admin lifecycle on PostgreSQL with no MongoDB (APP-01, APP-02, APP-03, TXN-01..04)', () => {
  it('completes register -> content -> WS tour -> quiz -> idempotent redeem -> reset -> reporting -> logout end-to-end', async () => {
    const adminJar = new CookieJar();
    const visitorJar = new CookieJar();

    // 1. Admin logs in and creates a place, 4-point route, and 5-question quiz
    expect(
      (await http.request('/auth/login', {
        method: 'POST',
        jar: adminJar,
        body: { email: 'admin@cutover.test', password: 'cutover-admin-pass' },
      })).status,
    ).toBe(200);

    const placeRes = await http.request('/visiting-places', {
      method: 'POST',
      jar: adminJar,
      body: {
        name: 'Patan Durbar Square',
        description: 'Historic royal courtyard walk',
        lat: 27.6727,
        long: 85.3253,
        badge: 'https://example.test/patan-badge.png',
        visit_threshold_meters: 15,
      },
    });
    expect(placeRes.status).toBe(201);
    const placeId = String((placeRes.body as { place: { id: string } }).place.id);

    const waypointsInput = [
      { name: 'Golden Gate', description: 'Start', coordinates: { lat: 27.6727, long: 85.3253 }, index: 0, type: 'start' },
      { name: 'Krishna Mandir', description: 'Milestone', coordinates: { lat: 27.6729, long: 85.3254 }, index: 1, type: 'milestone' },
      { name: 'Museum Courtyard', description: 'Side quest', coordinates: { lat: 27.6731, long: 85.3255 }, index: 2, type: 'side_quest' },
      { name: 'Sundari Chowk', description: 'End', coordinates: { lat: 27.6733, long: 85.3256 }, index: 3, type: 'end' },
    ];
    const bulkRes = await http.request('/visiting-routes/bulk', {
      method: 'POST',
      jar: adminJar,
      body: { visiting_place_id: placeId, points: waypointsInput },
    });
    expect(bulkRes.status).toBe(201);
    const routes = (
      bulkRes.body as { created: Array<{ id: string; coordinates: { lat: string; long: string } }> }
    ).created;
    expect(routes).toHaveLength(4);

    const questions = [0, 1, 2, 3, 4].map((i) => ({
      question: `Patan Question ${i + 1}?`,
      options: ['A', 'B', 'C', 'D'],
      correct_index: i % 4,
    }));
    const quizSave = await http.request(`/visiting-places/${placeId}/quiz`, {
      method: 'PUT',
      jar: adminJar,
      body: { questions },
    });
    expect(quizSave.status).toBe(200);

    // 2. Visitor registers, refreshes token, and checks /auth/me
    const regRes = await http.request('/auth/register', {
      method: 'POST',
      jar: visitorJar,
      body: {
        name: 'Sita Pilgrim',
        email: 'sita@cutover.test',
        password: 'VisitorPassword123!',
      },
    });
    expect(regRes.status).toBe(201);

    const loginRes = await http.request('/auth/login', {
      method: 'POST',
      jar: visitorJar,
      body: { email: 'sita@cutover.test', password: 'VisitorPassword123!' },
    });
    expect(loginRes.status).toBe(200);
    expect((await http.request('/auth/me', { jar: visitorJar })).status).toBe(200);
    expect((await http.request('/auth/refresh', { method: 'POST', jar: visitorJar })).status).toBe(200);

    // 3. Visitor browses places/routes and starts progress
    const placesList = await http.request('/visiting-places', { jar: visitorJar });
    expect(placesList.status).toBe(200);
    expect((placesList.body as { places: Array<{ id: string }> }).places.some((p) => p.id === placeId)).toBe(true);

    const startProg = await http.request('/user-progress', {
      method: 'POST',
      jar: visitorJar,
      body: { visiting_place_id: placeId },
    });
    expect([200, 201]).toContain(startProg.status);

    // 4. Visitor completes all 4 checkpoints via authenticated WebSocket pathfinder
    const ticketRes = await http.request('/ws/ticket', { jar: visitorJar });
    expect(ticketRes.status).toBe(200);
    const ticket = String((ticketRes.body as { ticket: string }).ticket);

    const wsUrl = `${http.wsUrl}?ticket=${encodeURIComponent(ticket)}&visiting_place_id=${encodeURIComponent(placeId)}`;
    const ws = new WebSocket(wsUrl);
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });
    const reader = frameReader(ws);

    try {
      for (const wp of routes) {
        ws.send(JSON.stringify({ type: 'location', lat: Number(wp.coordinates.lat), long: Number(wp.coordinates.long) }));
        const prox = await reader.nextOfType('progress');
        expect(prox.arrived).toBe(true);
        ws.send(JSON.stringify({ type: 'confirm_visit', route_id: wp.id }));
        const visitRes = await reader.nextOfType('visit_result');
        expect(visitRes.confirmed).toBe(true);
        await reader.nextOfType('progress');
      }

      // Balance after tour: milestone (10) + side_quest (25) + place_complete (20) = 55
      const ptsAfterTour = await http.request('/user/points', { jar: visitorJar });
      expect(ptsAfterTour.status).toBe(200);
      expect((ptsAfterTour.body as { total: number }).total).toBe(55);

      // 5. Visitor fetches & completes quiz (5/5 = +35 -> total 90)
      const quizGet = await http.request(`/visiting-places/${placeId}/quiz`, { jar: visitorJar });
      expect(quizGet.status).toBe(200);
      expect((quizGet.body as { locked: boolean }).locked).toBe(false);

      const quizAttempt = await http.request(`/visiting-places/${placeId}/quiz/attempt`, {
        method: 'POST',
        jar: visitorJar,
        body: { answers: [0, 1, 2, 3, 0] },
      });
      expect(quizAttempt.status).toBe(200);
      expect((quizAttempt.body as { correct_count: number; points_awarded: number }).correct_count).toBe(5);
      expect((quizAttempt.body as { points_awarded: number }).points_awarded).toBe(35);

      // 6. Visitor redeems 'canteen-tea' (30 pts -> 60 pts) with Idempotency-Key & retries identically
      const redeem1 = await http.request('/user/points/redeem', {
        method: 'POST',
        jar: visitorJar,
        headers: { 'Idempotency-Key': 'cutover-redeem-key-1' },
        body: { reward_id: 'canteen-tea' },
      });
      expect(redeem1.status).toBe(200);
      expect((redeem1.body as { total: number }).total).toBe(60);

      const redeemRetry = await http.request('/user/points/redeem', {
        method: 'POST',
        jar: visitorJar,
        headers: { 'Idempotency-Key': 'cutover-redeem-key-1' },
        body: { reward_id: 'canteen-tea' },
      });
      expect(redeemRetry.status).toBe(200);
      expect((redeemRetry.body as { total: number; replayed?: boolean }).total).toBe(60);
      expect((redeemRetry.body as { replayed?: boolean }).replayed).toBe(true);

      // 7. Reset progress, re-walk all 4 checkpoints over WS — once-ever awards stay at 60 & badge persists!
      expect(
        (await http.request('/user-progress/reset', {
          method: 'POST',
          jar: visitorJar,
          body: { visiting_place_id: placeId },
        })).status,
      ).toBe(200);

      for (const wp of routes) {
        ws.send(JSON.stringify({ type: 'location', lat: Number(wp.coordinates.lat), long: Number(wp.coordinates.long) }));
        await reader.nextOfType('progress');
        ws.send(JSON.stringify({ type: 'confirm_visit', route_id: wp.id }));
        const vr = await reader.nextOfType('visit_result');
        expect(vr.confirmed).toBe(true);
        await reader.nextOfType('progress');
      }
    } finally {
      ws.terminate();
    }

    const ptsAfterResetWalk = await http.request('/user/points', { jar: visitorJar });
    expect((ptsAfterResetWalk.body as { total: number }).total).toBe(60);

    // 8. Reporting endpoints & wallet ledger reconciliation
    const summaryRes = await http.request('/user-progress/summary', { jar: visitorJar });
    expect(summaryRes.status).toBe(200);
    expect((summaryRes.body as { trips: Array<{ badge_earned: boolean }> }).trips[0]!.badge_earned).toBe(true);

    const lbRes = await http.request('/users/leaderboard?by=milestones', { jar: visitorJar });
    expect(lbRes.status).toBe(200);
    expect((lbRes.body as { entries: Array<{ name: string }> }).entries[0]!.name).toBe('Sita Pilgrim');

    const analyticsRes = await http.request('/admin/analytics?days=30', { jar: adminJar });
    expect(analyticsRes.status).toBe(200);
    expect((analyticsRes.body as { places: Array<{ completed: number }> }).places[0]!.completed).toBe(1);

    expect((await reconcileAllWallets()).ok).toBe(true);
    expect((await reconcileAllWallets()).mismatches).toEqual([]);

    // 9. Logout revokes session so refresh fails with 401
    expect((await http.request('/auth/logout', { method: 'POST', jar: visitorJar })).status).toBe(200);
    expect((await http.request('/auth/refresh', { method: 'POST', jar: visitorJar })).status).toBe(401);
  });
});
