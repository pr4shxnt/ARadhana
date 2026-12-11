import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import bcrypt from 'bcrypt';
import { SignJWT } from 'jose';
import { migrated, insert } from '../postgres/tests/helpers/schema.js';
import { startPgHttp, CookieJar } from './helpers/pgHttp.js';

let fixture: Awaited<ReturnType<typeof migrated>>;
let http: Awaited<ReturnType<typeof startPgHttp>>;
const password = 'pg-synthetic-password';
let user: Record<string, unknown>;
let admin: Record<string, unknown>;
beforeAll(async () => {
  fixture = await migrated();
  const hash = await bcrypt.hash(password, 4);
  user = await insert(fixture.db, 'users', { name: 'Visitor', email: 'shared@example.test', password: hash, role: 'user', isActive: true, isVerified: false });
  admin = await insert(fixture.db, 'admins', { name: 'Curator', email: 'shared@example.test', password: await bcrypt.hash('admin-password', 4), role: 'admin', isActive: true, permissions: '{}' });
  http = await startPgHttp(fixture.url);
});

describe('pg users', () => {
  it('pages admin users safely, enforces roles and rejects malformed or unknown legacy IDs', async () => {
    const jar = await login(true);
    const listed = await http.request('/admin/users?page=1&limit=1', { jar });
    expect(listed.status).toBe(200);
    expect(listed.body.users).toHaveLength(1);
    expect(listed.body.total).toBeGreaterThanOrEqual(1);
    for (const secret of ['password', 'verifyToken', 'refreshToken']) expect(listed.body.users[0]).not.toHaveProperty(secret);
    expect((await http.request('/admin/users?limit=-10', { jar })).status).toBe(400);
    expect((await http.request('/admin/users/bad-id', { jar })).status).toBe(400);
    expect((await http.request('/admin/users/66a000000000000000000001', { jar })).status).toBe(404);
    expect((await http.request('/admin/users', { jar: await login() })).status).toBe(403);
  });
  it('updates profile/avatar, searches bounded public cards and keeps profile/CSV credentials private', async () => {
    const jar = await login();
    expect((await http.request('/user/profile', { method: 'PUT', jar, body: { name: 'Updated Visitor', avatar: null } })).status).toBe(200);
    expect((await http.request('/user/avatar', { method: 'POST', jar, body: { url: 'https://example.test/avatar.png' } })).status).toBe(200);
    const profile = await http.request('/user/profile', { jar });
    expect(profile.body.user).toMatchObject({ name: 'Updated Visitor', avatar: 'https://example.test/avatar.png', isActive: true, isVerified: false });
    const found = await http.request('/users/search?q=Updated', { jar });
    expect(found.status).toBe(200);
    expect(found.body.users).toHaveLength(1);
    expect(found.body.users[0]).not.toHaveProperty('email');
    const publicProfile = await http.request(`/users/${user.id}`, { jar });
    expect(publicProfile.status).toBe(200);
    expect(publicProfile.body.user).not.toHaveProperty('email');
    expect(publicProfile.body.trips).toEqual([]);
    const place = await insert(fixture.db, 'places', { name: 'Courtyard', description: 'Tour', lat: 27.7, long: 85.3, visit_threshold_meters: 10, visitor_count: 0 });
    const waypoint = await insert(fixture.db, 'waypoints', { place: place.id, name: 'Gate', description: 'Milestone', type: 'milestone', lat: 27.7, long: 85.3, index: 0 });
    const progress = await insert(fixture.db, 'progresses', { user: user.id, place: place.id });
    await insert(fixture.db, 'progresssteps', { progress: progress.id, place: place.id, waypoint: waypoint.id, index: 0, visited: false });
    const pending = await http.request(`/users/${user.id}`, { jar });
    expect(pending.body.trips[0]).toMatchObject({ total_points: 1, visited_points: 0, badge_earned: false });
    await insert(fixture.db, 'visits', { user: user.id, waypoint: waypoint.id, waypoint_type: 'milestone', visited_at: new Date() });
    const completed = await http.request(`/users/${user.id}`, { jar });
    expect(completed.body.trips[0]).toMatchObject({ badge_earned: true, milestones: [{ name: 'Gate', visited: false }] });
    expect(completed.body.user.milestones).toMatchObject([{ name: 'Gate' }]);
    const exported = await http.request('/admin/users/export', { jar: await login(true) });
    expect(exported.status).toBe(200);
    expect(exported.body).toContain('Updated Visitor');
    expect(exported.body).not.toContain('refreshToken');
    expect((await http.request('/user/avatar', { method: 'DELETE', jar })).status).toBe(200);
  });
  it('creates, controls and deletes users, mapping retained-history deletion to 409', async () => {
    const jar = await login(true);
    const created = await http.request('/admin/users', { method: 'POST', jar, body: { name: 'Managed', email: 'managed@example.test', password } });
    expect(created.status).toBe(201);
    const id = created.body.user.id;
    for (const suffix of ['suspend', 'activate', 'verify']) expect((await http.request(`/admin/users/${id}/${suffix}`, { method: 'POST', jar, body: {} })).status).toBe(200);
    expect((await http.request(`/admin/users/${id}`, { jar })).body.user).toMatchObject({ isVerified: true, isActive: true });
    await insert(fixture.db, 'wallets', { user: id, total: 0 });
    expect((await http.request(`/admin/users/${id}`, { method: 'DELETE', jar })).status).toBe(409);
    expect((await http.request(`/admin/users/${id}`, { method: 'PUT', jar, body: { email: user.email } })).status).toBe(409);
    expect((await http.request(`/admin/users/${id}`, { method: 'PUT', jar, body: { role: 'admin' } })).status).toBe(400);
    const clean = await http.request('/admin/users', { method: 'POST', jar, body: { name: 'Clean', email: 'clean@example.test', password } });
    expect((await http.request(`/admin/users/${clean.body.user.id}`, { method: 'DELETE', jar })).status).toBe(200);
  });
  it('validates password changes and consumes reset and verification tokens once', async () => {
    const jar = await login();
    expect((await http.request('/auth/change-password', { method: 'POST', jar, body: { oldPassword: 'wrong', newPassword: 'changed-password' } })).status).toBe(401);
    expect((await http.request('/auth/change-password', { method: 'POST', jar, body: { oldPassword: password, newPassword: 'changed-password' } })).status).toBe(200);
    expect((await http.request('/auth/forgot-password', { method: 'POST', body: { email: user.email } })).status).toBe(200);
    const token = (await fixture.db.query('SELECT "resetToken" FROM users WHERE id=$1', [user.id])).rows[0].resetToken;
    const reset = { token, password };
    expect((await http.request('/auth/reset-password', { method: 'POST', body: reset })).status).toBe(200);
    expect((await http.request('/auth/reset-password', { method: 'POST', body: reset })).status).toBe(400);
    expect((await http.request('/auth/reset-password', { method: 'POST', body: { token: { not: '' }, password } })).status).toBe(400);
    expect((await http.request('/auth/verify-email', { method: 'POST', body: { email: user.email } })).status).toBe(200);
    const verify = (await fixture.db.query('SELECT "verifyToken" FROM users WHERE id=$1', [user.id])).rows[0].verifyToken;
    expect((await http.request(`/auth/verify-email?token=${verify}`)).status).toBe(200);
    expect((await http.request(`/auth/verify-email?token=${verify}`)).status).toBe(400);
  });
  it('requires the real password before deleting an account and refuses historical accounts', async () => {
    const jar = await login();
    const exported = await http.request('/user/account', { jar });
    expect(exported.status).toBe(200);
    expect(exported.body.data.user).not.toHaveProperty('password');
    expect((await http.request('/user/account', { method: 'DELETE', jar, body: { password: 'wrong' } })).status).toBe(401);
    await insert(fixture.db, 'wallets', { user: user.id, total: 0 });
    expect((await http.request('/user/account', { method: 'DELETE', jar, body: { password } })).status).toBe(409);
  });
});
afterAll(async () => { try { await http?.close(); } finally { await fixture?.close(); } });
async function login(asAdmin = false) {
  const jar = new CookieJar();
  const result = await http.request('/auth/login', { method: 'POST', jar, body: { email: user.email, password: asAdmin ? 'admin-password' : password } });
  expect(result.status).toBe(200);
  return jar;
}
describe('pg auth', () => {
  it('registers with a safe DTO and rejects object-shaped credentials', async () => {
    const registered = await http.request('/auth/register', { method: 'POST', body: { name: 'New Visitor', email: 'registered@example.test', password } });
    expect(registered.status).toBe(201);
    expect(registered.body.user).toMatchObject({ name: 'New Visitor', role: 'user', isVerified: false });
    expect(http.emails.at(-1)).toMatchObject({ name: 'SendEmail', payload: { to: 'registered@example.test' } });
    for (const key of ['password', 'verifyToken', 'resetToken', 'refreshToken']) expect(registered.body.user).not.toHaveProperty(key);
    expect((await http.request('/auth/register', { method: 'POST', body: { name: 'Duplicate', email: 'registered@example.test', password } })).status).toBe(409);
    for (const body of [{ email: { not: '' }, password }, { email: user.email, password: {} }]) expect((await http.request('/auth/login', { method: 'POST', body })).status).toBe(400);
    expect((await http.request('/auth/refresh', { method: 'POST', body: { refreshToken: { not: '' } } })).status).toBe(401);
  });
  it('isolates separate user/admin accounts with the same email and never leaks credential fields', async () => {
    for (const asAdmin of [false, true]) {
      const jar = await login(asAdmin);
      const me = await http.request('/auth/me', { jar });
      expect(me.status).toBe(200);
      expect(me.body.user).toMatchObject({ id: asAdmin ? admin.id : user.id, role: asAdmin ? 'admin' : 'user' });
      const profile = await http.request('/user/profile', { jar });
      expect(profile.status).toBe(200);
      for (const secret of ['password', 'verifyToken', 'resetToken', 'refreshToken', 'refreshTokenExpiry']) expect(profile.body.user).not.toHaveProperty(secret);
    }
  });
  it('rotates refresh cookies, rejects replay and suspended accounts', async () => {
    const jar = await login();
    const old = jar.value('efc_refresh_token');
    expect((await http.request('/auth/refresh', { method: 'POST', jar, body: {} })).status).toBe(200);
    expect(jar.value('efc_refresh_token')).not.toBe(old);
    expect((await http.request('/auth/refresh', { method: 'POST', body: { refreshToken: old } })).status).toBe(401);
    await fixture.db.query('UPDATE users SET "isActive"=false WHERE id=$1', [user.id]);
    expect((await http.request('/auth/refresh', { method: 'POST', jar, body: {} })).status).toBe(401);
    await fixture.db.query('UPDATE users SET "isActive"=true WHERE id=$1', [user.id]);
  });
  it('rejects malformed and pre-cutover JWT ids before UUID queries and clears stale cookies', async () => {
    for (const id of ['bad-id', '66a000000000000000000001']) {
      const token = await new SignJWT({ id, role: 'user', email: user.email }).setProtectedHeader({ alg: 'HS256' }).setExpirationTime('1h').sign(new TextEncoder().encode('pg-test-only-secret-with-no-production-use'));
      for (const path of ['/auth/me', '/user/profile', '/ws/ticket']) {
        const response = await http.request(path, { cookie: `efc_token=${token}` });
        expect(response.status).toBe(401);
        expect(response.cookies).toHaveLength(2);
      }
    }
  });
  it('mints a ticket and clears logout cookies with their original attributes', async () => {
    const jar = await login();
    expect((await http.request('/ws/ticket', { jar })).status).toBe(200);
    const logout = await http.request('/auth/logout', { method: 'POST', jar, body: {} });
    expect(logout.status).toBe(200);
    expect(logout.cookies).toHaveLength(2);
    expect(jar.header()).toBe('');
  });
  it('allows one winner when the same refresh token is submitted concurrently', async () => {
    const jar = await login();
    const token = jar.value('efc_refresh_token');
    const responses = await Promise.all([1, 2].map(() => http.request('/auth/refresh', { method: 'POST', body: { refreshToken: token } })));
    expect(responses.map(response => response.status).sort()).toEqual([200, 401]);
  });
});
