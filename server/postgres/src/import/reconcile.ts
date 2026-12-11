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
        `SELECT manifest, entity, legacy_id, "user", admin, session, role, place, waypoint, quiz, progress, attempt, wallet, provenance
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

    const expectedByEntity: Record<LegacyEntityName, { legacyId: string; sourceHash: string }[]> = {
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
        const mapping = mapRows.find((r) => r.entity === entity && r.legacy_id === item.legacyId);
        const provenance = mapping?.provenance as Record<string, unknown> | undefined;
        if (!mapping || String(mapping.manifest) !== manifestId || provenance?.recordHash !== item.sourceHash || provenance?.snapshotDigest !== plan.snapshotDigest || provenance?.entity !== entity || provenance?.legacyId !== item.legacyId) {
          discrepancies.push({ check: 'map_provenance', message: `${entity} map provenance mismatch` });
        }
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

    // Compare every source-derived field, not only counts and financial sums.
    // Discrepancies intentionally omit row values: credentials/private archives
    // must never escape through the public reconciliation report.
    const mapped = (entity: LegacyEntityName, id: string) => mapByKey.get(`${entity}:${id}`) ?? null;
    const compare = (check: string, actual: Record<string, unknown>[], expected: Record<string, unknown>[]) => {
      const project = (row: Record<string, unknown>, keys: string[]) => Object.fromEntries(keys.map(k => [k, row[k] ?? null]));
      const keys = [...new Set(expected.flatMap(row => Object.keys(row)))].sort();
      const normalize = (rows: Record<string, unknown>[]) => rows.map(row => canonicalJson(project(row, keys))).sort();
      if (canonicalJson(normalize(actual)) !== canonicalJson(normalize(expected))) {
        discrepancies.push({ check, message: `${check}: persisted source-derived projection differs` });
      }
    };
    const checkMapped = async (entity: LegacyEntityName, id: string, expected: Record<string, unknown>) => {
      const table = ENTITY_MAP_COLUMN[entity].table;
      compare(`projection_${entity}`, (await client.query(`SELECT * FROM ${table} WHERE id=$1`, [mapped(entity,id)])).rows, [expected]);
    };
    const credentials = (a: (typeof plan.users)[number] | (typeof plan.admins)[number]) => ({
      name:a.name,email:a.email,password:a.password,role:a.role,isActive:a.isActive,
      resetToken:a.resetToken,resetTokenExpiry:a.resetTokenExpiry,refreshToken:a.refreshToken,refreshTokenExpiry:a.refreshTokenExpiry,
      ...(a.createdAt ? {createdAt:a.createdAt}:{}),...(a.updatedAt ? {updatedAt:a.updatedAt}:{}),
    });
    for (const a of plan.users) await checkMapped('User',a.legacyId,{...credentials(a),avatar:a.avatar,isVerified:a.isVerified,verifyToken:a.verifyToken});
    for (const a of plan.admins) await checkMapped('Admin',a.legacyId,{...credentials(a),permissions:a.permissions});
    for (const r of plan.roles) await checkMapped('Role',r.legacyId,{name:r.name,description:r.description,permissions:r.permissions});
    for (const s of plan.sessions) await checkMapped('Session',s.legacyId,{
      user:s.ownerKind==='user'?mapped('User',s.ownerLegacyId):null,admin:s.ownerKind==='admin'?mapped('Admin',s.ownerLegacyId):null,
      token:s.token,ip:s.ip,userAgent:s.userAgent,expiresAt:s.expiresAt,isActive:s.isActive,
    });
    for (const p of plan.places) await checkMapped('VisitingPlace',p.legacyId,{name:p.name,description:p.description,lat:p.lat,long:p.long,badge:p.badge,visit_threshold_meters:p.visit_threshold_meters,visitor_count:p.visitor_count,seed_key:null});
    for (const w of plan.waypoints) await checkMapped('VisitingRoutes',w.legacyId,{place:mapped('VisitingPlace',w.placeLegacyId),name:w.name,description:w.description,type:w.type,lat:w.lat,long:w.long,index:w.index,media:w.media,video:w.video,model3d:w.model3d,seed_key:null});
    for (const q of plan.quizzes) {
      await checkMapped('Quiz',q.legacyId,{place:mapped('VisitingPlace',q.placeLegacyId),seed_key:null});
      const questions = (await client.query('SELECT * FROM questions WHERE quiz=$1',[mapped('Quiz',q.legacyId)])).rows;
      compare('projection_questions',questions,q.questions.map(x=>({index:x.index,question:x.question,correct_index:x.correct_index})));
      for (const question of questions) {
        const expected = q.questions.find(x=>x.index===Number(question.index));
        compare('projection_options',(await client.query('SELECT * FROM options WHERE question=$1',[question.id])).rows,expected?expected.options.map((label,index)=>({index,label})):[]);
      }
    }
    for (const p of plan.progresses) {
      await checkMapped('UserProgress',p.legacyId,{user:mapped('User',p.userLegacyId),place:mapped('VisitingPlace',p.placeLegacyId)});
      compare('projection_progresssteps',(await client.query('SELECT * FROM progresssteps WHERE progress=$1',[mapped('UserProgress',p.legacyId)])).rows,
        p.steps.map(s=>({place:mapped('VisitingPlace',p.placeLegacyId),waypoint:mapped('VisitingRoutes',s.waypointLegacyId),index:s.index,visited:s.visited})));
    }
    for (const a of plan.quizAttempts) await checkMapped('QuizAttempt',a.legacyId,{user:mapped('User',a.userLegacyId),quiz:mapped('Quiz',a.quizLegacyId),answers:a.answers,snapshot:a.snapshot,correct_count:a.correct_count,points:a.points});
    for (const w of plan.wallets) await checkMapped('ArPoints',w.legacyId,{user:mapped('User',w.userLegacyId),total:w.total});
    const userIds = plan.users.map(u=>mapped('User',u.legacyId)).filter(Boolean);
    const visits = (await client.query('SELECT * FROM visits WHERE "user"=ANY($1::uuid[])',[userIds])).rows;
    compare('projection_visits',visits,plan.visits.map(v=>({user:mapped('User',v.userLegacyId),waypoint:mapped('VisitingRoutes',v.waypointLegacyId),waypoint_type:v.waypoint_type,visited_at:v.visited_at})));
    const redemptions = (await client.query('SELECT * FROM redemptions WHERE "user"=ANY($1::uuid[])',[userIds])).rows;
    compare('projection_redemptions',redemptions,plan.redemptions.map(r=>({user:mapped('User',r.userLegacyId),request_key:r.request_key,catalog_id:r.catalog_id,label:r.label,cost:r.cost,redeemed_at:r.redeemed_at})));
    const events = (await client.query('SELECT * FROM rewardevents WHERE "user"=ANY($1::uuid[])',[userIds])).rows;
    compare('projection_rewardevents',events,plan.rewardEvents.map(e=>({user:mapped('User',e.userLegacyId),event_key:e.event_key,kind:e.kind,label:e.label,points:e.points,earned_at:e.earned_at,
      visit:['milestone','side_quest'].includes(e.kind)?visits.find(v=>v.user===mapped('User',e.userLegacyId)&&v.waypoint===mapped('VisitingRoutes',e.targetLegacyId))?.id??null:null,
      attempt:e.kind==='quiz'?mapped('QuizAttempt',e.targetLegacyId):null,place:e.kind==='place_complete'?mapped('VisitingPlace',e.targetLegacyId):null,
      redemption:e.kind==='redeem'?redemptions.find(r=>r.user===mapped('User',e.userLegacyId)&&r.request_key===e.targetLegacyId)?.id??null:null,
    })));
    compare('projection_archives',(await client.query('SELECT * FROM sourcearchives WHERE manifest=$1',[manifestId])).rows,
      plan.archives.map(a=>({source:plan.sourceId,entity:a.entity,source_record:a.source_record,section:a.section,ordinal:a.ordinal,payload:a.payload,provenance:a.provenance})));
    compare('projection_observations',(await client.query('SELECT * FROM milestoneobservations WHERE manifest=$1',[manifestId])).rows,
      plan.milestoneObservations.map(o=>({source:plan.sourceId,source_record:o.source_record,ordinal:o.ordinal,user:mapped('User',o.userLegacyId),name:o.name,earned_at:o.earned_at,provenance:o.provenance})));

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
