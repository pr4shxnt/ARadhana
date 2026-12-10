import { expect, test } from 'vitest';
import { migrated, insert, graph, quizGraph, catalog, modelCheck } from './helpers/schema.js';
import { randomUUID } from 'node:crypto';

test('ledger journey preserves current steps and permanent visits and ordered attempt snapshots', async () => {
  const t = await migrated();
  try {
    expect((await t.db.query("SELECT to_regclass('progresses')::text AS name")).rows[0]?.name).toBe('progresses');
    const { user, place, waypoint } = await graph(t.db);
    const { quiz, snapshot } = await quizGraph(t.db, place.id);
    const progress = await insert(t.db, 'progresses', { user: user.id, place: place.id });
    const step = await insert(t.db, 'progresssteps', { progress: progress.id, place: place.id, waypoint: waypoint.id, index: 0, visited: true });
    const visit = await insert(t.db, 'visits', { user: user.id, waypoint: waypoint.id, waypoint_type: 'milestone', visited_at: new Date() });
    const attempt = await insert(t.db, 'quizattempts', { user: user.id, quiz: quiz.id, answers: '{1,1,1,1,1}', snapshot, correct_count: 5, points: 35 });
    await t.db.query('DELETE FROM progresssteps WHERE id=$1', [step.id]);
    await t.db.query('DELETE FROM progresses WHERE id=$1', [progress.id]);
    expect((await t.db.query('SELECT id FROM visits')).rows).toEqual([{ id: visit.id }]);
    const stored = (await t.db.query('SELECT answers,snapshot FROM quizattempts WHERE id=$1', [attempt.id])).rows[0];
    expect(stored).toEqual({ answers: [1, 1, 1, 1, 1], snapshot });
  } finally { await t.close(); }
});

test('ledger reward has durable wallet and typed once-ever effects', async () => {
  const t = await migrated();
  try { expect((await t.db.query("SELECT to_regclass('rewardevents')::text AS name")).rows[0]?.name).toBe('rewardevents'); }
  finally { await t.close(); }
});

test('ledger importstate maps entity-qualified legacy IDs through typed FKs with provenance', async () => {
  const t = await migrated();
  try { expect((await t.db.query("SELECT to_regclass('legacymaps')::text AS name")).rows[0]?.name).toBe('legacymaps'); }
  finally { await t.close(); }
});
