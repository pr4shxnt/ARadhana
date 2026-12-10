import { expect, test } from 'vitest';
import { buildSyntheticSourceData } from './helpers/mongoSource.js';
import { computeSnapshotDigest, sha256, canonicalJson, type SourceSnapshot } from '../src/import/source.js';
import { convertSnapshot, parseCoordinate } from '../src/import/convert.js';

function makeSnapshot(mutate?: (cols: ReturnType<typeof buildSyntheticSourceData>['collections'] & Record<string, Record<string, unknown>[]>) => void): SourceSnapshot {
  const { collections } = buildSyntheticSourceData();
  const extended = collections as ReturnType<typeof buildSyntheticSourceData>['collections'] & Record<string, Record<string, unknown>[]>;
  mutate?.(extended);
  const built: SourceSnapshot['collections'] = {};
  for (const [name, docs] of Object.entries(extended)) {
    const records = docs.map((d) => ({ id: String(d._id), hash: sha256(canonicalJson(d)), data: d }));
    records.sort((a, b) => a.id.localeCompare(b.id));
    built[name] = { name, count: records.length, digest: sha256(canonicalJson(records.map((r) => ({ id: r.id, hash: r.hash })))), records };
  }
  return {
    schemaVersion: '1.0.0',
    sourceId: 'synthetic-pure',
    sourceMode: 'snapshot',
    sourceLocationRedacted: 'synthetic.json',
    capturedAt: '2026-12-10T00:00:00.000Z',
    consistencyMethod: 'immutable-export',
    readOnlyVerification: 'immutable-snapshot-hash',
    digest: computeSnapshotDigest(built),
    collections: built,
  };
}

test('import convert produces complete promotable graph preserving equal coordinates, opaque redeem keys, and milestone observations', () => {
  const snap = makeSnapshot();
  const plan = convertSnapshot(snap);

  expect(plan.promotable).toBe(true);
  expect(plan.anomalies).toEqual([]);
  expect(plan.expectedCounts).toMatchObject({
    users: 1,
    admins: 1,
    roles: 1,
    sessions: 1,
    places: 1,
    waypoints: 3,
    quizzes: 1,
    progresses: 1,
    visits: 3,
    quizAttempts: 1,
    wallets: 1,
    redemptions: 1,
    rewardEvents: 5,
    milestoneObservations: 1,
  });
  // Equal coordinates on start (index 0) and milestone (index 1) remain distinct waypoints.
  expect(plan.waypoints.filter((w) => w.lat === 27.702018 && w.long === 85.348198)).toHaveLength(2);
  // Opaque redeem ref_id preserved verbatim as request_key without ObjectId parsing.
  expect(plan.redemptions[0]).toMatchObject({ request_key: 'canteen-tea:4', catalog_id: 'canteen-tea', cost: 30 });
  // Name-only User.milestones[] preserved as MilestoneObservation only.
  expect(plan.milestoneObservations[0]).toMatchObject({ name: 'Synthetic Milestone Gate', ordinal: 0 });
  expect(plan.expectedFinancials).toMatchObject({ globalEarned: 90, globalRedeemed: 30, globalBalance: 60 });
});

test('import convert rejects malformed coordinates, bad waypoint order, ambiguous/dangling sessions, and score/balance/visitor discrepancies', () => {
  for (const bad of [null, '', '   ', '27.7abc', '0x10', 'NaN', 'Infinity', '-90.1', '90.1', Number.NaN, Number.POSITIVE_INFINITY]) {
    expect(parseCoordinate(bad, -90, 90).ok).toBe(false);
  }
  expect(parseCoordinate('-90', -90, 90)).toEqual({ ok: true, value: -90 });
  expect(parseCoordinate('180', -180, 180)).toEqual({ ok: true, value: 180 });

  // Malformed coordinate string on place
  const badCoord = convertSnapshot(makeSnapshot((c) => { c.visitingplaces[0]!.lat = '27.702xyz'; }));
  expect(badCoord.promotable).toBe(false);
  expect(badCoord.anomalies.some((a) => a.code === 'INVALID_PLACE_RECORD')).toBe(true);

  // Fractional & duplicate waypoint orders
  const badOrder = convertSnapshot(makeSnapshot((c) => {
    c.visitingroutes[1]!.index = 1.5;
    c.visitingroutes[2]!.index = 0;
  }));
  expect(badOrder.promotable).toBe(false);
  expect(badOrder.anomalies.map((a) => a.code)).toContain('INVALID_WAYPOINT_RECORD');
  expect(badOrder.anomalies.map((a) => a.code)).toContain('DUPLICATE_WAYPOINT_ORDER');

  // Ambiguous session owner (ID present in both User and Admin) + dangling session
  const badSessions = convertSnapshot(makeSnapshot((c) => {
    c.admins[0]!._id = c.users[0]!._id;
    c.sessions.push({ _id: 'sess-dangling', userId: 'missing-id', token: 'tok-2', ip: '127.0.0.1', userAgent: 'UA', expiresAt: '2027-01-01T00:00:00Z', isActive: true });
  }));
  expect(badSessions.promotable).toBe(false);
  expect(badSessions.anomalies.map((a) => a.code)).toContain('AMBIGUOUS_SESSION_OWNER');
  expect(badSessions.anomalies.map((a) => a.code)).toContain('DANGLING_SESSION_OWNER');

  // Wallet balance mismatch (refuses to invent balancing entry) + visitor_count mismatch
  const badFinancials = convertSnapshot(makeSnapshot((c) => {
    c.arpoints[0]!.total = 999;
    c.visitingplaces[0]!.visitor_count = 5;
  }));
  expect(badFinancials.promotable).toBe(false);
  expect(badFinancials.anomalies.map((a) => a.code)).toContain('WALLET_BALANCE_MISMATCH');
  expect(badFinancials.anomalies.map((a) => a.code)).toContain('VISITOR_COUNT_MISMATCH');

  // Orphan quiz award (refuses to fabricate QuizAttempt) & attempt score mismatch (refuses to rewrite history)
  const badQuiz = convertSnapshot(makeSnapshot((c) => {
    c.quizattempts[0]!.correct_count = 3;
  }));
  expect(badQuiz.promotable).toBe(false);
  expect(badQuiz.anomalies.map((a) => a.code)).toContain('QUIZ_ATTEMPT_SCORE_MISMATCH');
  expect(badQuiz.anomalies.map((a) => a.code)).toContain('ORPHAN_QUIZ_AWARD');

  // Unknown collection blocks promotion and archives every record with provenance
  const unknownCol = convertSnapshot(makeSnapshot((c) => {
    c.unmapped_legacy = [{ _id: 'u1', foo: 'bar' }];
  }));
  expect(unknownCol.promotable).toBe(false);
  expect(unknownCol.anomalies.some((a) => a.code === 'UNKNOWN_COLLECTION')).toBe(true);
  expect(unknownCol.archives.some((a) => a.entity === 'unmapped_legacy' && a.source_record === 'u1')).toBe(true);
});
