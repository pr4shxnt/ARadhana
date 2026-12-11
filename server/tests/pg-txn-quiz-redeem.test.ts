import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import bcrypt from 'bcrypt';
import { createRequire } from 'node:module';
import { setDbClient } from 'express-file-cluster';
import { migrated, insert } from '../postgres/tests/helpers/schema.js';
import { startPgHttp, CookieJar } from './helpers/pgHttp.js';
import { confirmVisit } from '../src/lib/proximity.js';
import { submitQuizAttemptAtomic } from '../src/lib/quiz.js';
import { redeemRewardAtomic, reconcileAllWallets } from '../src/lib/rewards.js';

const require = createRequire(import.meta.url);
const { Pool } = require('pg') as { Pool: new (cfg: { connectionString: string; max: number }) => { end(): Promise<void> } };

let fixture: Awaited<ReturnType<typeof migrated>>;
let http: Awaited<ReturnType<typeof startPgHttp>>;
let directPool: { end(): Promise<void> };
let admin: CookieJar;
let visitor: CookieJar;
let userId: string;

const FIVE_QUESTIONS = [0, 1, 2, 3, 4].map((i) => ({
  question: `Heritage Question ${i + 1}?`,
  options: ['Option A', 'Option B', 'Option C', 'Option D'],
  correct_index: i % 4,
}));

beforeAll(async () => {
  fixture = await migrated();
  directPool = new Pool({ connectionString: fixture.url, max: 12 });
  setDbClient(directPool as unknown as Record<string, unknown>);

  const password = await bcrypt.hash('quiz-redeem-pass', 4);
  const user = await insert(fixture.db, 'users', {
    name: 'Quizzer',
    email: 'quizzer@txn.test',
    password,
    role: 'user',
    isActive: true,
    isVerified: true,
  });
  userId = String(user.id);
  await insert(fixture.db, 'admins', {
    name: 'Admin',
    email: 'admin@txn-qr.test',
    password,
    role: 'admin',
    isActive: true,
    permissions: '{}',
  });

  http = await startPgHttp(fixture.url);
  admin = new CookieJar();
  visitor = new CookieJar();
  expect((await http.request('/auth/login', { method: 'POST', jar: admin, body: { email: 'admin@txn-qr.test', password: 'quiz-redeem-pass' } })).status).toBe(200);
  expect((await http.request('/auth/login', { method: 'POST', jar: visitor, body: { email: 'quizzer@txn.test', password: 'quiz-redeem-pass' } })).status).toBe(200);
});

afterAll(async () => {
  await http?.close();
  await directPool?.end();
  await fixture?.close();
});

async function createCompletedPlaceWithQuiz(name: string) {
  const place = await insert(fixture.db, 'places', {
    name,
    description: `${name} tour`,
    lat: 27.7,
    long: 85.3,
    visit_threshold_meters: 15,
    visitor_count: 0,
  });
  const wp = await insert(fixture.db, 'waypoints', {
    place: place.id,
    name: 'Only Gate',
    description: 'Single stop',
    type: 'milestone',
    lat: 27.7,
    long: 85.3,
    index: 0,
  });
  const saved = await http.request(`/visiting-places/${place.id}/quiz`, {
    method: 'PUT',
    jar: admin,
    body: { questions: FIVE_QUESTIONS },
  });
  expect(saved.status).toBe(200);
  return { placeId: String(place.id), waypointId: String(wp.id), quizId: String(saved.body.quiz.id) };
}

describe('txn quiz atomic submission, concurrency, and rollback', () => {
  it('txn quiz enforces lock before completion, validates answers, serializes 10x concurrent submits, blocks overwrite after attempt, and preserves snapshot review', async () => {
    const { placeId, waypointId, quizId } = await createCompletedPlaceWithQuiz('Quiz Courtyard');

    // Locked before place completion
    const lockedRes = await http.request(`/visiting-places/${placeId}/quiz`, { jar: visitor });
    expect(lockedRes.status).toBe(200);
    expect(lockedRes.body.locked).toBe(true);
    expect(lockedRes.body.quiz).toBeUndefined();

    // Attempt before completion -> 403
    const earlyAttempt = await http.request(`/visiting-places/${placeId}/quiz/attempt`, {
      method: 'POST',
      jar: visitor,
      body: { answers: [0, 1, 2, 3, 0] },
    });
    expect(earlyAttempt.status).toBe(403);

    // Complete place (+10 milestone + 20 place_complete = +30)
    expect((await confirmVisit({ userId, visitingPlaceId: placeId, routeId: waypointId, lat: 27.7, long: 85.3 })).confirmed).toBe(true);

    // Unlocked now, correct_index stripped
    const unlocked = await http.request(`/visiting-places/${placeId}/quiz`, { jar: visitor });
    expect(unlocked.status).toBe(200);
    expect(unlocked.body.locked).toBe(false);
    expect(unlocked.body.quiz.questions).toHaveLength(5);
    expect(unlocked.body.quiz.questions[0].correct_index).toBeUndefined();

    // Out-of-bounds / fractional / wrong-length answers rejected with 400
    for (const bad of [[0, 1, 2, 3], [0, 1, 2, 3, 99], [0, 1, 2, 3, -1], [0, 1, 2, 3, 1.5]]) {
      const badRes = await http.request(`/visiting-places/${placeId}/quiz/attempt`, {
        method: 'POST',
        jar: visitor,
        body: { answers: bad },
      });
      expect(badRes.status).toBe(400);
    }

    // 10x simultaneous concurrent quiz submissions -> exactly 1x 200 (+35 pts) and 9x 409!
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        http.request(`/visiting-places/${placeId}/quiz/attempt`, {
          method: 'POST',
          jar: visitor,
          body: { answers: [0, 1, 2, 3, 0] },
        }),
      ),
    );
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(9);

    const winner = results.find((r) => r.status === 200)!;
    expect(winner.body).toEqual({
      correct_count: 5,
      points_awarded: 35,
      correct_indexes: [0, 1, 2, 3, 0],
    });

    // Exactly 1 quizattempts row and 1 quiz rewardevents row
    expect(Number((await fixture.db.query(`SELECT count(*)::int AS n FROM quizattempts WHERE "user" = $1 AND quiz = $2`, [userId, quizId])).rows[0]?.n)).toBe(1);
    expect(Number((await fixture.db.query(`SELECT count(*)::int AS n FROM rewardevents WHERE "user" = $1 AND kind = 'quiz'`, [userId])).rows[0]?.n)).toBe(1);

    // Admin cannot overwrite a quiz that already has recorded attempts -> 409
    const overwrite = await http.request(`/visiting-places/${placeId}/quiz`, {
      method: 'PUT',
      jar: admin,
      body: { questions: FIVE_QUESTIONS },
    });
    expect(overwrite.status).toBe(409);

    // Review comes back cleanly after attempt
    const afterAttempt = await http.request(`/visiting-places/${placeId}/quiz`, { jar: visitor });
    expect(afterAttempt.body.attempted).toBe(true);
    expect(afterAttempt.body.earned_points).toBe(35);
    expect(afterAttempt.body.review).toEqual({
      answers: [0, 1, 2, 3, 0],
      correct_indexes: [0, 1, 2, 3, 0],
      correct_count: 5,
    });
    expect((await reconcileAllWallets()).ok).toBe(true);
  });

  it('txn quiz rolls back QuizAttempt, RewardEvent, and Wallet together on injected mid-operation failures', async () => {
    const { placeId, waypointId, quizId } = await createCompletedPlaceWithQuiz('Quiz Rollback Stupa');
    expect((await confirmVisit({ userId, visitingPlaceId: placeId, routeId: waypointId, lat: 27.7, long: 85.3 })).confirmed).toBe(true);

    const walletBefore = Number((await fixture.db.query(`SELECT total FROM wallets WHERE "user" = $1`, [userId])).rows[0]?.total ?? 0);

    await expect(
      submitQuizAttemptAtomic({ placeId, userId, answers: [0, 1, 2, 3, 0] }, { failAt: 'after_attempt' }),
    ).rejects.toThrow('Injected failure: after_attempt');

    expect(Number((await fixture.db.query(`SELECT count(*)::int AS n FROM quizattempts WHERE "user" = $1 AND quiz = $2`, [userId, quizId])).rows[0]?.n)).toBe(0);
    expect(Number((await fixture.db.query(`SELECT total FROM wallets WHERE "user" = $1`, [userId])).rows[0]?.total)).toBe(walletBefore);

    await expect(
      submitQuizAttemptAtomic({ placeId, userId, answers: [0, 1, 2, 3, 0] }, { failAt: 'after_event' }),
    ).rejects.toThrow('Injected failure: after_event');

    expect(Number((await fixture.db.query(`SELECT count(*)::int AS n FROM quizattempts WHERE "user" = $1 AND quiz = $2`, [userId, quizId])).rows[0]?.n)).toBe(0);
    expect(Number((await fixture.db.query(`SELECT total FROM wallets WHERE "user" = $1`, [userId])).rows[0]?.total)).toBe(walletBefore);

    // Clean retry succeeds once
    const ok = await submitQuizAttemptAtomic({ placeId, userId, answers: [0, 1, 2, 3, 0] });
    expect(ok.points_awarded).toBe(35);
    expect(Number((await fixture.db.query(`SELECT total FROM wallets WHERE "user" = $1`, [userId])).rows[0]?.total)).toBe(walletBefore + 35);
    expect((await reconcileAllWallets()).ok).toBe(true);
  });
});

describe('txn redeem conditional balance, idempotency, and rollback', () => {
  it('txn redeem prevents overspending under 10x concurrent distinct-key requests and deduplicates 10x identical-key retries', async () => {
    // Create a dedicated user with exactly 60 points (via 2 completed places = 2 * 30 = 60 pts) so balance is deterministic
    const password = await bcrypt.hash('redeem-pass', 4);
    const spender = await insert(fixture.db, 'users', {
      name: 'Spender',
      email: 'spender@txn.test',
      password,
      role: 'user',
      isActive: true,
      isVerified: true,
    });
    const spenderId = String(spender.id);
    const spenderJar = new CookieJar();
    expect((await http.request('/auth/login', { method: 'POST', jar: spenderJar, body: { email: 'spender@txn.test', password: 'redeem-pass' } })).status).toBe(200);

    // Earn exactly 60 points (two single-milestone places: 2 * (10 + 20) = 60)
    for (const label of ['Redeem Place A', 'Redeem Place B']) {
      const p = await insert(fixture.db, 'places', { name: label, description: 'Tour', lat: 27.7, long: 85.3, visit_threshold_meters: 15, visitor_count: 0 });
      const w = await insert(fixture.db, 'waypoints', { place: p.id, name: 'Stop', description: 'Stop', type: 'milestone', lat: 27.7, long: 85.3, index: 0 });
      expect((await confirmVisit({ userId: spenderId, visitingPlaceId: String(p.id), routeId: String(w.id), lat: 27.7, long: 85.3 })).confirmed).toBe(true);
    }
    expect(Number((await fixture.db.query(`SELECT total FROM wallets WHERE "user" = $1`, [spenderId])).rows[0]?.total)).toBe(60);

    // 1. 10x concurrent identical-key retries for 30-pt canteen-tea -> ALL succeed (200), balance drops ONCE from 60 -> 30!
    const sharedKey = 'idem-tea-retry-001';
    const retries = await Promise.all(
      Array.from({ length: 10 }, () =>
        http.request('/user/points/redeem', {
          method: 'POST',
          jar: spenderJar,
          body: { reward_id: 'canteen-tea', request_key: sharedKey },
        }),
      ),
    );
    expect(retries.every((r) => r.status === 200)).toBe(true);
    expect(retries.filter((r) => r.body.replayed === false)).toHaveLength(1);
    expect(retries.filter((r) => r.body.replayed === true)).toHaveLength(9);
    expect(Number((await fixture.db.query(`SELECT total FROM wallets WHERE "user" = $1`, [spenderId])).rows[0]?.total)).toBe(30);

    // 2. Reusing the same idempotency key for a DIFFERENT reward -> 409 Conflict, balance stays 30!
    const conflict = await http.request('/user/points/redeem', {
      method: 'POST',
      jar: spenderJar,
      body: { reward_id: 'sticker-pack', request_key: sharedKey },
    });
    expect(conflict.status).toBe(409);
    expect(Number((await fixture.db.query(`SELECT total FROM wallets WHERE "user" = $1`, [spenderId])).rows[0]?.total)).toBe(30);

    // 3. 10x concurrent DISTINCT-key requests for 30-pt canteen-tea against remaining 30-pt balance -> EXACTLY 1x 200 and 9x 400, final balance 0!
    const race = await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        http.request('/user/points/redeem', {
          method: 'POST',
          jar: spenderJar,
          body: { reward_id: 'canteen-tea', request_key: `distinct-race-${idx}` },
        }),
      ),
    );
    expect(race.filter((r) => r.status === 200)).toHaveLength(1);
    expect(race.filter((r) => r.status === 400)).toHaveLength(9);
    expect(Number((await fixture.db.query(`SELECT total FROM wallets WHERE "user" = $1`, [spenderId])).rows[0]?.total)).toBe(0);
    expect(Number((await fixture.db.query(`SELECT count(*)::int AS n FROM redemptions WHERE "user" = $1`, [spenderId])).rows[0]?.n)).toBe(2);
    expect(Number((await fixture.db.query(`SELECT count(*)::int AS n FROM rewardevents WHERE "user" = $1 AND kind = 'redeem'`, [spenderId])).rows[0]?.n)).toBe(2);

    // 4. Injected failures on redeemRewardAtomic roll back Redemption, Wallet debit, and RewardEvent atomically
    // First give userId enough balance (already has >= 100 pts from quiz tests above)
    const beforeRollbackBal = Number((await fixture.db.query(`SELECT total FROM wallets WHERE "user" = $1`, [userId])).rows[0]?.total);
    expect(beforeRollbackBal).toBeGreaterThanOrEqual(30);

    for (const step of ['after_redemption', 'after_debit', 'after_event'] as const) {
      await expect(
        redeemRewardAtomic({ userId, rewardId: 'canteen-tea', requestKey: `rollback-${step}` }, { failAt: step }),
      ).rejects.toThrow(`Injected failure: ${step}`);
      expect(Number((await fixture.db.query(`SELECT total FROM wallets WHERE "user" = $1`, [userId])).rows[0]?.total)).toBe(beforeRollbackBal);
      expect(
        Number(
          (await fixture.db.query(`SELECT count(*)::int AS n FROM redemptions WHERE "user" = $1 AND request_key = $2`, [userId, `rollback-${step}`])).rows[0]?.n,
        ),
      ).toBe(0);
    }

    // Global reconciliation across all wallets in the schema
    const rec = await reconcileAllWallets();
    expect(rec.ok).toBe(true);
    expect(rec.mismatches).toHaveLength(0);
  });
});
