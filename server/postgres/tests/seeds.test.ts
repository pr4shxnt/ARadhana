import { expect, test } from 'vitest';
import bcrypt from 'bcrypt';
import { migrated, efc, insert } from './helpers/schema.js';
import { SAMPLE_TOURS, upsertSeedContent } from '../src/lib/seedContent.js';
import { assertValidCatalog } from '../src/lib/catalog.js';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

test('seeds content repeats and runs concurrently without duplicating IDs or altering visitor activity', async () => {
  const t = await migrated();
  try {
    await efc(t.url, ['seed', 'content']);
    const placesBefore = (await t.db.query(`SELECT id, seed_key, name, visitor_count FROM places ORDER BY seed_key`)).rows;
    expect(placesBefore).toHaveLength(2);
    const waypointsBefore = (await t.db.query(`SELECT id, seed_key, place, index FROM waypoints ORDER BY seed_key`)).rows;
    expect(waypointsBefore).toHaveLength(15);
    const quizzesBefore = (await t.db.query(`SELECT id, seed_key, place FROM quizes ORDER BY seed_key`)).rows;
    expect(quizzesBefore).toHaveLength(2);

    // Insert real nonzero visitor activity and user-incremented visitor_count.
    const orchid = placesBefore.find((p) => p.seed_key === 'place:orchid-college')!;
    const orchidWp = waypointsBefore.find((w) => w.seed_key === 'waypoint:orchid-college:2')!;
    const orchidQuiz = quizzesBefore.find((q) => q.seed_key === 'quiz:orchid-college')!;
    await t.db.query(`UPDATE places SET visitor_count = 7 WHERE id = $1`, [orchid.id]);

    const user = await insert(t.db, 'users', {
      name: 'Active Visitor',
      email: 'visitor@example.test',
      password: 'hashed-password',
      role: 'user',
      isVerified: true,
      isActive: true,
    });
    const progress = await insert(t.db, 'progresses', { user: user.id, place: orchid.id });
    const step = await insert(t.db, 'progresssteps', {
      progress: progress.id,
      place: orchid.id,
      waypoint: orchidWp.id,
      index: 2,
      visited: true,
    });
    const visit = await insert(t.db, 'visits', {
      user: user.id,
      waypoint: orchidWp.id,
      waypoint_type: 'milestone',
      visited_at: new Date('2026-12-10T10:00:00Z'),
    });
    const quizSnapshot = SAMPLE_TOURS[0]!.quiz!.questions.map((q) => ({
      question: q.question,
      options: [...q.options],
      correct_index: q.correct_index,
    }));
    const attempt = await insert(t.db, 'quizattempts', {
      user: user.id,
      quiz: orchidQuiz.id,
      answers: '{2,0,1,1,3}',
      snapshot: quizSnapshot,
      correct_count: 5,
      points: 35,
    });
    const wallet = await insert(t.db, 'wallets', { user: user.id, total: 45 });
    const event = await insert(t.db, 'rewardevents', {
      user: user.id,
      event_key: 'milestone:orchid:2',
      kind: 'milestone',
      visit: visit.id,
      label: 'Visit Orchid Parking Area',
      points: 10,
      earned_at: new Date('2026-12-10T10:00:00Z'),
    });

    // Re-run sequentially, then concurrently across two competing child processes.
    await efc(t.url, ['seed', 'content']);
    await Promise.all([efc(t.url, ['seed', 'content']), efc(t.url, ['seed', 'content'])]);

    const placesAfter = (await t.db.query(`SELECT id, seed_key, name, visitor_count FROM places ORDER BY seed_key`)).rows;
    const waypointsAfter = (await t.db.query(`SELECT id, seed_key, place, index FROM waypoints ORDER BY seed_key`)).rows;
    const quizzesAfter = (await t.db.query(`SELECT id, seed_key, place FROM quizes ORDER BY seed_key`)).rows;
    expect(placesAfter.map((p) => p.id)).toEqual(placesBefore.map((p) => p.id));
    expect(placesAfter.find((p) => p.id === orchid.id)?.visitor_count).toBe(7);
    expect(waypointsAfter).toEqual(waypointsBefore);
    expect(quizzesAfter).toEqual(quizzesBefore);

    // All visitor activity must remain untouched.
    expect((await t.db.query(`SELECT id FROM progresses`)).rows).toEqual([{ id: progress.id }]);
    expect((await t.db.query(`SELECT id, visited FROM progresssteps`)).rows).toEqual([{ id: step.id, visited: true }]);
    expect((await t.db.query(`SELECT id FROM visits`)).rows).toEqual([{ id: visit.id }]);
    expect((await t.db.query(`SELECT id, points FROM quizattempts`)).rows).toEqual([{ id: attempt.id, points: 35 }]);
    expect((await t.db.query(`SELECT id, total FROM wallets`)).rows).toEqual([{ id: wallet.id, total: 45 }]);
    expect((await t.db.query(`SELECT id, points FROM rewardevents`)).rows).toEqual([{ id: event.id, points: 10 }]);
    await assertValidCatalog(t.db);
  } finally {
    await t.close();
  }
});

test('seeds content refuses incompatible historical quiz changes when attempts exist', async () => {
  const t = await migrated();
  const { Pool } = require('pg') as { Pool: new (cfg: { connectionString: string }) => { connect(): Promise<{ query(sql: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>; release(): void }>; end(): Promise<void> } };
  const pool = new Pool({ connectionString: t.url });
  try {
    await upsertSeedContent(pool);
    const quiz = (await t.db.query(`SELECT id FROM quizes WHERE seed_key = 'quiz:orchid-college'`)).rows[0]!;
    const user = await insert(t.db, 'users', {
      name: 'Quiz Taker',
      email: 'taker@example.test',
      password: 'hash',
      role: 'user',
      isVerified: true,
      isActive: true,
    });
    const snapshot = SAMPLE_TOURS[0]!.quiz!.questions.map((q) => ({
      question: q.question,
      options: [...q.options],
      correct_index: q.correct_index,
    }));
    await insert(t.db, 'quizattempts', {
      user: user.id,
      quiz: quiz.id,
      answers: '{2,0,1,1,3}',
      snapshot,
      correct_count: 5,
      points: 35,
    });

    const mutated = SAMPLE_TOURS.map((tour) =>
      tour.seedKey !== 'place:orchid-college'
        ? tour
        : {
            ...tour,
            quiz: {
              ...tour.quiz!,
              questions: tour.quiz!.questions.map((q) =>
                q.index === 0 ? { ...q, correct_index: 1 } : q,
              ),
            },
          },
    );

    await expect(upsertSeedContent(pool, mutated)).rejects.toThrow(/historical quiz attempt/i);
    const storedCorrect = (
      await t.db.query(`SELECT correct_index FROM questions WHERE quiz = $1 AND index = 0`, [quiz.id])
    ).rows[0]?.correct_index;
    expect(storedCorrect).toBe(2);
  } finally {
    await pool.end();
    await t.close();
  }
});

test('seeds admin creates configured admin, preserves credentials on repeat/changed password, handles concurrency, and never leaks secrets', async () => {
  const t = await migrated();
  try {
    const email = 'ops-admin@example.test';
    const initialPassword = 'Synthetic-Initial-Password-123!';
    const replacementPassword = 'Different-Replacement-Password-999!';

    // Missing required config must fail closed on initial creation.
    await expect(efc(t.url, ['seed', 'admin'])).rejects.toMatchObject({ code: 1 });
    await expect(efc(t.url, ['seed', 'admin'], { SEED_ADMIN_EMAIL: email, SEED_ADMIN_NAME: 'Ops Admin' })).rejects.toMatchObject({ code: 1 });

    // Create admin through real EFC CLI and verify output redacts secret values.
    const created = await efc(t.url, ['seed', 'admin'], {
      SEED_ADMIN_EMAIL: email,
      SEED_ADMIN_NAME: 'Ops Admin',
      SEED_ADMIN_PASSWORD: initialPassword,
    });
    expect(created.stdout + created.stderr).not.toContain(initialPassword);
    expect(created.stdout + created.stderr).not.toContain('$2b$');
    expect(created.stdout + created.stderr).not.toContain(t.url);

    const row1 = (await t.db.query(`SELECT id, name, email, password, role, permissions, "isActive" FROM admins WHERE email = $1`, [email])).rows[0]!;
    expect(row1.name).toBe('Ops Admin');
    expect(row1.role).toBe('admin');
    expect(row1.permissions).toEqual(['*']);
    expect(await bcrypt.compare(initialPassword, String(row1.password))).toBe(true);

    // Repeat with absent password is permitted when account already exists and changes nothing.
    await efc(t.url, ['seed', 'admin'], { SEED_ADMIN_EMAIL: email });

    // Repeat with a DIFFERENT password and name must NOT reset credentials or overwrite profile.
    const repeat = await efc(t.url, ['seed', 'admin'], {
      SEED_ADMIN_EMAIL: email,
      SEED_ADMIN_NAME: 'Attempted Overwrite',
      SEED_ADMIN_PASSWORD: replacementPassword,
    });
    expect(repeat.stdout + repeat.stderr).not.toContain(replacementPassword);

    const row2 = (await t.db.query(`SELECT id, name, email, password, role, permissions, "isActive" FROM admins WHERE email = $1`, [email])).rows[0]!;
    expect(row2).toEqual(row1);
    expect(await bcrypt.compare(initialPassword, String(row2.password))).toBe(true);
    expect(await bcrypt.compare(replacementPassword, String(row2.password))).toBe(false);

    // Concurrent creation on a second email must create exactly one row cleanly.
    const secondEmail = 'concurrent-admin@example.test';
    const secondPass = 'Concurrent-Secret-Pass-456!';
    await Promise.all([
      efc(t.url, ['seed', 'admin'], { SEED_ADMIN_EMAIL: secondEmail, SEED_ADMIN_NAME: 'Concurrent Admin', SEED_ADMIN_PASSWORD: secondPass }),
      efc(t.url, ['seed', 'admin'], { SEED_ADMIN_EMAIL: secondEmail, SEED_ADMIN_NAME: 'Concurrent Admin', SEED_ADMIN_PASSWORD: secondPass }),
    ]);
    const secondRows = (await t.db.query(`SELECT id, email FROM admins WHERE email = $1`, [secondEmail])).rows;
    expect(secondRows).toHaveLength(1);
  } finally {
    await t.close();
  }
});
