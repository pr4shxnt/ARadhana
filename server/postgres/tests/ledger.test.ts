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
  try {
    const { user, place, waypoint } = await graph(t.db);
    const { quiz, snapshot } = await quizGraph(t.db, place.id);
    const wallet = await insert(t.db, 'wallets', { user: user.id, total: 100 });
    const visit = await insert(t.db, 'visits', { user: user.id, waypoint: waypoint.id, waypoint_type: 'milestone', visited_at: new Date() });
    const attempt = await insert(t.db, 'quizattempts', { user: user.id, quiz: quiz.id, answers: '{0,0,0,0,0}', snapshot, correct_count: 0, points: 0 });
    const base = { user: user.id, label: 'Earned', earned_at: new Date() };
    for (const data of [{ kind: 'milestone', visit: visit.id, points: 10 }, { kind: 'quiz', attempt: attempt.id, points: 0 }, { kind: 'place_complete', place: place.id, points: 20 }]) {
      await insert(t.db, 'rewardevents', { ...base, ...data, event_key: randomUUID() });
      await expect(insert(t.db, 'rewardevents', { ...base, ...data, event_key: randomUUID() })).rejects.toMatchObject({ code: '23505' });
    }
    for (const request_key of ['request-1', 'request-2']) {
      const redemption = await insert(t.db, 'redemptions', { user: user.id, request_key, catalog_id: 'canteen-tea', label: 'Tea', cost: 30, redeemed_at: new Date() });
      const event = { ...base, kind: 'redeem', redemption: redemption.id, points: -30, event_key: request_key };
      await insert(t.db, 'rewardevents', event);
      await expect(insert(t.db, 'rewardevents', { ...event, event_key: randomUUID() })).rejects.toMatchObject({ code: '23505' });
      await expect(insert(t.db, 'redemptions', { user: user.id, request_key, catalog_id: 'other', label: 'Other', cost: 30, redeemed_at: new Date() })).rejects.toMatchObject({ code: '23505' });
    }
    expect((await t.db.query('SELECT catalog_id FROM redemptions')).rows).toHaveLength(2);
    expect((await t.db.query('SELECT total FROM wallets WHERE id=$1', [wallet.id])).rows[0]?.total).toBe(100);
    await catalog(t.db, ['wallets', 'rewardevents', 'redemptions']);
  } finally { await t.close(); }
});

test('ledger reward raw SQL rejects wrong owner kind sign cardinality orphan and duplicate event keys', async () => {
  const t = await migrated();
  try {
    const { user, place, waypoint } = await graph(t.db);
    const { quiz, snapshot } = await quizGraph(t.db, place.id);
    const wallet = await insert(t.db, 'wallets', { user: user.id, total: 100 });
    await expect(insert(t.db, 'wallets', { user: user.id, total: 0 })).rejects.toMatchObject({ code: '23505' });
    for (const total of [-1, '1.5', null]) await expect(t.db.query('UPDATE wallets SET total=$1 WHERE id=$2', [total, wallet.id])).rejects.toBeDefined();
    await expect(insert(t.db, 'wallets', { user: randomUUID(), total: 0 })).rejects.toMatchObject({ code: '23503' });
    const visit = await insert(t.db, 'visits', { user: user.id, waypoint: waypoint.id, waypoint_type: 'milestone', visited_at: new Date() });
    const attempt = await insert(t.db, 'quizattempts', { user: user.id, quiz: quiz.id, answers: '{1,1,1,1,1}', snapshot, correct_count: 5, points: 35 });
    const redemptionData = { user: user.id, catalog_id: 'tea', request_key: 'x', label: 'Tea', cost: 30, redeemed_at: new Date() };
    for (const change of [{ cost: 0 }, { cost: -1 }, { cost: '1.5' }, { request_key: '' }, { catalog_id: '' }, { user: randomUUID() }]) await expect(insert(t.db, 'redemptions', { ...redemptionData, ...change })).rejects.toBeDefined();
    const redemption = await insert(t.db, 'redemptions', redemptionData);
    const base = { user: user.id, event_key: 'same-key', kind: 'milestone', visit: visit.id, label: 'Gate', points: 10, earned_at: new Date() };
    for (const change of [{ kind: 'side_quest' }, { kind: 'bad' }, { visit: null }, { visit: randomUUID() }, { attempt: attempt.id }, { place: place.id }, { redemption: redemption.id }, { points: 0 }, { points: -1 }, { points: '1.5' }, { user: randomUUID() }, { event_key: '' }]) await expect(insert(t.db, 'rewardevents', { ...base, ...change })).rejects.toBeDefined();
    const other = await insert(t.db, 'users', { ...user, id: randomUUID(), email: 'other@example.test' });
    await insert(t.db, 'wallets', { user: other.id, total: 100 });
    for (const targets of [{ kind: 'milestone', visit: visit.id, points: 10 }, { kind: 'quiz', attempt: attempt.id, points: 35 }, { kind: 'redeem', redemption: redemption.id, points: -30 }]) await expect(insert(t.db, 'rewardevents', { user: other.id, event_key: randomUUID(), label: 'Foreign', earned_at: new Date(), ...targets })).rejects.toMatchObject({ code: '23503' });
    for (const targets of [{ kind: 'quiz', attempt: attempt.id, points: -1 }, { kind: 'place_complete', place: place.id, points: 0 }, { kind: 'redeem', redemption: redemption.id, points: 30 }, { kind: 'redeem', redemption: randomUUID(), points: -30 }]) await expect(insert(t.db, 'rewardevents', { user: user.id, event_key: randomUUID(), label: 'Bad', earned_at: new Date(), ...targets })).rejects.toBeDefined();
    await insert(t.db, 'rewardevents', base);
    await expect(insert(t.db, 'rewardevents', { ...base, visit: null, kind: 'place_complete', place: place.id, points: 20 })).rejects.toMatchObject({ code: '23505' });
    const columns = await catalog(t.db, ['wallets', 'rewardevents', 'redemptions']);
    for (const [table, column] of [['wallets', 'total'], ['rewardevents', 'points'], ['redemptions', 'request_key']]) expect(columns.find(row => row.table_name === table && row.column_name === column)?.is_nullable).toBe('NO');
  } finally { await t.close(); }
});

test('ledger reward native models validate balances and preserve repeat catalog redemptions', async () => {
  const t = await migrated();
  try {
    const { user } = await graph(t.db);
    await modelCheck(t.url, `
      const {Wallet,Redemption}=await import('./src/model/Rewards.ts');
      const wallet=await Wallet.create({data:{user:'${user.id}',total:100}});
      assert.equal((await Wallet.findUnique({where:{user:'${user.id}'}})).id,wallet.id);
      await assert.rejects(()=>Wallet.update({where:{id:wallet.id},data:{total:-1}}));
      const data={user:'${user.id}',catalog_id:'tea',label:'Tea',cost:30,redeemed_at:new Date()};
      await Redemption.create({data:{...data,request_key:'one'}});
      await Redemption.create({data:{...data,request_key:'two'}});
      assert.equal(await Redemption.count(),2);
      await assert.rejects(()=>Redemption.create({data:{...data,request_key:'three',cost:0.5}}));
    `);
  } finally { await t.close(); }
});

test('ledger journey rejects duplicate history, orphan or cross-place steps and invalid snapshots in raw SQL', async () => {
  const t = await migrated();
  try {
    const { user, place, waypoint } = await graph(t.db);
    const { quiz, snapshot } = await quizGraph(t.db, place.id);
    const progress = await insert(t.db, 'progresses', { user: user.id, place: place.id });
    await expect(insert(t.db, 'progresses', { user: user.id, place: place.id })).rejects.toMatchObject({ code: '23505' });
    await expect(insert(t.db, 'progresses', { user: randomUUID(), place: place.id })).rejects.toMatchObject({ code: '23503' });
    const second = await insert(t.db, 'places', { ...place, id: randomUUID() });
    const step = { progress: progress.id, place: place.id, waypoint: waypoint.id, index: 0, visited: false };
    for (const change of [{ place: second.id }, { index: 1 }, { index: -1 }, { index: '0.5' }, { waypoint: randomUUID() }, { progress: randomUUID() }, { visited: null }]) await expect(insert(t.db, 'progresssteps', { ...step, ...change })).rejects.toBeDefined();
    await insert(t.db, 'progresssteps', step);
    await expect(insert(t.db, 'progresssteps', step)).rejects.toMatchObject({ code: '23505' });
    const visit = { user: user.id, waypoint: waypoint.id, waypoint_type: 'milestone', visited_at: new Date() };
    await expect(insert(t.db, 'visits', { ...visit, waypoint_type: 'side_quest' })).rejects.toMatchObject({ code: '23503' });
    await insert(t.db, 'visits', visit);
    await expect(insert(t.db, 'visits', visit)).rejects.toMatchObject({ code: '23505' });
    await expect(insert(t.db, 'visits', { ...visit, waypoint: randomUUID() })).rejects.toMatchObject({ code: '23503' });
    const attempt = { user: user.id, quiz: quiz.id, answers: '{1,1,1,1,1}', snapshot, correct_count: 5, points: 35 };
    for (const change of [{ answers: '{}' }, { answers: '{1,1,1,1,NULL}' }, { answers: '{1,1,1,1,2}' }, { answers: '{1,1,1,1,-1}' }, { snapshot: [] }, { snapshot: {} }, { snapshot: [{ question: 'bad', options: ['x'], correct_index: 0 }, ...snapshot.slice(1)] }, { correct_count: 4 }, { correct_count: 6 }, { correct_count: '0.5' }, { points: -1 }, { points: '0.5' }, { quiz: randomUUID() }]) await expect(insert(t.db, 'quizattempts', { ...attempt, ...change })).rejects.toBeDefined();
    await insert(t.db, 'quizattempts', attempt);
    await expect(insert(t.db, 'quizattempts', attempt)).rejects.toMatchObject({ code: '23505' });
    const columns = await catalog(t.db, ['progresses', 'progresssteps', 'visits', 'quizattempts']);
    for (const [table, column] of [['progresses', 'user'], ['progresssteps', 'visited'], ['visits', 'waypoint'], ['quizattempts', 'snapshot']]) expect(columns.find(row => row.table_name === table && row.column_name === column)?.is_nullable).toBe('NO');
  } finally { await t.close(); }
});

test('ledger journey native model validates integer answers and preserves snapshot data', async () => {
  const t = await migrated();
  try {
    const { user, place } = await graph(t.db);
    const { quiz, snapshot } = await quizGraph(t.db, place.id);
    await modelCheck(t.url, `
      const {Progress,QuizAttempt}=await import('./src/model/Journey.ts');
      const data=${JSON.stringify({ user: user.id, quiz: quiz.id, answers: [1,1,1,1,1], snapshot, correct_count: 5, points: 35 })};
      const a=await QuizAttempt.create({data});
      assert.deepEqual((await QuizAttempt.findUnique({where:{id:a.id}})).answers,data.answers);
      await assert.rejects(()=>QuizAttempt.create({data:{...data,points:0.5}}));
      await assert.rejects(()=>Progress.create({data:{user:'${randomUUID()}',place:'${place.id}'}}));
    `);
  } finally { await t.close(); }
});

test('ledger importstate maps entity-qualified legacy IDs through typed FKs with provenance', async () => {
  const t = await migrated();
  try {
    const { user, place, waypoint } = await graph(t.db);
    const { quiz, snapshot } = await quizGraph(t.db, place.id);
    const admin = await insert(t.db, 'admins', { name: 'Admin', email: user.email, password: 'hash', role: 'admin', isActive: true, permissions: '{}' });
    const role = await insert(t.db, 'roles', { name: 'guide', description: 'Guide', permissions: '{}' });
    const session = await insert(t.db, 'sessions', { user: user.id, token: 'preserved-token', ip: '127.0.0.1', userAgent: 'Test', expiresAt: new Date(), isActive: true });
    const progress = await insert(t.db, 'progresses', { user: user.id, place: place.id });
    const attempt = await insert(t.db, 'quizattempts', { user: user.id, quiz: quiz.id, snapshot, answers: '{1,1,1,1,1}', correct_count: 5, points: 35 });
    const wallet = await insert(t.db, 'wallets', { user: user.id, total: 35 });
    const provenance = { snapshot: 'synthetic-owned-export', collection: 'test' };
    const manifest = await insert(t.db, 'importmanifests', { source: 'fixture', snapshot_digest: 'a'.repeat(64), captured_at: new Date(), status: 'staged', counts: { User: 1 }, provenance });
    const targets = { User: { user: user.id }, Admin: { admin: admin.id }, Role: { role: role.id }, Session: { session: session.id }, VisitingPlace: { place: place.id }, VisitingRoutes: { waypoint: waypoint.id }, Quiz: { quiz: quiz.id }, UserProgress: { progress: progress.id }, QuizAttempt: { attempt: attempt.id }, ArPoints: { wallet: wallet.id } };
    for (const [entity, target] of Object.entries(targets)) {
      const data = { manifest: manifest.id, source: 'fixture', entity, legacy_id: 'same-opaque-id', provenance, ...target };
      await insert(t.db, 'legacymaps', data);
      await expect(insert(t.db, 'legacymaps', data)).rejects.toMatchObject({ code: '23505' });
      await expect(insert(t.db, 'legacymaps', { ...data, legacy_id: randomUUID(), ...Object.fromEntries(Object.keys(target).map(key => [key, randomUUID()])) })).rejects.toMatchObject({ code: '23503' });
    }
    const archive = { manifest: manifest.id, source: 'fixture', entity: 'ArPoints', source_record: 'ledger-1', section: 'ledger_entry', ordinal: 0, payload: { source: 'redeem', ref_id: 'tea:1', points: -30 }, provenance };
    await insert(t.db, 'sourcearchives', archive);
    await insert(t.db, 'sourcearchives', { ...archive, ordinal: 1 });
    await expect(insert(t.db, 'sourcearchives', archive)).rejects.toMatchObject({ code: '23505' });
    const observation = { manifest: manifest.id, source: 'fixture', source_record: 'same-opaque-id', ordinal: 0, user: user.id, name: 'Ambiguous Gate', earned_at: '2020-01-01T00:00:00Z', provenance };
    await insert(t.db, 'milestoneobservations', observation);
    await insert(t.db, 'milestoneobservations', { ...observation, ordinal: 1 });
    await expect(insert(t.db, 'milestoneobservations', observation)).rejects.toMatchObject({ code: '23505' });
    expect((await t.db.query('SELECT name,earned_at FROM milestoneobservations ORDER BY ordinal')).rows).toEqual([0, 1].map(() => ({ name: observation.name, earned_at: observation.earned_at })));
    expect((await t.db.query('SELECT * FROM rewardevents')).rows).toHaveLength(0);
    expect((await t.db.query('SELECT entity FROM legacymaps')).rows).toHaveLength(10);
    await catalog(t.db, ['importmanifests', 'legacymaps', 'sourcearchives', 'milestoneobservations']);
  } finally { await t.close(); }
});

test('ledger importstate raw SQL rejects mismatched target kinds source provenance and invalid ordinals', async () => {
  const t = await migrated();
  try {
    const { user, place } = await graph(t.db);
    const provenance = { export: 'synthetic' };
    const manifestData = { source: 'fixture', snapshot_digest: 'a'.repeat(64), captured_at: new Date(), status: 'staged', counts: { User: 1 }, provenance };
    for (const change of [{ source: '' }, { snapshot_digest: '' }, { status: 'unknown' }, { provenance: {} }, { counts: [] }]) await expect(insert(t.db, 'importmanifests', { ...manifestData, ...change })).rejects.toBeDefined();
    const manifest = await insert(t.db, 'importmanifests', manifestData);
    const map = { manifest: manifest.id, source: 'fixture', entity: 'User', legacy_id: 'old-id', user: user.id, provenance };
    for (const change of [{ entity: 'Admin' }, { entity: 'unknown' }, { user: null }, { place: place.id }, { legacy_id: '' }, { manifest: randomUUID() }, { source: 'other-source' }, { provenance: null }]) await expect(insert(t.db, 'legacymaps', { ...map, ...change })).rejects.toBeDefined();
    const archive = { manifest: manifest.id, source: 'fixture', entity: 'User', source_record: 'old-id', section: 'record', ordinal: 0, payload: { name: 'Visitor' }, provenance };
    for (const change of [{ ordinal: -1 }, { ordinal: '0.5' }, { ordinal: 1 }, { source_record: '' }, { section: 'unknown' }, { source: 'other' }, { payload: null }, { payload: [] }, { provenance: [] }]) await expect(insert(t.db, 'sourcearchives', { ...archive, ...change })).rejects.toBeDefined();
    const observation = { manifest: manifest.id, source: 'fixture', source_record: 'old-id', ordinal: 0, user: user.id, name: 'Gate', earned_at: 'raw-source-timestamp', provenance };
    for (const change of [{ ordinal: -1 }, { ordinal: '0.5' }, { name: '' }, { earned_at: '' }, { user: randomUUID() }, { source: 'other' }]) await expect(insert(t.db, 'milestoneobservations', { ...observation, ...change })).rejects.toBeDefined();
    const columns = await catalog(t.db, ['importmanifests', 'legacymaps', 'sourcearchives', 'milestoneobservations']);
    for (const [table, column] of [['importmanifests', 'source'], ['legacymaps', 'entity'], ['sourcearchives', 'ordinal'], ['milestoneobservations', 'user']]) expect(columns.find(row => row.table_name === table && row.column_name === column)?.is_nullable).toBe('NO');
  } finally { await t.close(); }
});

test('ledger importstate native models preserve durable mapping and require valid references', async () => {
  const t = await migrated();
  try {
    const { user } = await graph(t.db);
    await modelCheck(t.url, `
      const {ImportManifest,LegacyMap,SourceArchive}=await import('./src/model/ImportState.ts');
      const manifest=await ImportManifest.create({data:{source:'fixture',snapshot_digest:'${'a'.repeat(64)}',captured_at:new Date(),status:'staged',counts:{User:1},provenance:{export:'synthetic'}}});
      const data={manifest:manifest.id,source:'fixture',entity:'User',legacy_id:'legacy',user:'${user.id}',provenance:{collection:'users'}};
      const map=await LegacyMap.create({data});
      assert.equal((await LegacyMap.findUnique({where:{source:'fixture',entity:'User',legacy_id:'legacy'}})).id,map.id);
      await assert.rejects(()=>LegacyMap.create({data:{...data,legacy_id:'other',user:'${randomUUID()}'}}));
      await assert.rejects(()=>SourceArchive.create({data:{manifest:manifest.id,source:'fixture',entity:'User',source_record:'legacy',section:'record',ordinal:0.5,payload:{x:1},provenance:{x:1}}}));
    `);
  } finally { await t.close(); }
});
