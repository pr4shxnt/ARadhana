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
