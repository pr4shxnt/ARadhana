import http from 'node:http';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import bcrypt from 'bcrypt';
import WebSocket from 'ws';
import { SignJWT } from 'jose';
import { createRequire } from 'node:module';
import { setDbClient } from 'express-file-cluster';
import { migrated, insert } from '../postgres/tests/helpers/schema.js';
import { startPgHttp, CookieJar } from './helpers/pgHttp.js';
import { attachPathfinderWebSocketServer } from '../src/ws/pathfinder.js';
import { evaluateProximity, confirmVisit } from '../src/lib/proximity.js';

const require = createRequire(import.meta.url);
type PgPool = { end(): Promise<void> };
const { Pool } = require('pg') as { Pool: new (cfg: { connectionString: string; max: number }) => PgPool };

const TEST_JWT_SECRET = 'pg-test-only-secret-with-no-production-use';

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

async function openSocket(url: string): Promise<WebSocket> {
  const ws = new WebSocket(url);
  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
  return ws;
}

let fixture: Awaited<ReturnType<typeof migrated>>;
let serverHttp: Awaited<ReturnType<typeof startPgHttp>>;
let directPool: PgPool;
let userJar: CookieJar;
let userId: string;
let placeId: string;
let wp1: { id: string; lat: number; long: number };
let wp2: { id: string; lat: number; long: number };

beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  fixture = await migrated();
  directPool = new Pool({ connectionString: fixture.url, max: 8 });
  setDbClient(directPool as unknown as Record<string, unknown>);

  const pass = await bcrypt.hash('ws-gps-pass', 4);
  const user = await insert(fixture.db, 'users', {
    name: 'Trail Walker',
    email: 'walker@wsgps.test',
    password: pass,
    role: 'user',
    isActive: true,
    isVerified: true,
  });
  userId = String(user.id);

  const place = await insert(fixture.db, 'places', {
    name: 'WS GPS Shrine',
    description: 'Shrine for WS GPS policy verification',
    lat: 27.702,
    long: 85.348,
    visit_threshold_meters: 10,
    visitor_count: 0,
  });
  placeId = String(place.id);

  const r1 = await insert(fixture.db, 'waypoints', {
    place: placeId,
    name: 'Gate 1',
    description: 'Start',
    lat: 27.702,
    long: 85.348,
    index: 0,
    type: 'start',
  });
  const r2 = await insert(fixture.db, 'waypoints', {
    place: placeId,
    name: 'Shrine 2',
    description: 'Milestone',
    lat: 27.7025,
    long: 85.348,
    index: 1,
    type: 'milestone',
  });
  wp1 = { id: String(r1.id), lat: 27.702, long: 85.348 };
  wp2 = { id: String(r2.id), lat: 27.7025, long: 85.348 };

  serverHttp = await startPgHttp(fixture.url);
  userJar = new CookieJar();
  expect(
    (await serverHttp.request('/auth/login', {
      method: 'POST',
      jar: userJar,
      body: { email: 'walker@wsgps.test', password: 'ws-gps-pass' },
    })).status,
  ).toBe(200);
});

afterAll(async () => {
  await serverHttp?.close();
  await directPool?.end();
  await fixture?.close();
});

describe('pg ws gps — frame validation, fix-age/accuracy gates, and coalesced serialization (GPS-04, GPS-05)', () => {
  it('rejects invalid, stale, coarse, and out-of-order seq frames without overwriting last accepted location', async () => {
    const ticket = String((await serverHttp.request('/ws/ticket', { jar: userJar })).body.ticket);
    const ws = await openSocket(`${serverHttp.wsUrl}?ticket=${encodeURIComponent(ticket)}&visiting_place_id=${placeId}`);
    const reader = frameReader(ws);

    try {
      const now = Date.now();

      // Out-of-bounds coordinates rejected
      ws.send(JSON.stringify({ type: 'location', seq: 1, lat: 95, long: 85.348, accuracy: 5, sampleTimestamp: now }));
      expect(await reader.next()).toMatchObject({ type: 'error', code: 'invalid_coordinates' });

      // Negative accuracy rejected
      ws.send(JSON.stringify({ type: 'location', seq: 1, lat: wp1.lat, long: wp1.long, accuracy: -1, sampleTimestamp: now }));
      expect(await reader.next()).toMatchObject({ type: 'error', code: 'invalid_accuracy' });

      // Coarse accuracy (>35m) rejected
      ws.send(JSON.stringify({ type: 'location', seq: 1, lat: wp1.lat, long: wp1.long, accuracy: 45, sampleTimestamp: now }));
      expect(await reader.next()).toMatchObject({ type: 'error', code: 'coarse_accuracy' });

      // Stale sampleTimestamp (>10s old) rejected
      ws.send(JSON.stringify({ type: 'location', seq: 1, lat: wp1.lat, long: wp1.long, accuracy: 5, sampleTimestamp: now - 15_000 }));
      expect(await reader.next()).toMatchObject({ type: 'error', code: 'stale_sample' });

      // Future sampleTimestamp (>5s ahead) rejected
      ws.send(JSON.stringify({ type: 'location', seq: 1, lat: wp1.lat, long: wp1.long, accuracy: 5, sampleTimestamp: now + 10_000 }));
      expect(await reader.next()).toMatchObject({ type: 'error', code: 'future_timestamp' });

      // Accuracy 25m is accepted for tracking (<=35m) but REFUSED at confirm_visit (>20m)
      ws.send(JSON.stringify({ type: 'location', seq: 2, lat: wp1.lat, long: wp1.long, accuracy: 25, sampleTimestamp: Date.now() }));
      expect(await reader.nextOfType('progress')).toMatchObject({ type: 'progress', seq: 2, thresholdMeters: 10, arrived: true });

      ws.send(JSON.stringify({ type: 'confirm_visit', route_id: wp1.id }));
      expect(await reader.nextOfType('visit_result')).toMatchObject({
        type: 'visit_result',
        confirmed: false,
        code: 'poor_accuracy',
      });

      // Accept high-quality fix at wp1 with seq=5
      ws.send(JSON.stringify({ type: 'location', seq: 5, lat: wp1.lat, long: wp1.long, accuracy: 8, sampleTimestamp: Date.now() }));
      expect(await reader.nextOfType('progress')).toMatchObject({ type: 'progress', seq: 5, arrived: true });

      // Out-of-order regressing seq=4 at faraway coordinates is rejected AND does NOT overwrite seq=5!
      ws.send(JSON.stringify({ type: 'location', seq: 4, lat: 27.9, long: 85.9, accuracy: 5, sampleTimestamp: Date.now() }));
      expect(await reader.next()).toMatchObject({ type: 'error', code: 'stale_seq', seq: 4 });

      // Confirm succeeds against preserved seq=5 location at wp1
      ws.send(JSON.stringify({ type: 'confirm_visit', route_id: wp1.id }));
      expect(await reader.nextOfType('visit_result')).toMatchObject({
        type: 'visit_result',
        confirmed: true,
        route_id: wp1.id,
        seq: 5,
      });
      expect(await reader.nextOfType('progress')).toMatchObject({
        type: 'progress',
        seq: 5,
        nextWaypoint: { id: wp2.id },
      });
    } finally {
      ws.terminate();
    }
  });

  it('enforces fix-age rejection at confirm_visit and coalesces burst location floods under DB latency', async () => {
    let fakeNow = Date.now();
    let inFlight = 0;
    let maxConcurrency = 0;
    let evalCalls = 0;

    const rawServer = http.createServer();
    attachPathfinderWebSocketServer(rawServer, {
      policy: { maxConfirmFixAgeMs: 500, maxConfirmSampleAgeMs: 500 },
      now: () => fakeNow,
      evaluateProximityFn: async (params) => {
        evalCalls += 1;
        inFlight += 1;
        maxConcurrency = Math.max(maxConcurrency, inFlight);
        await new Promise((r) => setTimeout(r, 60));
        try {
          return await evaluateProximity(params);
        } finally {
          inFlight -= 1;
        }
      },
      confirmVisitFn: async (params) => {
        inFlight += 1;
        maxConcurrency = Math.max(maxConcurrency, inFlight);
        try {
          return await confirmVisit(params);
        } finally {
          inFlight -= 1;
        }
      },
    });

    await new Promise<void>((resolve) => rawServer.listen(0, '127.0.0.1', () => resolve()));
    const addr = rawServer.address() as { port: number };
    const ticket = await new SignJWT({ id: userId, role: 'user', email: 'walker@wsgps.test', purpose: 'ws-ticket' })
      .setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime('2m')
      .sign(new TextEncoder().encode(TEST_JWT_SECRET));

    const ws = await openSocket(`ws://127.0.0.1:${addr.port}/ws/pathfinder?ticket=${encodeURIComponent(ticket)}&visiting_place_id=${placeId}`);
    const reader = frameReader(ws);

    try {
      // 1. Send valid fix at wp2, advance clock past 500ms fix-age limit, confirm MUST be refused as stale_fix
      ws.send(JSON.stringify({ type: 'location', seq: 1, lat: wp2.lat, long: wp2.long, accuracy: 6, sampleTimestamp: fakeNow }));
      expect(await reader.nextOfType('progress')).toMatchObject({ type: 'progress', seq: 1, arrived: true });

      fakeNow += 600;
      ws.send(JSON.stringify({ type: 'confirm_visit', route_id: wp2.id }));
      expect(await reader.nextOfType('visit_result')).toMatchObject({
        type: 'visit_result',
        confirmed: false,
        code: 'stale_fix',
      });

      // 2. Burst flood: send 30 rapid locations (seq 2..31, seq 2..30 far away, seq 31 on wp2) + confirm_visit
      evalCalls = 0;
      for (let seq = 2; seq <= 31; seq += 1) {
        const atTarget = seq === 31;
        ws.send(
          JSON.stringify({
            type: 'location',
            seq,
            lat: atTarget ? wp2.lat : wp2.lat + 0.005,
            long: wp2.long,
            accuracy: 6,
            sampleTimestamp: fakeNow,
          }),
        );
      }
      ws.send(JSON.stringify({ type: 'confirm_visit', route_id: wp2.id }));

      const visitRes = await reader.nextOfType('visit_result');
      expect(visitRes).toMatchObject({
        type: 'visit_result',
        confirmed: true,
        route_id: wp2.id,
        seq: 31,
      });
      const finalProgress = await reader.nextOfType('progress');
      expect(finalProgress).toMatchObject({ type: 'progress', seq: 31, allVisited: true });

      // Strict serialization & burst coalescing verified!
      expect(maxConcurrency).toBe(1);
      expect(evalCalls).toBeLessThanOrEqual(2);
    } finally {
      ws.terminate();
      await new Promise<void>((resolve) => rawServer.close(() => resolve()));
    }
  });
});
