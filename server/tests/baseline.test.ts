import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcrypt';
import { FixtureDatabase, fixtureTarget } from './helpers/database.js';
import { CookieJar, startHttp } from './helpers/http.js';
import { User } from '../dist/src/model/User.js';

const input = process.env.ARADHANA_TEST_MONGO_URI;
let fixture: FixtureDatabase;
let http: Awaited<ReturnType<typeof startHttp>>;
let user: Awaited<ReturnType<typeof User.create>>;
const password = 'synthetic-baseline-password';

beforeAll(async () => {
  fixture = new FixtureDatabase(input);
  await fixture.connect(true);
  user = await fixture.create('users', () => User.create({
    name: 'Baseline Visitor', email: `${fixture.target.owner}@example.invalid`,
    password: awaitPassword, role: 'user', isActive: true,
  }));
  http = await startHttp();
});
const awaitPassword = await bcrypt.hash(password, 4);

afterAll(async () => {
  try { await http?.close(); } finally { await fixture?.close(); }
});

describe('tracer', () => {
  it('rejects unsafe configuration before any connector/write', () => {
    const connect = vi.fn();
    for (const uri of [undefined, '', 'bad', 'mongodb://127.0.0.1', 'mongodb://127.0.0.1/app',
      'mongodb://example.com/aradhana_baseline_test', 'mongodb+srv://localhost/aradhana_baseline_test',
      'mongodb://localhost/aradhana_baseline_test?authSource=admin', 'mongodb://localhost,example.com/aradhana_baseline_test']) {
      expect(() => { fixtureTarget(uri); connect(); }).toThrow();
    }
    expect(connect).not.toHaveBeenCalled();
  });
  it('real login sets cookies, persists refresh, and authenticates current-user', async () => {
    expect((await http.request('/auth/me')).status).toBe(401);
    const jar = new CookieJar();
    const login = await http.request('/auth/login', { method: 'POST', body: { email: user.email, password }, jar });
    expect(login.status).toBe(200);
    expect(login.body).toEqual({ message: 'Logged in' });
    expect(login.cookies).toHaveLength(2);
    for (const cookie of login.cookies) {
      expect(cookie.includes('HttpOnly')).toBe(true);
      expect(cookie.includes('SameSite=Strict')).toBe(true);
      expect(cookie.includes('Path=/')).toBe(true);
    }
    const saved = await User.findById(user.id);
    expect(Boolean(saved?.refreshToken && saved.refreshToken === jar.value('efc_refresh_token'))).toBe(true);
    expect(new Date(saved!.refreshTokenExpiry!).getTime()).toBeGreaterThan(Date.now());
    const me = await http.request('/auth/me', { jar });
    expect(me.status).toBe(200);
    expect(me.body.user).toMatchObject({ id: user.id, email: user.email, role: 'user' });
  });
});
