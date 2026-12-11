import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrated, insert } from '../postgres/tests/helpers/schema.js';
import { startPgHttp, CookieJar } from './helpers/pgHttp.js';
import { applyRuntimeMigrations } from './helpers/runtimeMigrations.js';
import bcrypt from 'bcrypt';

describe('pg onboarding', () => {
  let fixture: Awaited<ReturnType<typeof migrated>>;
  let http: Awaited<ReturnType<typeof startPgHttp>>;
  const password = 'onboarding-test-password';
  let retained: Record<string, unknown>;
  beforeAll(async () => {
    fixture = await migrated();
    retained = await insert(fixture.db, 'users', { name: 'Existing Account', email: 'existing@onboarding.test', password: 'retained-hash', role: 'user', isActive: true, isVerified: true, createdAt: new Date('2025-01-01'), updatedAt: new Date('2025-02-01') });
    http = await startPgHttp(fixture.url);
  });
  afterAll(async () => { await http?.close(); await fixture?.close(); });

  it('persists signup details, returns live state, and completes idempotently', async () => {
    const registered = await http.request('/auth/register', { method: 'POST', body: { name: 'New Explorer', email: 'onboard@example.test', password, username: '  Explorer_1 ', phone: '+977 980-1234567' } });
    expect(registered.status).toBe(201);
    expect(registered.body.user).toMatchObject({ username: 'explorer_1', phone: '+9779801234567', onboardingCompletedAt: null });
    const jar = new CookieJar();
    expect((await http.request('/auth/login', { method: 'POST', jar, body: { email: 'onboard@example.test', password } })).status).toBe(200);
    expect((await http.request('/auth/me', { jar })).body.user).toMatchObject({ name: 'New Explorer', username: 'explorer_1', phone: '+9779801234567', onboardingCompletedAt: null });
    const body = { name: 'New Explorer', username: 'Explorer_1', phone: '+977 9801234567' };
    const complete = await http.request('/user/onboarding', { method: 'POST', jar, body });
    expect(complete.status).toBe(200);
    expect(complete.body.user.onboardingCompletedAt).toBeTruthy();
    const repeated = await http.request('/user/onboarding', { method: 'POST', jar, body });
    expect(repeated.body.user.onboardingCompletedAt).toBe(complete.body.user.onboardingCompletedAt);
    expect((await http.request('/auth/me', { jar })).body.user.onboardingCompletedAt).toBe(complete.body.user.onboardingCompletedAt);
  });

  it('edits saved private profile details without erasing completion or exposing phone publicly', async () => {
    const jar = new CookieJar();
    await http.request('/auth/login', { method: 'POST', jar, body: { email: 'onboard@example.test', password } });
    const before = (await http.request('/auth/me', { jar })).body.user;
    const saved = await http.request('/user/profile', { method: 'PUT', jar, body: { username: 'Changed_Explorer', phone: '+977 981-2345678' } });
    expect(saved.status).toBe(200);
    expect(saved.body.user).toMatchObject({ username: 'changed_explorer', phone: '+9779812345678', onboardingCompletedAt: before.onboardingCompletedAt });
    expect((await http.request('/user/profile', { method: 'PUT', jar, body: { phone: '' } })).status).toBe(400);
    expect((await http.request('/user/profile', { method: 'PUT', jar, body: { onboardingCompletedAt: '2020-01-01' } })).status).toBe(400);
    const publicProfile = await http.request(`/users/${before.id}`, { jar });
    expect(publicProfile.body.user).not.toHaveProperty('phone');
    const search = await http.request('/users/search?q=New', { jar });
    for (const user of search.body.users) expect(user).not.toHaveProperty('phone');
  });

  it('preserves existing accounts on additive and repeated migration, with database-enforced invariants', async () => {
    await applyRuntimeMigrations(fixture.url);
    const row = (await fixture.db.query('SELECT * FROM users WHERE id=$1', [retained.id])).rows[0];
    for (const key of Object.keys(retained)) expect(row[key]).toEqual(retained[key]);
    expect(row).toMatchObject({ username: null, phone: null, onboardingCompletedAt: null });
    await expect(fixture.db.query('UPDATE users SET username=$1 WHERE id=$2', ['UPPER', retained.id])).rejects.toThrow();
    await expect(fixture.db.query('UPDATE users SET "onboardingCompletedAt"=now() WHERE id=$1', [retained.id])).rejects.toThrow();
  });

  it('validates scalars before writes, accepts old registration payloads and rejects caller-owned completion state', async () => {
    for (const details of [{ username: { not: '' } }, { username: 'ab' }, { phone: '9801234567' }, { phone: '+123' }]) {
      expect((await http.request('/auth/register', { method: 'POST', body: { name: 'Invalid', email: 'invalid@onboarding.test', password, ...details } })).status).toBe(400);
    }
    expect((await fixture.db.query('SELECT id FROM users WHERE email=$1', ['invalid@onboarding.test'])).rows).toHaveLength(0);
    expect((await http.request('/auth/register', { method: 'POST', body: { name: 'Legacy Client', email: 'legacy@onboarding.test', password } })).status).toBe(201);
    const jar = new CookieJar();
    await http.request('/auth/login', { method: 'POST', jar, body: { email: 'legacy@onboarding.test', password } });
    expect((await http.request('/auth/me', { jar })).body.user.onboardingCompletedAt).toBeNull();
    for (const extra of [{ id: retained.id }, { role: 'admin' }, { onboardingCompletedAt: new Date().toISOString() }, { email: 'other@example.test' }]) {
      expect((await http.request('/user/onboarding', { method: 'POST', jar, body: { name: 'Legacy Client', username: 'legacy_client', phone: '+9779801234567', ...extra } })).status).toBe(400);
    }
    expect((await http.request('/user/onboarding', { method: 'POST', body: {} })).status).toBe(401);
    const adminPassword = await bcrypt.hash(password, 4);
    await insert(fixture.db, 'admins', { name: 'Admin', email: 'admin@onboarding.test', password: adminPassword, role: 'admin', isActive: true, permissions: '{}' });
    const adminJar = new CookieJar();
    await http.request('/auth/login', { method: 'POST', jar: adminJar, body: { email: 'admin@onboarding.test', password } });
    expect((await http.request('/user/onboarding', { method: 'POST', jar: adminJar, body: { name: 'Admin', username: 'admin_here', phone: '+9779801234567' } })).status).toBe(403);
  });

  it('lets one simultaneous case-varied username claim win and maps every duplicate path to 409', async () => {
    const jars = await Promise.all(['one', 'two'].map(async (key) => {
      await http.request('/auth/register', { method: 'POST', body: { name: key, email: `${key}@onboarding.test`, password } });
      const jar = new CookieJar();
      await http.request('/auth/login', { method: 'POST', jar, body: { email: `${key}@onboarding.test`, password } });
      return jar;
    }));
    const claims = await Promise.all(jars.map((jar, index) => http.request('/user/onboarding', { method: 'POST', jar, body: { name: `Visitor ${index}`, username: index ? 'RACE_NAME' : 'race_name', phone: '+9779801234567' } })));
    expect(claims.map(result => result.status).sort()).toEqual([200, 409]);
    expect(claims.find(result => result.status === 409)?.body.error).toMatch(/username/i);
    const winner = claims.findIndex(result => result.status === 200);
    expect((await http.request('/auth/me', { jar: jars[1 - winner] })).body.user.onboardingCompletedAt).toBeNull();
    const duplicate = await http.request('/auth/register', { method: 'POST', body: { name: 'Duplicate', email: 'duplicate@onboarding.test', password, username: 'Race_Name' } });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error).toMatch(/username/i);
    const edit = await http.request('/user/profile', { method: 'PUT', jar: jars[1 - winner], body: { username: 'race_name' } });
    expect(edit.status).toBe(409);
    expect(edit.body.error).toMatch(/username/i);
    expect((await fixture.db.query('SELECT id FROM users WHERE username=$1', ['race_name'])).rows).toHaveLength(1);
  });
});
