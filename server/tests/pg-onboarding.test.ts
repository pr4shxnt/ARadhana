import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrated } from '../postgres/tests/helpers/schema.js';
import { startPgHttp, CookieJar } from './helpers/pgHttp.js';

describe('pg onboarding', () => {
  let fixture: Awaited<ReturnType<typeof migrated>>;
  let http: Awaited<ReturnType<typeof startPgHttp>>;
  const password = 'onboarding-test-password';
  beforeAll(async () => { fixture = await migrated(); http = await startPgHttp(fixture.url); });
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
});
