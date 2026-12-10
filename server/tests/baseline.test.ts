import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcrypt';
import mongoose from 'mongoose';
import { FixtureDatabase, fixtureTarget, withFixtureDatabase } from './helpers/database.js';
import { CookieJar, startHttp } from './helpers/http.js';
import { User } from '../dist/src/model/User.js';
import { Admin } from '../dist/src/model/Admin.js';
import { VisitingPlace } from '../dist/src/model/VisitingPlace.js';
import VisitingRoutes from '../dist/src/model/VisitingRoutes.js';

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

let accountNumber = 0;
async function account(role: 'user' | 'admin', active = true) {
  const data = { name: 'Synthetic account', email: `${fixture.target.owner}-${++accountNumber}@example.invalid`,
    password: awaitPassword, role, isActive: active };
  return role === 'admin'
    ? fixture.create('admins', () => Admin.create(data))
    : fixture.create('users', () => User.create(data));
}

async function loginAccount(role: 'user' | 'admin') {
  const record = await account(role);
  const jar = new CookieJar();
  const login = await http.request('/auth/login', { method: 'POST', body: { email: record.email, password }, jar });
  expect(login.status).toBe(200);
  expect(login.body).toEqual({ message: role === 'admin' ? 'Logged in as admin' : 'Logged in' });
  return { record, jar };
}

describe('retained HTTP contracts', () => {
  it.each(['user', 'admin'] as const)('%s login and real role-protected current-user', async role => {
    const { record, jar } = await loginAccount(role);
    const me = await http.request('/auth/me', { jar });
    expect(me.status).toBe(200);
    expect(me.body.user).toMatchObject({ id: record.id, role, email: record.email });
    const users = await http.request('/admin/users', { jar });
    expect(users.status).toBe(role === 'admin' ? 200 : 403);
    if (role === 'admin') {
      expect(users.body.total).toBeGreaterThan(0);
      expect(users.body.users.every((entry: Record<string, unknown>) => !('password' in entry))).toBe(true);
    }
  });

  it.each(['user', 'admin'] as const)('%s rejects incorrect passwords and suspended accounts', async role => {
    const record = await account(role);
    const bad = await http.request('/auth/login', { method: 'POST', body: { email: record.email, password: 'wrong' } });
    expect(bad.status).toBe(401);
    expect(bad.body).toEqual({ error: 'Invalid credentials' });
    const suspended = await account(role, false);
    const denied = await http.request('/auth/login', { method: 'POST', body: { email: suspended.email, password } });
    expect(denied.status).toBe(403);
    expect(denied.body).toEqual({ error: 'Account suspended' });
    expect(denied.cookies).toHaveLength(0);
  });

  it('rejects missing credentials, unknown accounts, missing and malformed authentication', async () => {
    const missing = await http.request('/auth/login', { method: 'POST', body: {} });
    expect(missing.status).toBe(400);
    expect(missing.body).toEqual({ error: 'email and password are required' });
    expect((await http.request('/auth/login', { method: 'POST', body: { email: 'unknown@example.invalid', password } })).status).toBe(401);
    for (const path of ['/auth/me', '/visiting-places', '/visiting-routes', '/admin/users']) {
      expect((await http.request(path)).status).toBe(401);
      expect((await http.request(path, { cookie: 'efc_token=malformed' })).status).toBe(401);
    }
  });

  it.each(['user', 'admin'] as const)('%s refresh rotates persistence, rejects replay and retains body token variant', async role => {
    const { record, jar } = await loginAccount(role);
    const model = role === 'admin' ? Admin : User;
    const previous = jar.value('efc_refresh_token');
    const refreshed = await http.request('/auth/refresh', { method: 'POST', jar, body: {} });
    expect(refreshed.status).toBe(200);
    expect(refreshed.body).toEqual({ message: 'Token refreshed' });
    expect(Boolean(jar.value('efc_refresh_token') && jar.value('efc_refresh_token') !== previous)).toBe(true);
    expect((await model.findById(record.id))?.refreshToken === jar.value('efc_refresh_token')).toBe(true);
    expect((await http.request('/auth/refresh', { method: 'POST', body: { refreshToken: previous } })).status).toBe(401);
    const bodyRefresh = await http.request('/auth/refresh', { method: 'POST', body: { refreshToken: jar.value('efc_refresh_token') } });
    expect(bodyRefresh.status).toBe(200);
    const after = await model.findById(record.id);
    expect(Boolean(after?.refreshToken && after.refreshToken !== jar.value('efc_refresh_token'))).toBe(true);
  });

  it.each(['user', 'admin'] as const)('%s expired refresh rejects without rotation', async role => {
    const { record, jar } = await loginAccount(role);
    const model = role === 'admin' ? Admin : User;
    await model.update(record.id, { refreshTokenExpiry: new Date(0) });
    const response = await http.request('/auth/refresh', { method: 'POST', jar, body: {} });
    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: 'Invalid or expired refresh token' });
    expect((await model.findById(record.id))?.refreshToken === jar.value('efc_refresh_token')).toBe(true);
    expect(response.cookies).toHaveLength(0);
  });

  it('missing refresh rejects and logout clears the browser contract without server revocation claims', async () => {
    const missing = await http.request('/auth/refresh', { method: 'POST', body: {} });
    expect(missing.status).toBe(401);
    expect(missing.body).toEqual({ error: 'Refresh token required' });
    const { record, jar } = await loginAccount('user');
    const copiedAccess = jar.value('efc_token');
    const copiedRefresh = jar.value('efc_refresh_token');
    const logout = await http.request('/auth/logout', { method: 'POST', jar, body: {} });
    expect(logout.status).toBe(200);
    expect(logout.body).toEqual({ message: 'Logged out successfully' });
    expect(logout.cookies).toHaveLength(2);
    for (const cookie of logout.cookies) {
      expect(cookie.includes('HttpOnly') && cookie.includes('SameSite=Strict') && cookie.includes('Path=/')).toBe(true);
      expect(cookie.includes('Expires=Thu, 01 Jan 1970')).toBe(true);
    }
    expect(jar.header()).toBe('');
    expect((await http.request('/auth/me', { jar })).status).toBe(401);
    // Observed limitation: logout only clears cookies; copied tokens are not revoked.
    expect((await http.request('/auth/me', { cookie: `efc_token=${copiedAccess}` })).status).toBe(200);
    expect((await User.findById(record.id))?.refreshToken === copiedRefresh).toBe(true);
  });

  it('places retain DTOs, routes filter/order numerically, and denied content writes leave counts unchanged', async () => {
    const { jar } = await loginAccount('user');
    const place = async (name: string) => fixture.create('visitingplaces', () => VisitingPlace.create({
      name, description: 'Synthetic place', lat: '27.7', long: '85.3', badge: '', visit_threshold_meters: 10, visitor_count: 0,
    }));
    const a = await place('First place');
    const b = await place('Empty place');
    for (const index of [10, 2, 1]) await fixture.create('visitingroutes', () => VisitingRoutes.create({
      visiting_place_id: a.id, name: `Waypoint ${index}`, description: 'Synthetic waypoint', type: 'node',
      coordinates: { lat: '27.7', long: '85.3' }, index, media: '',
    }));
    const places = await http.request('/visiting-places', { jar });
    expect(places.status).toBe(200);
    expect(places.body.places).toHaveLength(2);
    expect(places.body.places.find((entry: { id: string }) => entry.id === a.id)).toMatchObject({
      id: a.id, name: 'First place', lat: '27.7', long: '85.3', visit_threshold_meters: 10,
    });
    const routes = await http.request(`/visiting-routes?visiting_place_id=${a.id}`, { jar });
    expect(routes.status).toBe(200);
    expect(routes.body.routes.map((entry: { index: number }) => entry.index)).toEqual([1, 2, 10]);
    for (const route of routes.body.routes) {
      expect(typeof route.id).toBe('string');
      expect(route.visiting_place_id).toBe(a.id);
      expect(route.coordinates).toEqual({ lat: '27.7', long: '85.3' });
    }
    expect((await http.request(`/visiting-routes?visiting_place_id=${b.id}`, { jar })).body).toEqual({ routes: [] });
    for (const query of ['', '?visiting_place_id=a&visiting_place_id=b']) {
      const invalid = await http.request(`/visiting-routes${query}`, { jar });
      expect(invalid.status).toBe(400);
      expect(invalid.body).toEqual({ error: 'visiting_place_id query param is required' });
    }
    const counts = [await VisitingPlace.count({}), await VisitingRoutes.count({})];
    for (const path of ['/visiting-places', '/visiting-routes']) {
      for (const cookie of [undefined, 'efc_token=malformed']) {
        expect((await http.request(path, { method: 'POST', body: {}, cookie })).status).toBe(401);
      }
      const denied = await http.request(path, { method: 'POST', body: {}, jar });
      expect(denied.status).toBe(403);
      expect(denied.body).toEqual({ error: 'Forbidden' });
    }
    expect([await VisitingPlace.count({}), await VisitingRoutes.count({})]).toEqual(counts);
  });
});

describe('fixture-safety', () => {
  it('rejects unsafe URI before the actual helper connector or a write callback runs', async () => {
    const connectDefault = vi.spyOn(mongoose, 'connect');
    const connectSeparate = vi.spyOn(mongoose, 'createConnection');
    const write = vi.fn();
    try {
      for (const uri of [undefined, '', 'mongodb://127.0.0.1/application',
        'mongodb://127.0.0.1/aradhana_baseline_test?dbName=application',
        'mongodb://user:password@localhost/aradhana_baseline_test',
        'mongodb://127.0.0.1/aradhana_baseline_test/other']) {
        expect(() => new FixtureDatabase(uri)).toThrow();
      }
      await expect(withFixtureDatabase(undefined, write)).rejects.toThrow('ARADHANA_TEST_MONGO_URI');
      expect(connectDefault).not.toHaveBeenCalled();
      expect(connectSeparate).not.toHaveBeenCalled();
      expect(write).not.toHaveBeenCalled();
    } finally {
      connectDefault.mockRestore();
      connectSeparate.mockRestore();
    }
  });

  it('separates competing owners, refuses mismatched identity, and preserves a foreign sentinel', async () => {
    const a = new FixtureDatabase(input);
    const b = new FixtureDatabase(input);
    try {
      await a.connect();
      await b.connect();
      expect(a.target.name).not.toBe(b.target.name);
      expect(a.target.owner).not.toBe(b.target.owner);
      const sentinel = await b.sentinel('foreign sentinel must survive');
      await a.sentinel('owner A');
      await expect(b.cleanup(a.target.owner)).rejects.toThrow('ownership mismatch');
      await expect(b.cleanup(b.target.owner, a.target.name)).rejects.toThrow('ownership mismatch');
      const marker = b.connection!.collection('_baseline_owners');
      await marker.updateOne({ owner: b.target.owner }, { $set: { owner: a.target.owner } });
      try {
        await expect(b.cleanup()).rejects.toThrow('owner marker missing');
      } finally {
        await marker.updateOne({ owner: a.target.owner }, { $set: { owner: b.target.owner } });
      }
      const originalName = b.target.name;
      b.target.name = a.target.name;
      try { await expect(b.cleanup()).rejects.toThrow('database identity mismatch'); }
      finally { b.target.name = originalName; }
      const sentinelCollection = b.connection!.collection('sentinels');
      const sentinelFilter = { _id: new mongoose.Types.ObjectId(sentinel.id) };
      await sentinelCollection.updateOne(sentinelFilter, { $set: { _baselineOwner: a.target.owner } });
      try { await expect(b.cleanup()).rejects.toThrow('record ownership mismatch'); }
      finally { await sentinelCollection.updateOne(sentinelFilter, { $set: { _baselineOwner: b.target.owner } }); }
      await a.cleanup();
      await a.cleanup();
      const saved = await b.connection!.collection('sentinels').findOne({ _id: new mongoose.Types.ObjectId(sentinel.id) });
      expect(saved?.value).toBe('foreign sentinel must survive');
      expect(await b.connection!.collection('sentinels').countDocuments({})).toBe(1);
    } finally {
      await a.close();
      await b.close();
    }
    expect(a.connection?.readyState).toBe(0);
    expect(b.connection?.readyState).toBe(0);
  });

  it('releases records and connection after an injected setup/assertion failure', async () => {
    let failed: FixtureDatabase | undefined;
    await expect(withFixtureDatabase(input, async owned => {
      failed = owned;
      await owned.sentinel('partial setup record');
      throw new Error('injected assertion failure');
    })).rejects.toThrow('injected assertion failure');
    expect(failed!.connection!.readyState).toBe(0);
    // This reader targets only the exact run namespace; it performs no writes.
    const reader = mongoose.createConnection(failed!.target.uri, { serverSelectionTimeoutMS: 3_000, socketTimeoutMS: 5_000 });
    try {
      await reader.asPromise();
      expect(await reader.collection('sentinels').countDocuments({})).toBe(0);
      expect(await reader.collection('_baseline_owners').countDocuments({})).toBe(0);
    } finally { await reader.close(); }
    await failed!.close();
  });

  it('a rerun ignores abandoned ownership and deletes only its recorded IDs', async () => {
    const abandoned = new FixtureDatabase(input);
    const rerun = new FixtureDatabase(input);
    try {
      await abandoned.connect();
      const old = await abandoned.sentinel('previous run');
      await rerun.connect();
      const native = rerun.connection!.collection('sentinels');
      const foreignId = new mongoose.Types.ObjectId();
      // A deliberately inserted foreign record in the same namespace must also survive cleanup.
      await native.insertOne({ _id: foreignId, value: 'foreign ID', _baselineOwner: abandoned.target.owner });
      try {
        await rerun.sentinel('new run');
        await rerun.cleanup();
        await rerun.cleanup();
        expect(await native.countDocuments({})).toBe(1);
        expect((await native.findOne({ _id: foreignId }))?.value).toBe('foreign ID');
        expect((await abandoned.connection!.collection('sentinels').findOne({ _id: new mongoose.Types.ObjectId(old.id) }))?.value).toBe('previous run');
      } finally {
        // The negative probe owns this exact synthetic ID and never scans prior test databases.
        await native.deleteOne({ _id: foreignId, _baselineOwner: abandoned.target.owner });
      }
    } finally {
      await abandoned.close();
      await rerun.close();
    }
  });
});
