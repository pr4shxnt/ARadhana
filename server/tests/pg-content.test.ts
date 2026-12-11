import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import bcrypt from 'bcrypt';
import { WebSocket } from 'ws';
import { SignJWT } from 'jose';
import { migrated, insert } from '../postgres/tests/helpers/schema.js';
import { startPgHttp, CookieJar } from './helpers/pgHttp.js';

let fixture: Awaited<ReturnType<typeof migrated>>;
let http: Awaited<ReturnType<typeof startPgHttp>>;
let admin: CookieJar;
let visitor: CookieJar;
let userId: string;
beforeAll(async () => {
  fixture = await migrated();
  const password = await bcrypt.hash('content-password', 4);
  const user = await insert(fixture.db, 'users', { name: 'Visitor', email: 'visitor@content.test', password, role: 'user', isActive: true, isVerified: true });
  userId = String(user.id);
  await insert(fixture.db, 'admins', { name: 'Admin', email: 'admin@content.test', password, role: 'admin', isActive: true, permissions: '{}' });
  http = await startPgHttp(fixture.url);
  admin = new CookieJar(); visitor = new CookieJar();
  expect((await http.request('/auth/login', { method: 'POST', jar: admin, body: { email: 'admin@content.test', password: 'content-password' } })).status).toBe(200);
  expect((await http.request('/auth/login', { method: 'POST', jar: visitor, body: { email: 'visitor@content.test', password: 'content-password' } })).status).toBe(200);
});
afterAll(async () => { await http?.close(); await fixture?.close(); });

async function place() {
  const result = await http.request('/visiting-places', { method: 'POST', jar: admin, body: { name: 'Courtyard', description: 'Tour', lat: '0', long: '85.3', visit_threshold_meters: 12 } });
  expect(result.status).toBe(201);
  return result.body.place;
}
const point = (index: number) => ({ name: `Gate ${index}`, description: 'Checkpoint', type: 'node', index, coordinates: { lat: '0', long: '85.3' } });

describe('pg content', () => {
  it('creates numeric places/waypoints but retains string-coordinate DTOs and ordered equal-position waypoints', async () => {
    const p = await place();
    expect(p).toMatchObject({ lat: '0', long: '85.3', visitor_count: 0 });
    expect((await http.request('/visiting-places', { jar: visitor })).body.places.some((row: { id: string }) => row.id === p.id)).toBe(true);
    for (const index of [2, 0, 1]) {
      const made = await http.request('/visiting-routes', { method: 'POST', jar: admin, body: { ...point(index), visiting_place_id: p.id } });
      expect(made.status).toBe(201);
      expect(made.body.route).toMatchObject({ visiting_place_id: p.id, coordinates: point(index).coordinates });
    }
    const routes = await http.request(`/visiting-routes?visiting_place_id=${p.id}`, { jar: visitor });
    expect(routes.body.routes.map((r: { index: number }) => r.index)).toEqual([0, 1, 2]);
    expect((await http.request(`/visiting-places/${p.id}`, { method: 'PUT', jar: admin, body: { name: 'Updated', lat: '-90', long: '180' } })).body.place).toMatchObject({ name: 'Updated', lat: '-90', long: '180' });
  });
  it('rejects malformed numeric inputs, duplicate orders and unauthorized mutations without PostgreSQL errors', async () => {
    const p = await place();
    for (const bad of ['27junk', '', 'Infinity', '91', {}, null]) expect((await http.request('/visiting-places', { method: 'POST', jar: admin, body: { name: 'Bad', description: 'Bad', lat: bad, long: '85' } })).status).toBe(400);
    expect((await http.request(`/visiting-places/${p.id}`, { method: 'PUT', jar: admin, body: { visit_threshold_meters: 0 } })).status).toBe(400);
    expect((await http.request('/visiting-routes', { method: 'POST', jar: visitor, body: { ...point(0), visiting_place_id: p.id } })).status).toBe(403);
    for (const index of [-1, 0.5, '0']) expect((await http.request('/visiting-routes', { method: 'POST', jar: admin, body: { ...point(0), index, visiting_place_id: p.id } })).status).toBe(400);
    expect((await http.request('/visiting-routes', { method: 'POST', jar: admin, body: { ...point(0), visiting_place_id: p.id } })).status).toBe(201);
    expect((await http.request('/visiting-routes', { method: 'POST', jar: admin, body: { ...point(0), visiting_place_id: p.id } })).status).toBe(409);
    expect((await http.request('/visiting-routes/not-an-id', { jar: visitor })).status).toBe(400);
    expect((await http.request('/visiting-routes/66a000000000000000000099', { jar: visitor })).status).toBe(404);
  });
  it('validates bulk entries before one atomic insertion and returns compatible created/failed fields', async () => {
    const p = await place();
    const bad = await http.request('/visiting-routes/bulk', { method: 'POST', jar: admin, body: { visiting_place_id: p.id, points: [point(0), { ...point(1), coordinates: { lat: 'oops', long: '85' } }] } });
    expect(bad.status).toBe(400);
    expect((await fixture.db.query('SELECT count(*)::int AS n FROM waypoints WHERE place=$1', [p.id])).rows[0].n).toBe(0);
    const created = await http.request('/visiting-routes/bulk', { method: 'POST', jar: admin, body: { visiting_place_id: p.id, points: [point(0), point(1)] } });
    expect(created.status).toBe(201); expect(created.body.failed).toEqual([]); expect(created.body.created).toHaveLength(2);
    const conflict = await http.request('/visiting-routes/bulk', { method: 'POST', jar: admin, body: { visiting_place_id: p.id, points: [point(2), point(0)] } });
    expect(conflict.status).toBe(409);
    expect((await fixture.db.query('SELECT count(*)::int AS n FROM waypoints WHERE place=$1', [p.id])).rows[0].n).toBe(2);
  });
  it('preserves historical place/waypoint records on restricted deletes', async () => {
    const p = await place();
    const waypoint = await insert(fixture.db, 'waypoints', { place: p.id, name: 'Historic', description: 'Visited', type: 'node', lat: 0, long: 85.3, index: 0 });
    await insert(fixture.db, 'visits', { user: userId, waypoint: waypoint.id, waypoint_type: 'node', visited_at: new Date() });
    const removedWaypoint = await http.request(`/visiting-routes/${waypoint.id}`, { method: 'DELETE', jar: admin });
    expect(removedWaypoint, JSON.stringify(removedWaypoint.body)).toMatchObject({ status: 409 });
    const removed = await http.request(`/visiting-places/${p.id}`, { method: 'DELETE', jar: admin });
    expect(removed, JSON.stringify(removed.body)).toMatchObject({ status: 409 });
    expect((await fixture.db.query('SELECT count(*)::int AS n FROM waypoints WHERE place=$1', [p.id])).rows[0].n).toBe(1);
    const empty = await place(); expect((await http.request(`/visiting-places/${empty.id}`, { method: 'DELETE', jar: admin })).status).toBe(200);
  });
  it('resolves entity-qualified legacy bookmarks and updates/deletes unreferenced waypoints', async () => {
    const p = await place();
    const made = await http.request('/visiting-routes', { method: 'POST', jar: admin, body: { ...point(0), visiting_place_id: p.id } });
    const manifest = await insert(fixture.db, 'importmanifests', { source: 'content-bookmarks', snapshot_digest: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', captured_at: new Date(), status: 'reconciled', counts: {}, provenance: { synthetic: true } });
    const legacyPlace = '66a000000000000000000010'; const legacyWaypoint = '66a000000000000000000011';
    for (const [entity, legacy_id, target, id] of [['VisitingPlace', legacyPlace, 'place', p.id], ['VisitingRoutes', legacyWaypoint, 'waypoint', made.body.route.id]]) await insert(fixture.db, 'legacymaps', { manifest: manifest.id, source: 'content-bookmarks', entity, legacy_id, [target]: id, provenance: { synthetic: true } });
    expect((await http.request(`/visiting-places/${legacyPlace}`, { jar: admin })).body.place.id).toBe(p.id);
    expect((await http.request(`/visiting-routes/${legacyWaypoint}`, { jar: visitor })).body.route.id).toBe(made.body.route.id);
    expect((await http.request(`/visiting-routes?visiting_place_id=${legacyPlace}`, { jar: visitor })).body.routes).toHaveLength(1);
    const free = await http.request('/visiting-routes', { method: 'POST', jar: admin, body: { ...point(1), visiting_place_id: p.id } });
    expect((await http.request(`/visiting-routes/${free.body.route.id}`, { method: 'PUT', jar: admin, body: { coordinates: { lat: '-1', long: '2' } } })).body.route.coordinates).toEqual({ lat: '-1', long: '2' });
    expect((await http.request(`/visiting-routes/${free.body.route.id}`, { method: 'DELETE', jar: admin })).status).toBe(200);
  });
});

describe('pg ws and progress', () => {
  it('starts concurrent progress once and atomically resets steps while preserving permanent activity', async () => {
    const p = await place();
    const waypoint = await insert(fixture.db, 'waypoints', { place: p.id, name: 'Visited node', description: 'History', type: 'node', lat: 0, long: 85.3, index: 0 });
    expect((await http.request(`/user-progress?visiting_place_id=${p.id}`, { jar: visitor })).body.progress).toBeNull();
    const started = await Promise.all([1, 2, 3].map(() => http.request('/user-progress', { method: 'POST', jar: visitor, body: { visiting_place_id: p.id } })));
    expect(started.map(result => result.status)).toEqual([200, 200, 200]);
    expect(new Set(started.map(result => result.body.progress.id)).size).toBe(1);
    expect(started[0].body.progress.route_progress).toEqual([{ route_id: waypoint.id, route_index: 0, visited: false }]);
    await fixture.db.query('UPDATE progresssteps SET visited=true WHERE progress=$1', [started[0].body.progress.id]);
    const visit = await insert(fixture.db, 'visits', { user: userId, waypoint: waypoint.id, waypoint_type: 'node', visited_at: new Date() });
    const wallet = await insert(fixture.db, 'wallets', { user: userId, total: 0 });
    const beforeVisit = (await fixture.db.query('SELECT * FROM visits WHERE id=$1', [visit.id])).rows;
    const beforeWallet = (await fixture.db.query('SELECT * FROM wallets WHERE id=$1', [wallet.id])).rows;
    const reset = await http.request('/user-progress/reset', { method: 'POST', jar: visitor, body: { visiting_place_id: p.id } });
    expect(reset.status).toBe(200); expect(reset.body.progress.route_progress[0].visited).toBe(false);
    expect((await fixture.db.query('SELECT * FROM visits WHERE id=$1', [visit.id])).rows).toEqual(beforeVisit);
    expect((await fixture.db.query('SELECT * FROM wallets WHERE id=$1', [wallet.id])).rows).toEqual(beforeWallet);
    expect((await http.request('/user-progress', { method: 'POST', jar: visitor, body: { visiting_place_id: 'bad-id' } })).status).toBe(400);
  });
  it('authenticates UUID tickets and sends compatible progress/visit frames over real sockets', async () => {
    const p = await place();
    const waypoint = await insert(fixture.db, 'waypoints', { place: p.id, name: 'WS gate', description: 'Gate', type: 'node', lat: 0, long: 85.3, index: 0 });
    const ticket = (await http.request('/ws/ticket', { jar: visitor })).body.ticket;
    const ws = await openSocket(`${http.wsUrl}?ticket=${encodeURIComponent(ticket)}&visiting_place_id=${p.id}`);
    const next = frameReader(ws);
    try {
      ws.send(JSON.stringify({ type: 'confirm_visit', route_id: waypoint.id }));
      expect(await next()).toMatchObject({ type: 'visit_result', confirmed: false });
      ws.send(JSON.stringify({ type: 'location', lat: 0, long: 85.3 }));
      expect(await next()).toMatchObject({ type: 'progress', nextWaypoint: { id: waypoint.id, coordinates: { lat: '0', long: '85.3' } }, distanceMeters: 0, arrived: true, allVisited: false });
      ws.send(JSON.stringify({ type: 'confirm_visit', route_id: waypoint.id }));
      expect(await next()).toMatchObject({ type: 'visit_result', confirmed: true, route_id: waypoint.id });
      expect(await next()).toMatchObject({ type: 'progress', allVisited: true });
      ws.send('null');
      expect(await next()).toMatchObject({ type: 'error' });
    } finally { ws.terminate(); }
  });
  it('rejects old ticket identities and malformed/missing place IDs during upgrade', async () => {
    const ticketFor = (id: string) => new SignJWT({ id, role: 'user', email: 'visitor@content.test', purpose: 'ws-ticket' }).setProtectedHeader({ alg: 'HS256' }).setExpirationTime('1m').sign(new TextEncoder().encode('pg-test-only-secret-with-no-production-use'));
    const p = await place();
    await expect(openSocket(`${http.wsUrl}?ticket=${await ticketFor('66a000000000000000000001')}&visiting_place_id=${p.id}`)).rejects.toThrow('401');
    await expect(openSocket(`${http.wsUrl}?ticket=${await ticketFor(userId)}&visiting_place_id=bad`)).rejects.toThrow('400');
    await expect(openSocket(`${http.wsUrl}?ticket=${await ticketFor(userId)}&visiting_place_id=00000000-0000-0000-0000-000000000001`)).rejects.toThrow('404');
  });
});

function openSocket(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url); const timer = setTimeout(() => { ws.terminate(); reject(new Error('WebSocket timeout')); }, 4000);
    ws.once('open', () => { clearTimeout(timer); resolve(ws); });
    ws.once('error', error => { clearTimeout(timer); reject(error); });
  });
}
function frameReader(ws: WebSocket): () => Promise<Record<string, unknown>> {
  const queue: Record<string, unknown>[] = [];
  const waiters: ((frame: Record<string, unknown>) => void)[] = [];
  ws.on('message', (raw: Buffer) => {
    const parsed = JSON.parse(raw.toString()) as Record<string, unknown>;
    const waiter = waiters.shift();
    if (waiter) waiter(parsed);
    else queue.push(parsed);
  });
  return () => {
    if (queue.length > 0) return Promise.resolve(queue.shift()!);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Frame timeout')), 4000);
      waiters.push((frame) => { clearTimeout(timer); resolve(frame); });
    });
  };
}
