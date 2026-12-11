import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import bcrypt from 'bcrypt';
import { createRequire } from 'node:module';
import { setDbClient } from 'express-file-cluster';
import { migrated, insert } from '../postgres/tests/helpers/schema.js';
import { startPgHttp, CookieJar } from './helpers/pgHttp.js';
import { confirmVisit } from '../src/lib/proximity.js';
import {
  getLeaderboard,
  getAdminAnalytics,
  getAdminDashboardStats,
  getUserDashboard,
} from '../src/lib/reporting.js';
import { buildTripSummaries } from '../src/lib/tripSummaries.js';

const require = createRequire(import.meta.url);
type PgPool = { query: (...args: unknown[]) => Promise<unknown>; end(): Promise<void> };
const { Pool } = require('pg') as { Pool: new (cfg: { connectionString: string; max: number }) => PgPool };

let fixture: Awaited<ReturnType<typeof migrated>>;
let http: Awaited<ReturnType<typeof startPgHttp>>;
let directPool: PgPool;
let adminJar: CookieJar;
let userJar: CookieJar;
let primaryUserId: string;
let passwordHash: string;

async function countPoolQueries<T>(fn: () => Promise<T>): Promise<{ result: T; queries: number }> {
  const original = directPool.query.bind(directPool);
  let queries = 0;
  directPool.query = (...args: unknown[]) => {
    queries += 1;
    return original(...args);
  };
  try {
    const result = await fn();
    return { result, queries };
  } finally {
    directPool.query = original;
  }
}

async function seedPlaceWithWaypoints(label: string) {
  const place = await insert(fixture.db, 'places', {
    name: label,
    description: `${label} heritage trail`,
    lat: 27.7,
    long: 85.3,
    visit_threshold_meters: 15,
    visitor_count: 0,
    badge: `${label} Badge`,
  });
  const m1 = await insert(fixture.db, 'waypoints', {
    place: place.id,
    name: `${label} Gate`,
    description: 'Milestone 1',
    lat: 27.7001,
    long: 85.3001,
    index: 0,
    type: 'milestone',
  });
  const sq = await insert(fixture.db, 'waypoints', {
    place: place.id,
    name: `${label} Courtyard`,
    description: 'Side quest',
    lat: 27.7002,
    long: 85.3002,
    index: 1,
    type: 'side_quest',
  });
  const end = await insert(fixture.db, 'waypoints', {
    place: place.id,
    name: `${label} Exit`,
    description: 'End point',
    lat: 27.7003,
    long: 85.3003,
    index: 2,
    type: 'end',
  });
  return { placeId: String(place.id), waypoints: [m1, sq, end] };
}

async function seedProgressAndVisit(
  userId: string,
  place: { placeId: string; waypoints: Array<Record<string, unknown>> },
  visitCount: number,
) {
  const progress = await insert(fixture.db, 'progresses', { user: userId, place: place.placeId });
  for (let i = 0; i < place.waypoints.length; i += 1) {
    await insert(fixture.db, 'progresssteps', {
      progress: progress.id,
      place: place.placeId,
      waypoint: place.waypoints[i]!.id,
      index: i,
      visited: false,
    });
  }
  for (let i = 0; i < visitCount; i += 1) {
    const wp = place.waypoints[i]!;
    const res = await confirmVisit({
      userId,
      visitingPlaceId: place.placeId,
      routeId: String(wp.id),
      lat: Number(wp.lat),
      long: Number(wp.long),
    });
    expect(res.confirmed).toBe(true);
  }
  return String(progress.id);
}

beforeAll(async () => {
  fixture = await migrated();
  directPool = new Pool({ connectionString: fixture.url, max: 12 });
  setDbClient(directPool as unknown as Record<string, unknown>);
  passwordHash = await bcrypt.hash('reporting-pass', 4);

  const u1 = await insert(fixture.db, 'users', {
    name: 'Aarav',
    email: 'aarav@report.test',
    password: passwordHash,
    role: 'user',
    isActive: true,
    isVerified: true,
  });
  primaryUserId = String(u1.id);

  await insert(fixture.db, 'users', {
    name: 'Bina',
    email: 'bina@report.test',
    password: passwordHash,
    role: 'user',
    isActive: true,
    isVerified: false,
  });

  await insert(fixture.db, 'admins', {
    name: 'Chief Admin',
    email: 'admin@report.test',
    password: passwordHash,
    role: 'admin',
    isActive: true,
    permissions: '{}',
  });

  http = await startPgHttp(fixture.url);
  adminJar = new CookieJar();
  userJar = new CookieJar();
  expect((await http.request('/auth/login', { method: 'POST', jar: adminJar, body: { email: 'admin@report.test', password: 'reporting-pass' } })).status).toBe(200);
  expect((await http.request('/auth/login', { method: 'POST', jar: userJar, body: { email: 'aarav@report.test', password: 'reporting-pass' } })).status).toBe(200);
});

afterAll(async () => {
  await http?.close();
  await directPool?.end();
  await fixture?.close();
});

describe('pg reporting — bounded relational aggregates & O(1) query-count scaling (APP-03)', () => {
  it('verifies small-scale reporting parity, badge permanence across reset, privacy, and O(1) query counts', async () => {
    const placeA = await seedPlaceWithWaypoints('Small Temple A');
    const placeB = await seedPlaceWithWaypoints('Small Shrine B');

    // Aarav completes Place A (1 milestone, 1 side_quest, 1 end -> badge + wallet points)
    await seedProgressAndVisit(primaryUserId, placeA, 3);

    // Measure small-scale direct SQL query counts (2 users, 2 places, 1 trip for Aarav)
    const lbSmall = await countPoolQueries(() => getLeaderboard('milestones', 20));
    const tripsSmall = await countPoolQueries(() => buildTripSummaries(primaryUserId));
    const analyticsSmall = await countPoolQueries(() => getAdminAnalytics(30));
    const dashSmall = await countPoolQueries(() => getAdminDashboardStats());
    const userDashSmall = await countPoolQueries(() => getUserDashboard(primaryUserId));

    expect(lbSmall.queries).toBe(1);
    expect(tripsSmall.queries).toBe(1);
    expect(analyticsSmall.queries).toBe(5);
    expect(dashSmall.queries).toBe(1);
    expect(userDashSmall.queries).toBe(1);

    // Confirm HTTP parity for summary, badge permanence after reset, and admin caller safety
    const summaryBefore = await http.request('/user-progress/summary', { jar: userJar });
    expect(summaryBefore.status).toBe(200);
    const sb = summaryBefore.body as {
      user: { name: string };
      trips: Array<{ place: { id: string }; visited_points: number; total_points: number; badge_earned: boolean }>;
    };
    expect(sb.user.name).toBe('Aarav');
    expect(sb.trips).toHaveLength(1);
    expect(sb.trips[0]!.badge_earned).toBe(true);
    expect(sb.trips[0]!.visited_points).toBe(3);

    // Reset progress and verify permanent badge survives via durable visits + place_complete rewardevent
    const resetRes = await http.request('/user-progress/reset', {
      method: 'POST',
      jar: userJar,
      body: { visiting_place_id: placeA.placeId },
    });
    expect(resetRes.status).toBe(200);

    const summaryAfter = await http.request('/user-progress/summary', { jar: userJar });
    expect(summaryAfter.status).toBe(200);
    const sa = summaryAfter.body as {
      trips: Array<{ visited_points: number; badge_earned: boolean }>;
    };
    expect(sa.trips[0]!.visited_points).toBe(0);
    expect(sa.trips[0]!.badge_earned).toBe(true);

    // Admin calling /user-progress/summary and /user/dashboard succeeds with empty trips/zero stats
    const adminSummary = await http.request('/user-progress/summary', { jar: adminJar });
    expect(adminSummary.status).toBe(200);
    expect((adminSummary.body as { trips: unknown[] }).trips).toEqual([]);

    const adminUserDash = await http.request('/user/dashboard', { jar: adminJar });
    expect(adminUserDash.status).toBe(200);

    // User calling /user/dashboard gets real bounded stats + recentActivity
    const userDashRes = await http.request('/user/dashboard', { jar: userJar });
    expect(userDashRes.status).toBe(200);
    const ud = userDashRes.body as {
      stats: { placesStarted: number; milestonesVisited: number; badgesEarned: number; pointsBalance: number };
      recentActivity: unknown[];
    };
    expect(ud.stats.placesStarted).toBe(1);
    expect(ud.stats.milestonesVisited).toBe(1);
    expect(ud.stats.badgesEarned).toBe(1);
    expect(ud.stats.pointsBalance).toBeGreaterThan(0);
    expect(ud.recentActivity.length).toBeGreaterThan(0);

    // Regular user is forbidden from /admin/analytics and /admin/dashboard
    expect((await http.request('/admin/analytics?days=30', { jar: userJar })).status).toBe(403);
    expect((await http.request('/admin/dashboard', { jar: userJar })).status).toBe(403);

    // Re-visit placeA & start placeB for scaled checks below
    for (const wp of placeA.waypoints) {
      const res = await confirmVisit({
        userId: primaryUserId,
        visitingPlaceId: placeA.placeId,
        routeId: String(wp.id),
        lat: Number(wp.lat),
        long: Number(wp.long),
      });
      expect(res.confirmed).toBe(true);
    }
    await seedProgressAndVisit(primaryUserId, placeB, 2);
  });

  it('scales to 25+ users and 10 places with identical O(1) query counts, strict LIMIT 20, window clamping, and privacy', async () => {
    // Seed 8 more places (total 10 places) and give primaryUserId progresses on all 10
    const extraPlaces = [];
    for (let i = 3; i <= 10; i += 1) {
      const p = await seedPlaceWithWaypoints(`Heritage Site ${i}`);
      extraPlaces.push(p);
      await seedProgressAndVisit(primaryUserId, p, i % 2 === 0 ? 3 : 1);
    }

    // Seed 23 more active users (total 25 active users) + 1 suspended user with high activity
    const suspended = await insert(fixture.db, 'users', {
      name: 'Suspended Star',
      email: 'suspended@report.test',
      password: passwordHash,
      role: 'user',
      isActive: false,
      isVerified: true,
    });
    for (const p of extraPlaces.slice(0, 4)) {
      await seedProgressAndVisit(String(suspended.id), p, 3);
    }

    // Create a tie-breaker pair: "Chitra" and "Dipak" with identical counts (2 milestones, 2 places, 0 side_quests)
    const chitra = await insert(fixture.db, 'users', {
      name: 'Chitra',
      email: 'chitra@report.test',
      password: passwordHash,
      role: 'user',
      isActive: true,
      isVerified: true,
    });
    const dipak = await insert(fixture.db, 'users', {
      name: 'Dipak',
      email: 'dipak@report.test',
      password: passwordHash,
      role: 'user',
      isActive: true,
      isVerified: true,
    });
    for (const p of extraPlaces.slice(0, 2)) {
      await seedProgressAndVisit(String(chitra.id), p, 1);
      await seedProgressAndVisit(String(dipak.id), p, 1);
    }

    // Seed 21 additional active users so total active 'user' rows = 25
    for (let i = 1; i <= 21; i += 1) {
      const u = await insert(fixture.db, 'users', {
        name: `Visitor ${String(i).padStart(2, '0')}`,
        email: `visitor${i}@report.test`,
        password: passwordHash,
        role: 'user',
        isActive: true,
        isVerified: i % 2 === 0,
      });
      await seedProgressAndVisit(String(u.id), extraPlaces[i % extraPlaces.length]!, i <= 5 ? 2 : 1);
    }

    // Insert one historical milestone visit 120 days ago to verify analytics window filtering
    const oldPlace = extraPlaces[0]!;
    await fixture.db.query(
      `UPDATE visits SET visited_at = now() - interval '120 days'
       WHERE "user" = $1 AND waypoint = $2`,
      [String(dipak.id), oldPlace.waypoints[0]!.id],
    );

    // Measure SCALED query counts (25 active + 1 suspended users, 10 places, 10 trips for Aarav)
    const lbScaled = await countPoolQueries(() => getLeaderboard('milestones', 20));
    const lbSideScaled = await countPoolQueries(() => getLeaderboard('side_quests', 20));
    const tripsScaled = await countPoolQueries(() => buildTripSummaries(primaryUserId));
    const analyticsScaled = await countPoolQueries(() => getAdminAnalytics(30));
    const dashScaled = await countPoolQueries(() => getAdminDashboardStats());
    const userDashScaled = await countPoolQueries(() => getUserDashboard(primaryUserId));

    // O(1) constant query count proof — identical at small (2 users / 1 trip) and scaled (26 users / 10 trips)
    expect(lbScaled.queries).toBe(1);
    expect(lbSideScaled.queries).toBe(1);
    expect(tripsScaled.queries).toBe(1);
    expect(tripsScaled.result).toHaveLength(10);
    expect(analyticsScaled.queries).toBe(5);
    expect(dashScaled.queries).toBe(1);
    expect(userDashScaled.queries).toBe(1);

    // Verify HTTP /users/leaderboard caps strictly at 20, excludes suspended/admin, respects tie-breaks, and hides AR points
    const lbRes = await http.request('/users/leaderboard?by=milestones', { jar: userJar });
    expect(lbRes.status).toBe(200);
    const lbBody = lbRes.body as {
      by: string;
      entries: Array<Record<string, unknown>>;
    };
    expect(lbBody.by).toBe('milestones');
    expect(lbBody.entries).toHaveLength(20);
    expect(lbBody.entries[0]!.name).toBe('Aarav');
    expect(lbBody.entries.some((e) => e.name === 'Suspended Star')).toBe(false);
    expect(lbBody.entries.some((e) => e.name === 'Chief Admin')).toBe(false);

    // Tie-break order: Chitra comes before Dipak alphabetically when metrics match
    const chitraIdx = lbBody.entries.findIndex((e) => e.name === 'Chitra');
    const dipakIdx = lbBody.entries.findIndex((e) => e.name === 'Dipak');
    expect(chitraIdx).toBeGreaterThan(-1);
    expect(dipakIdx).toBeGreaterThan(chitraIdx);

    // Privacy check (T-03-11): zero AR point / wallet keys on any leaderboard entry
    for (const entry of lbBody.entries) {
      expect(Object.keys(entry).sort()).toEqual(['avatar', 'id', 'milestones', 'name', 'places', 'side_quests']);
      expect(entry).not.toHaveProperty('points');
      expect(entry).not.toHaveProperty('balance');
      expect(entry).not.toHaveProperty('wallet');
    }

    // Invalid sort falls back safely to 'milestones'
    const lbInvalid = await http.request('/users/leaderboard?by=points;DROP+TABLE+users', { jar: userJar });
    expect(lbInvalid.status).toBe(200);
    expect((lbInvalid.body as { by: string }).by).toBe('milestones');

    // Side quests sort puts Aarav (who completed side quests) at top
    const lbSq = await http.request('/users/leaderboard?by=side_quests', { jar: userJar });
    expect(lbSq.status).toBe(200);
    expect((lbSq.body as { by: string; entries: Array<{ name: string; side_quests: number }> }).entries[0]!.name).toBe('Aarav');
    expect((lbSq.body as { entries: Array<{ side_quests: number }> }).entries[0]!.side_quests).toBeGreaterThanOrEqual(5);

    // Admin analytics clamping [7, 365] & windowed milestone filtering
    const anMin = await http.request('/admin/analytics?days=2', { jar: adminJar });
    expect(anMin.status).toBe(200);
    expect((anMin.body as { periodDays: number; registrations: unknown[] }).periodDays).toBe(7);
    expect((anMin.body as { registrations: unknown[] }).registrations).toHaveLength(7);

    const anMax = await http.request('/admin/analytics?days=9999', { jar: adminJar });
    expect(anMax.status).toBe(200);
    expect((anMax.body as { periodDays: number }).periodDays).toBe(365);

    const an30 = await http.request('/admin/analytics?days=30', { jar: adminJar });
    expect(an30.status).toBe(200);
    const a30 = an30.body as {
      periodDays: number;
      milestones: Array<{ date: string; count: number }>;
      status: { active: number; suspended: number; verified: number; unverified: number };
      places: Array<{ id: string; name: string; started: number; completed: number }>;
    };
    const an180 = await http.request('/admin/analytics?days=180', { jar: adminJar });
    expect(an180.status).toBe(200);
    const sum30 = a30.milestones.reduce((s, d) => s + d.count, 0);
    const sum180 = (an180.body as { milestones: Array<{ count: number }> }).milestones.reduce((s, d) => s + d.count, 0);
    // The 120-day-old milestone visit is excluded from 30d window and included in 180d window
    expect(sum180).toBe(sum30 + 1);
    expect(a30.status.active).toBe(25);
    expect(a30.status.suspended).toBe(1);
    expect(a30.places).toHaveLength(10);

    // Admin dashboard single-query counts match exact user totals
    const dashRes = await http.request('/admin/dashboard', { jar: adminJar });
    expect(dashRes.status).toBe(200);
    expect(dashRes.body).toEqual({
      stats: {
        totalUsers: 26,
        activeUsers: 25,
        verifiedUsers: a30.status.verified,
      },
    });
  });
});
