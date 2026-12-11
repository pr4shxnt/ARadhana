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
