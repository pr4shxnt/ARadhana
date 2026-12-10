import { expect, test } from 'vitest';
import { migrated, insert } from './helpers/schema.js';

test('integrity account place waypoint graph round-trips numeric coordinates and distinct orders', async () => {
  const target = await migrated();
  try {
    expect((await target.db.query("SELECT to_regclass('users')::text AS name")).rows[0]?.name).toBe('users');
    const user = await insert(target.db, 'users', { name: 'Visitor', email: 'visitor@example.test', password: 'preserved-hash', role: 'user', isVerified: true, isActive: true });
    const place = await insert(target.db, 'places', { name: 'Campus', description: 'Tour', lat: 90, long: -180, visit_threshold_meters: 10, visitor_count: 0 });
    for (const index of [0, 1]) await insert(target.db, 'waypoints', { place: place.id, name: 'Gate', description: 'Gate', type: 'node', lat: 90, long: -180, index });
    expect(user.id).toMatch(/^[a-f0-9-]{36}$/);
    expect((await target.db.query('SELECT lat, long, index FROM waypoints ORDER BY index')).rows).toEqual([{ lat: 90, long: -180, index: 0 }, { lat: 90, long: -180, index: 1 }]);
  } finally { await target.close(); }
});
