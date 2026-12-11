import { createRequire } from 'node:module';
import { validateTarget } from '../../efc.config.js';
import { canonicalJson } from './source.js';
import type { ConversionPlan, LegacyEntityName } from './convert.js';

const require = createRequire(import.meta.url);
const { Client } = require('pg') as {
  Client: new (config: { connectionString: string; connectionTimeoutMillis: number; query_timeout: number }) => {
    connect(): Promise<void>;
    query(sql: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
    end(): Promise<void>;
  };
};

export interface ReconciliationDiscrepancy {
  check: string;
  message: string;
  expected?: unknown;
  actual?: unknown;
}

export interface ReconciliationResult {
  passed: boolean;
  manifestId: string;
  sourceId: string;
  snapshotDigest: string;
  sourceUnchanged: boolean | null;
  mappedCounts: Record<LegacyEntityName, number>;
  entityCounts: Record<string, number>;
  financials: {
    globalEarned: number;
    globalRedeemed: number;
    globalBalance: number;
    byUser: Record<string, { earned: number; redeemed: number; balance: number; walletTotal: number }>;
  };
  visitorCounts: Record<string, { stored: number; durableCompletors: number }>;
  discrepancies: ReconciliationDiscrepancy[];
}

const ENTITY_MAP_COLUMN: Record<LegacyEntityName, { column: string; table: string }> = {
  User: { column: 'user', table: 'users' },
  Admin: { column: 'admin', table: 'admins' },
  Session: { column: 'session', table: 'sessions' },
  Role: { column: 'role', table: 'roles' },
  VisitingPlace: { column: 'place', table: 'places' },
  VisitingRoutes: { column: 'waypoint', table: 'waypoints' },
  Quiz: { column: 'quiz', table: 'quizes' },
  UserProgress: { column: 'progress', table: 'progresses' },
  QuizAttempt: { column: 'attempt', table: 'quizattempts' },
  ArPoints: { column: 'wallet', table: 'wallets' },
};

/**
 * Independently verifies target PostgreSQL state against the conversion plan.
 * Never trusts in-memory apply state; inspects persisted mappings, counts,
 * ordered histories, quiz snapshots, per-user/global ledger sums, visitor counts,
 * archives, milestone observations, and optional post-import source hash.
 */
export async function reconcileTarget(
  targetUrl: string,
  plan: ConversionPlan,
  manifestId: string,
  afterSourceDigest?: string,
): Promise<ReconciliationResult> {
  const url = validateTarget(targetUrl);
  const discrepancies: ReconciliationDiscrepancy[] = [];
  const sourceUnchanged = afterSourceDigest !== undefined ? afterSourceDigest === plan.snapshotDigest : null;
  if (afterSourceDigest !== undefined && afterSourceDigest !== plan.snapshotDigest) {
    discrepancies.push({
      check: 'source_digest',
      message: 'Source digest changed during import',
      expected: plan.snapshotDigest,
      actual: afterSourceDigest,
    });
  }

  const client = new Client({ connectionString: url.href, connectionTimeoutMillis: 3000, query_timeout: 10000 });
  await client.connect();
  try {
    // 1. Verify manifest exists and matches source + snapshot digest.
    const manifestRows = (
      await client.query(`SELECT id, source, snapshot_digest, status FROM importmanifests WHERE id = $1`, [manifestId])
    ).rows;
    if (manifestRows.length !== 1) {
      discrepancies.push({ check: 'manifest_exists', message: `Manifest ${manifestId} not found` });
    } else {
      const m = manifestRows[0]!;
      if (String(m.source) !== plan.sourceId || String(m.snapshot_digest) !== plan.snapshotDigest) {
        discrepancies.push({
          check: 'manifest_identity',
          message: 'Manifest source or snapshot_digest does not match conversion plan',
          expected: { source: plan.sourceId, snapshotDigest: plan.snapshotDigest },
          actual: { source: m.source, snapshotDigest: m.snapshot_digest },
        });
      }
    }

    // 2. Load all LegacyMap entries for this source and verify complete coverage & target existence.
    const mapRows = (
      await client.query(
        `SELECT entity, legacy_id, "user", admin, session, role, place, waypoint, quiz, progress, attempt, wallet, provenance
         FROM legacymaps WHERE source = $1`,
        [plan.sourceId],
      )
    ).rows;

    const mapByKey = new Map<string, string>();
    const reverseByEntity = new Map<LegacyEntityName, Map<string, string>>();
    const mappedCounts: Record<LegacyEntityName, number> = {
      User: 0,
      Admin: 0,
      Session: 0,
      Role: 0,
      VisitingPlace: 0,
      VisitingRoutes: 0,
      Quiz: 0,
      UserProgress: 0,
      QuizAttempt: 0,
      ArPoints: 0,
    };

    for (const row of mapRows) {
      const entity = String(row.entity) as LegacyEntityName;
      const legacyId = String(row.legacy_id);
      const spec = ENTITY_MAP_COLUMN[entity];
      if (!spec) {
        discrepancies.push({ check: 'map_entity', message: `Unexpected LegacyMap entity "${entity}"` });
        continue;
      }
      const targetId = row[spec.column];
      if (typeof targetId !== 'string' || !targetId) {
        discrepancies.push({ check: 'map_target_null', message: `LegacyMap (${entity}, ${legacyId}) missing target UUID` });
        continue;
      }
      mappedCounts[entity] += 1;
      mapByKey.set(`${entity}:${legacyId}`, targetId);
      const rev = reverseByEntity.get(entity) ?? new Map<string, string>();
      rev.set(targetId, legacyId);
      reverseByEntity.set(entity, rev);
    }

    const expectedByEntity: Record<LegacyEntityName, { legacyId: string }[]> = {
      User: plan.users,
      Admin: plan.admins,
      Session: plan.sessions,
      Role: plan.roles,
      VisitingPlace: plan.places,
      VisitingRoutes: plan.waypoints,
      Quiz: plan.quizzes,
      UserProgress: plan.progresses,
      QuizAttempt: plan.quizAttempts,
      ArPoints: plan.wallets,
    };

    for (const entity of Object.keys(expectedByEntity) as LegacyEntityName[]) {
      const expected = expectedByEntity[entity];
      if (mappedCounts[entity] !== expected.length) {
        discrepancies.push({
          check: `map_count_${entity}`,
          message: `LegacyMap count mismatch for ${entity}`,
          expected: expected.length,
          actual: mappedCounts[entity],
        });
      }
      for (const item of expected) {
        if (!mapByKey.has(`${entity}:${item.legacyId}`)) {
          discrepancies.push({
            check: `map_missing_${entity}`,
            message: `Missing LegacyMap for (${entity}, ${item.legacyId})`,
          });
        }
      }
    }

    for (const [entity, accounts, table] of [
      ['User', plan.users, 'users'], ['Admin', plan.admins, 'admins'],
    ] as const) {
      for (const account of accounts) {
        const row = (await client.query(`SELECT "createdAt", "updatedAt" FROM ${table} WHERE id=$1`, [mapByKey.get(`${entity}:${account.legacyId}`)])).rows[0];
        for (const field of ['createdAt', 'updatedAt'] as const) {
          if (account[field] && (!row || canonicalJson(row[field]) !== canonicalJson(account[field]))) {
            discrepancies.push({ check: 'account_timestamp', message: `${entity} source timestamp mismatch` });
          }
        }
      }
    }

    // 3. Verify mapped places, waypoints, quizzes + ordered questions/options.
    const placeIds = plan.places.map((p) => mapByKey.get(`VisitingPlace:${p.legacyId}`)).filter(Boolean) as string[];
    const visitorCounts: Record<string, { stored: number; durableCompletors: number }> = {};

    for (const place of plan.places) {
      const uuid = mapByKey.get(`VisitingPlace:${place.legacyId}`);
      if (!uuid) continue;
      const pRow = (
        await client.query(`SELECT name, lat, long, visitor_count FROM places WHERE id = $1`, [uuid])
      ).rows[0];
      if (!pRow) {
        discrepancies.push({ check: 'place_row', message: `Mapped place ${place.legacyId} (${uuid}) missing` });
        continue;
      }
      if (String(pRow.name) !== place.name || Number(pRow.lat) !== place.lat || Number(pRow.long) !== place.long) {
        discrepancies.push({
          check: 'place_content',
          message: `Place ${place.legacyId} content mismatch`,
          expected: { name: place.name, lat: place.lat, long: place.long },
          actual: pRow,
        });
      }
      const completorsRow = (
        await client.query(
          `SELECT count(DISTINCT "user")::int AS n FROM rewardevents WHERE kind = 'place_complete' AND place = $1`,
          [uuid],
        )
      ).rows[0];
      const durableCompletors = Number(completorsRow?.n ?? 0);
      const storedVisitorCount = Number(pRow.visitor_count);
      visitorCounts[place.legacyId] = { stored: storedVisitorCount, durableCompletors };
      if (storedVisitorCount !== place.visitor_count || storedVisitorCount !== durableCompletors) {
        discrepancies.push({
          check: 'visitor_count',
          message: `Place ${place.legacyId} visitor_count mismatch`,
          expected: { plan: place.visitor_count, durableCompletors },
          actual: storedVisitorCount,
        });
      }
    }

    for (const wp of plan.waypoints) {
      const uuid = mapByKey.get(`VisitingRoutes:${wp.legacyId}`);
      const placeUuid = mapByKey.get(`VisitingPlace:${wp.placeLegacyId}`);
      if (!uuid || !placeUuid) continue;
      const wRow = (
        await client.query(`SELECT place, name, type, index, lat, long FROM waypoints WHERE id = $1`, [uuid])
      ).rows[0];
      if (
        !wRow ||
        String(wRow.place) !== placeUuid ||
        String(wRow.name) !== wp.name ||
        String(wRow.type) !== wp.type ||
        Number(wRow.index) !== wp.index ||
        Number(wRow.lat) !== wp.lat ||
        Number(wRow.long) !== wp.long
      ) {
        discrepancies.push({ check: 'waypoint_content', message: `Waypoint ${wp.legacyId} mismatch`, expected: wp, actual: wRow });
      }
    }

    // 4. Verify quizzes, ordered questions, and ordered options.
    let actualQuestionCount = 0;
    let actualOptionCount = 0;
    for (const quiz of plan.quizzes) {
      const quizUuid = mapByKey.get(`Quiz:${quiz.legacyId}`);
      if (!quizUuid) continue;
      const qRows = (
        await client.query(`SELECT id, index, question, correct_index FROM questions WHERE quiz = $1 ORDER BY index ASC`, [quizUuid])
      ).rows;
      actualQuestionCount += qRows.length;
      if (qRows.length !== quiz.questions.length) {
        discrepancies.push({
          check: 'quiz_questions_count',
          message: `Quiz ${quiz.legacyId} question count mismatch`,
          expected: quiz.questions.length,
          actual: qRows.length,
        });
        continue;
      }
      for (let i = 0; i < quiz.questions.length; i++) {
        const expectedQ = quiz.questions[i]!;
        const actualQ = qRows[i]!;
        const oRows = (
          await client.query(`SELECT index, label FROM options WHERE question = $1 ORDER BY index ASC`, [actualQ.id])
        ).rows;
        actualOptionCount += oRows.length;
        const actualLabels = oRows.map((o) => String(o.label));
        if (
          Number(actualQ.index) !== expectedQ.index ||
          String(actualQ.question) !== expectedQ.question ||
          Number(actualQ.correct_index) !== expectedQ.correct_index ||
          JSON.stringify(actualLabels) !== JSON.stringify(expectedQ.options)
        ) {
          discrepancies.push({
            check: 'quiz_question_content',
            message: `Quiz ${quiz.legacyId} question[${i}] content/options mismatch`,
          });
        }
      }
    }

    // 5. Verify ordered progress steps.
    let actualStepCount = 0;
    for (const progress of plan.progresses) {
      const progUuid = mapByKey.get(`UserProgress:${progress.legacyId}`);
      if (!progUuid) continue;
      const stepRows = (
        await client.query(`SELECT waypoint, index, visited FROM progresssteps WHERE progress = $1 ORDER BY index ASC`, [progUuid])
      ).rows;
      actualStepCount += stepRows.length;
      const expectedSteps = [...progress.steps].sort((a, b) => a.index - b.index);
      if (stepRows.length !== expectedSteps.length) {
        discrepancies.push({
          check: 'progress_steps_count',
          message: `Progress ${progress.legacyId} step count mismatch`,
          expected: expectedSteps.length,
          actual: stepRows.length,
        });
        continue;
      }
      for (let i = 0; i < expectedSteps.length; i++) {
        const expS = expectedSteps[i]!;
        const actS = stepRows[i]!;
        const wpUuid = mapByKey.get(`VisitingRoutes:${expS.waypointLegacyId}`);
        if (String(actS.waypoint) !== wpUuid || Number(actS.index) !== expS.index || Boolean(actS.visited) !== expS.visited) {
          discrepancies.push({
            check: 'progress_step_content',
            message: `Progress ${progress.legacyId} step[${i}] mismatch`,
          });
        }
      }
    }

    // 6. Verify visits for imported users.
    const importedUserUuids = plan.users.map((u) => mapByKey.get(`User:${u.legacyId}`)).filter(Boolean) as string[];
    const visitRows =
      importedUserUuids.length > 0
        ? (
            await client.query(
              `SELECT "user", waypoint, waypoint_type FROM visits WHERE "user" = ANY($1::uuid[])`,
              [importedUserUuids],
            )
          ).rows
        : [];
    if (visitRows.length !== plan.visits.length) {
      discrepancies.push({
        check: 'visits_count',
        message: 'Visit count mismatch for imported users',
        expected: plan.visits.length,
        actual: visitRows.length,
      });
    }
    const visitSet = new Set(visitRows.map((r) => `${r.user}:${r.waypoint}:${r.waypoint_type}`));
    for (const v of plan.visits) {
      const uUuid = mapByKey.get(`User:${v.userLegacyId}`);
      const wUuid = mapByKey.get(`VisitingRoutes:${v.waypointLegacyId}`);
      if (!uUuid || !wUuid || !visitSet.has(`${uUuid}:${wUuid}:${v.waypoint_type}`)) {
        discrepancies.push({
          check: 'visit_missing',
          message: `Visit (${v.userLegacyId}, ${v.waypointLegacyId}, ${v.waypoint_type}) missing in target`,
        });
      }
    }

    // 7. Verify quiz attempts (answers, snapshot, score, points).
    for (const att of plan.quizAttempts) {
      const attUuid = mapByKey.get(`QuizAttempt:${att.legacyId}`);
      if (!attUuid) continue;
      const aRow = (
        await client.query(`SELECT answers, snapshot, correct_count, points FROM quizattempts WHERE id = $1`, [attUuid])
      ).rows[0];
      if (
        !aRow ||
        JSON.stringify(aRow.answers) !== JSON.stringify(att.answers) ||
        canonicalJson(aRow.snapshot) !== canonicalJson(att.snapshot) ||
        Number(aRow.correct_count) !== att.correct_count ||
        Number(aRow.points) !== att.points
      ) {
        discrepancies.push({ check: 'quiz_attempt_content', message: `QuizAttempt ${att.legacyId} content mismatch` });
      }
    }

    // 8. Verify wallets, redemptions, reward events, and per-user + global financial sums.
    const redemptionRows =
      importedUserUuids.length > 0
        ? (
            await client.query(
              `SELECT id, "user", request_key, catalog_id, label, cost FROM redemptions WHERE "user" = ANY($1::uuid[])`,
              [importedUserUuids],
            )
          ).rows
        : [];
    if (redemptionRows.length !== plan.redemptions.length) {
      discrepancies.push({
        check: 'redemptions_count',
        message: 'Redemption count mismatch for imported users',
        expected: plan.redemptions.length,
        actual: redemptionRows.length,
      });
    }

    const eventRows =
      importedUserUuids.length > 0
        ? (
            await client.query(
              `SELECT "user", event_key, kind, visit, attempt, place, redemption, label, points FROM rewardevents WHERE "user" = ANY($1::uuid[])`,
              [importedUserUuids],
            )
          ).rows
        : [];
    if (eventRows.length !== plan.rewardEvents.length) {
      discrepancies.push({
        check: 'reward_events_count',
        message: 'RewardEvent count mismatch for imported users',
        expected: plan.rewardEvents.length,
        actual: eventRows.length,
      });
    }

    const byUserActual: Record<string, { earned: number; redeemed: number; balance: number; walletTotal: number }> = {};
    let globalEarned = 0;
    let globalRedeemed = 0;
    let globalBalance = 0;

    for (const wallet of plan.wallets) {
      const userUuid = mapByKey.get(`User:${wallet.userLegacyId}`);
      const walletUuid = mapByKey.get(`ArPoints:${wallet.legacyId}`);
      if (!userUuid || !walletUuid) continue;
      const wRow = (await client.query(`SELECT total FROM wallets WHERE id = $1 AND "user" = $2`, [walletUuid, userUuid])).rows[0];
      if (!wRow) {
        discrepancies.push({ check: 'wallet_row', message: `Wallet for user ${wallet.userLegacyId} missing` });
        continue;
      }
      const walletTotal = Number(wRow.total);
      const sumsRow = (
        await client.query(
          `SELECT
             COALESCE(SUM(CASE WHEN points >= 0 THEN points ELSE 0 END), 0)::int AS earned,
             COALESCE(SUM(CASE WHEN points < 0 THEN -points ELSE 0 END), 0)::int AS redeemed,
             COALESCE(SUM(points), 0)::int AS balance
           FROM rewardevents WHERE "user" = $1`,
          [userUuid],
        )
      ).rows[0]!;
      const earned = Number(sumsRow.earned);
      const redeemed = Number(sumsRow.redeemed);
      const balance = Number(sumsRow.balance);

      byUserActual[wallet.userLegacyId] = { earned, redeemed, balance, walletTotal };
      globalEarned += earned;
      globalRedeemed += redeemed;
      globalBalance += balance;

      const expectedUserFin = plan.expectedFinancials.byUser[wallet.userLegacyId];
      if (
        walletTotal !== balance ||
        !expectedUserFin ||
        earned !== expectedUserFin.earned ||
        redeemed !== expectedUserFin.redeemed ||
        balance !== expectedUserFin.balance
      ) {
        discrepancies.push({
          check: 'user_financials',
          message: `Financial reconciliation mismatch for user ${wallet.userLegacyId}`,
          expected: expectedUserFin,
          actual: { earned, redeemed, balance, walletTotal },
        });
      }
    }

    if (
      globalEarned !== plan.expectedFinancials.globalEarned ||
      globalRedeemed !== plan.expectedFinancials.globalRedeemed ||
      globalBalance !== plan.expectedFinancials.globalBalance
    ) {
      discrepancies.push({
        check: 'global_financials',
        message: 'Global financial reconciliation mismatch',
        expected: {
          globalEarned: plan.expectedFinancials.globalEarned,
          globalRedeemed: plan.expectedFinancials.globalRedeemed,
          globalBalance: plan.expectedFinancials.globalBalance,
        },
        actual: { globalEarned, globalRedeemed, globalBalance },
      });
    }

    // 9. Verify archives and milestone observations.
    const archiveCount = Number(
      (await client.query(`SELECT count(*)::int AS n FROM sourcearchives WHERE manifest = $1`, [manifestId])).rows[0]?.n ?? 0,
    );
    if (archiveCount !== plan.archives.length) {
      discrepancies.push({
        check: 'archives_count',
        message: 'SourceArchive count mismatch',
        expected: plan.archives.length,
        actual: archiveCount,
      });
    }
    const milestoneObsCount = Number(
      (await client.query(`SELECT count(*)::int AS n FROM milestoneobservations WHERE manifest = $1`, [manifestId])).rows[0]?.n ?? 0,
    );
    if (milestoneObsCount !== plan.milestoneObservations.length) {
      discrepancies.push({
        check: 'milestone_observations_count',
        message: 'MilestoneObservation count mismatch',
        expected: plan.milestoneObservations.length,
        actual: milestoneObsCount,
      });
    }

    return {
      passed: discrepancies.length === 0,
      manifestId,
      sourceId: plan.sourceId,
      snapshotDigest: plan.snapshotDigest,
      sourceUnchanged,
      mappedCounts,
      entityCounts: {
        users: mappedCounts.User,
        admins: mappedCounts.Admin,
        roles: mappedCounts.Role,
        sessions: mappedCounts.Session,
        places: placeIds.length,
        waypoints: mappedCounts.VisitingRoutes,
        quizzes: mappedCounts.Quiz,
        questions: actualQuestionCount,
        options: actualOptionCount,
        progresses: mappedCounts.UserProgress,
        progressSteps: actualStepCount,
        visits: visitRows.length,
        quizAttempts: mappedCounts.QuizAttempt,
        wallets: mappedCounts.ArPoints,
        redemptions: redemptionRows.length,
        rewardEvents: eventRows.length,
        archives: archiveCount,
        milestoneObservations: milestoneObsCount,
      },
      financials: {
        globalEarned,
        globalRedeemed,
        globalBalance,
        byUser: byUserActual,
      },
      visitorCounts,
      discrepancies,
    };
  } finally {
    await client.end();
  }
}
