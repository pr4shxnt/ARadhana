import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { ignite, getDbClient, transaction, defineTable } from 'express-file-cluster';
import { validateTarget } from '../../efc.config.js';
import { User, Admin, Role, Session } from '../model/Identity.js';
import { Place, Waypoint, Quiz, Question, Option } from '../model/Content.js';
import { Progress, ProgressStep, Visit, QuizAttempt } from '../model/Journey.js';
import { Wallet, Redemption, RewardEvent } from '../model/Rewards.js';
import { ImportManifest, LegacyMap, SourceArchive, MilestoneObservation } from '../model/ImportState.js';
import type { ConversionPlan, LegacyEntityName } from './convert.js';
import { reconcileTarget, type ReconciliationResult } from './reconcile.js';

const require = createRequire(import.meta.url);
// Import-only views of existing tables. Explicit fields with timestamps:false
// let documented EFC updates preserve historical clocks inside the same EFC
// transaction; regular models correctly manage their own lifecycle timestamps.
const sourceClock = { createdAt: { type: 'date' }, updatedAt: { type: 'date' } } as const;
const UserClock = defineTable('ImportUserClock', sourceClock, { collection: 'users', timestamps: false });
const AdminClock = defineTable('ImportAdminClock', sourceClock, { collection: 'admins', timestamps: false });
const { Client } = require('pg') as {
  Client: new (config: { connectionString: string; connectionTimeoutMillis: number; query_timeout: number }) => {
    connect(): Promise<void>;
    query(sql: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
    end(): Promise<void>;
  };
};

export class ImportError extends Error {
  readonly code: string;
  readonly details?: Record<string, unknown>;
  constructor(code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'ImportError';
    this.code = code;
    this.details = details;
  }
}

export interface ApplyOptions {
  /** Explicit owner identifier for manifest lease tracking (defaults to random UUID). */
  ownerId?: string;
  /** Lease duration in ms for active-import claim (defaults to 60_000). */
  leaseMs?: number;
  /** Optional post-apply source digest provider for before/after immutability proof. */
  verifySourceAfter?: () => Promise<string>;
  /**
   * Deterministic test hook to inject an error at a specific boundary:
   * - 'roles:mid' (inside roles transaction -> proves rollback)
   * - 'places:after' (after places commit -> proves durable partial state + resume)
   * - 'ledger:mid' (inside redemptions/rewardevents transaction -> proves rollback of partial ledger)
   * - 'reconcile:before' (before reconciliation -> proves manifest stays non-promotable)
   */
  injectFailureAt?: 'roles:mid' | 'places:after' | 'ledger:mid' | 'reconcile:before';
}

export interface ApplyResult {
  mode: 'applied' | 'resumed' | 'idempotent_reuse';
  manifestId: string;
  ownerId: string;
  targetDatabase: string;
  targetSchema: string;
  reconciliation: ReconciliationResult;
}

const ENTITY_MAP_COLUMN: Record<LegacyEntityName, keyof typeof LEGACY_MAP_COL_TYPE> = {
  User: 'user',
  Admin: 'admin',
  Session: 'session',
  Role: 'role',
  VisitingPlace: 'place',
  VisitingRoutes: 'waypoint',
  Quiz: 'quiz',
  UserProgress: 'progress',
  QuizAttempt: 'attempt',
  ArPoints: 'wallet',
};

const LEGACY_MAP_COL_TYPE = {
  user: true,
  admin: true,
  session: true,
  role: true,
  place: true,
  waypoint: true,
  quiz: true,
  progress: true,
  attempt: true,
  wallet: true,
} as const;

function omitNulls<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== null && v !== undefined) out[k] = v;
  }
  return out;
}

async function verifyOwnedTarget(targetUrl: string): Promise<{
  url: URL;
  schema: string;
  database: string;
  lockClient: InstanceType<typeof Client>;
}> {
  const url = validateTarget(targetUrl);
  const optionsParam = url.searchParams.get('options') ?? '';
  if (!/^-c search_path=aradhana_pg_test_[a-f0-9]{32}$/.test(optionsParam)) {
    throw new ImportError('TARGET_REQUIRES_OWNED_SCHEMA', 'Import target must specify an owned schema fixture in search_path');
  }
  const schema = optionsParam.slice('-c search_path='.length);
  const expectedMarker = schema.slice('aradhana_pg_test_'.length);

  const lockClient = new Client({ connectionString: url.href, connectionTimeoutMillis: 3000, query_timeout: 5000 });
  await lockClient.connect();
  try {
    const row = (
      await lockClient.query(
        `SELECT current_database() AS database, current_schema() AS schema,
                obj_description(oid, 'pg_namespace') AS marker,
                pg_get_userbyid(nspowner) = current_user AS owned
         FROM pg_namespace WHERE nspname = $1`,
        [schema],
      )
    ).rows[0];
    if (
      !row ||
      String(row.schema) !== schema ||
      `/${String(row.database)}` !== url.pathname ||
      String(row.marker) !== expectedMarker ||
      row.owned !== true
    ) {
      throw new ImportError('TARGET_OWNERSHIP_FAILED', `Target schema "${schema}" failed ownership/marker verification`);
    }
    return { url, schema, database: String(row.database), lockClient };
  } catch (err) {
    await lockClient.end().catch(() => {});
    throw err;
  }
}

// Serialize process-local EFC ignite() singleton access when sequential calls share a Node worker.
const FOUNDATION_ROOT = fileURLToPath(new URL('../..', import.meta.url));
let efcMutex: Promise<void> = Promise.resolve();
async function withEfcPostgres<T>(targetUrl: string, fn: () => Promise<T>): Promise<T> {
  let release!: () => void;
  const prev = efcMutex;
  efcMutex = new Promise<void>((r) => {
    release = r;
  });
  await prev;
  let server: Awaited<ReturnType<typeof ignite>> | undefined;
  const prevCwd = process.cwd();
  try {
    // Isolate EFC boot to server/postgres so it never discovers legacy server/src/api routes or Mongoose models.
    process.chdir(FOUNDATION_ROOT);
    try {
      server = await ignite({
        database: 'postgresql',
        databaseUrl: targetUrl,
        databasePool: { max: 2, idleTimeoutMs: 5000, connectionTimeoutMs: 3000, preparedStatements: { max: 20 } },
        cluster: false,
        tasks: false,
        cache: false,
        dashboard: false,
        websocket: false,
        autoSync: false,
        port: 0,
        logging: false,
        cors: false,
      });
    } finally {
      process.chdir(prevCwd);
    }
    return await fn();
  } finally {
    try {
      if (server) {
        await new Promise<void>((resolve, reject) => server!.close((e) => (e ? reject(e) : resolve())));
      }
    } finally {
      try {
        const client = getDbClient() as { end?: () => Promise<void> };
        if (typeof client?.end === 'function') await client.end();
      } catch {
        // Already closed or not initialized
      }
      release();
    }
  }
}

async function assertNoUnownedRows(lockClient: InstanceType<typeof Client>, sourceId: string): Promise<void> {
  const otherManifests = Number(
    (await lockClient.query(`SELECT count(*)::int AS n FROM importmanifests WHERE source <> $1`, [sourceId])).rows[0]?.n ?? 0,
  );
  if (otherManifests > 0) {
    throw new ImportError(
      'TARGET_OWNED_BY_OTHER_SOURCE',
      `Destination already contains import manifest(s) from another source; refusing to mix sources`,
    );
  }

  const directTables: { table: string; entity: LegacyEntityName; allowSeeded?: boolean }[] = [
    { table: 'users', entity: 'User' },
    { table: 'roles', entity: 'Role' },
    { table: 'sessions', entity: 'Session' },
    { table: 'places', entity: 'VisitingPlace', allowSeeded: true },
    { table: 'waypoints', entity: 'VisitingRoutes', allowSeeded: true },
    { table: 'quizes', entity: 'Quiz', allowSeeded: true },
    { table: 'progresses', entity: 'UserProgress' },
    { table: 'quizattempts', entity: 'QuizAttempt' },
    { table: 'wallets', entity: 'ArPoints' },
  ];

  for (const spec of directTables) {
    const mapCol = ENTITY_MAP_COLUMN[spec.entity];
    const seedFilter = spec.allowSeeded ? `AND t.seed_key IS NULL` : '';
    const n = Number(
      (
        await lockClient.query(
          `SELECT count(*)::int AS n FROM "${spec.table}" t
           WHERE NOT EXISTS (
             SELECT 1 FROM legacymaps m WHERE m.source = $1 AND m.entity = $2 AND m."${mapCol}" = t.id
           ) ${seedFilter}`,
          [sourceId, spec.entity],
        )
      ).rows[0]?.n ?? 0,
    );
    if (n > 0) {
      throw new ImportError(
        'TARGET_NOT_EMPTY_UNOWNED',
        `Destination table "${spec.table}" contains ${n} unowned row(s) not mapped to source "${sourceId}"`,
        { table: spec.table, unownedCount: n },
      );
    }
  }
}

/**
 * Applies a promotable ConversionPlan to an explicitly owned PostgreSQL target
 * using EFC defineTable models and EFC transaction(), persisting LegacyMap rows
 * atomically with each target row and enforcing reconciliation before promotion.
 */
export async function applyConversionPlan(
  targetUrl: string,
  plan: ConversionPlan,
  options: ApplyOptions = {},
): Promise<ApplyResult> {
  if (!plan.promotable) {
    throw new ImportError(
      'NON_PROMOTABLE_PLAN',
      `Refusing to apply conversion plan with ${plan.anomalies.filter((a) => a.severity === 'blocking').length} blocking anomaly(ies)`,
    );
  }

  const ownerId = options.ownerId ?? randomUUID();
  const leaseMs = options.leaseMs ?? 60_000;
  const { url, schema, database, lockClient } = await verifyOwnedTarget(targetUrl);
  const lockKey = `aradhana_pg_import:${schema}:${plan.sourceId}`;

  try {
    // 1. Acquire non-blocking advisory lock BEFORE touching EFC singleton or writing any rows.
    const lockRes = await lockClient.query(`SELECT pg_try_advisory_lock(hashtext($1)) AS acquired`, [lockKey]);
    if (lockRes.rows[0]?.acquired !== true) {
      throw new ImportError(
        'CONCURRENT_IMPORT_ACTIVE',
        `Another import is actively running for source "${plan.sourceId}" on schema "${schema}"`,
      );
    }

    // 2. Reject unowned/foreign pre-existing data before writing.
    await assertNoUnownedRows(lockClient, plan.sourceId);

    // 3. Check existing manifests for this source to enforce idempotency, changed-source refusal, and lease protection.
    const existingManifests = (
      await lockClient.query(
        `SELECT id, snapshot_digest, status, provenance FROM importmanifests WHERE source = $1 ORDER BY "createdAt" DESC`,
        [plan.sourceId],
      )
    ).rows;

    let resumeManifestId: string | null = null;
    let resumeProvenance: Record<string, unknown> = {};
    let mode: ApplyResult['mode'] = 'applied';

    if (existingManifests.length > 0) {
      const latest = existingManifests[0]!;
      const existingDigest = String(latest.snapshot_digest);
      const existingStatus = String(latest.status);
      const existingProv = (latest.provenance as Record<string, unknown>) ?? {};

      if (existingDigest !== plan.snapshotDigest) {
        throw new ImportError(
          'SOURCE_SNAPSHOT_CHANGED',
          `Refusing to reuse destination for source "${plan.sourceId}": snapshot digest changed (${existingDigest} -> ${plan.snapshotDigest})`,
        );
      }

      if (existingStatus === 'reconciled') {
        const afterDigest = options.verifySourceAfter ? await options.verifySourceAfter() : undefined;
        const reconciliation = await reconcileTarget(url.href, plan, String(latest.id), afterDigest);
        if (!reconciliation.passed) {
          throw new ImportError(
            'EXISTING_TARGET_DIVERGED',
            `Previously reconciled destination for "${plan.sourceId}" no longer matches snapshot`,
            { discrepancies: reconciliation.discrepancies },
          );
        }
        return {
          mode: 'idempotent_reuse',
          manifestId: String(latest.id),
          ownerId,
          targetDatabase: database,
          targetSchema: schema,
          reconciliation,
        };
      }

      if (existingStatus === 'staged' || existingStatus === 'validated') {
        const leaseExp = typeof existingProv.leaseExpiresAt === 'string' ? Date.parse(existingProv.leaseExpiresAt) : 0;
        const existingOwner = typeof existingProv.ownerId === 'string' ? existingProv.ownerId : '';
        if (Number.isFinite(leaseExp) && leaseExp > Date.now() && existingOwner && existingOwner !== ownerId) {
          throw new ImportError(
            'ACTIVE_IMPORT_LEASE',
            `Refusing to steal unexpired import lease held by owner "${existingOwner}" until ${existingProv.leaseExpiresAt}`,
          );
        }
      }

      resumeManifestId = String(latest.id);
      resumeProvenance = existingProv;
      mode = 'resumed';
    }

    // 4. Execute durable EFC defineTable + transaction() apply.
    return await withEfcPostgres(url.href, async () => {
      const nowIso = new Date().toISOString();
      const leaseExpiresAt = new Date(Date.now() + leaseMs).toISOString();

      let manifestId: string;
      let baseProvenance: Record<string, unknown>;

      if (resumeManifestId) {
        manifestId = resumeManifestId;
        baseProvenance = {
          ...resumeProvenance,
          phase: 'importing',
          ownerId,
          targetDatabase: database,
          targetSchema: schema,
          leaseExpiresAt,
          resumedAt: nowIso,
          resumeCount: Number(resumeProvenance.resumeCount ?? 0) + 1,
        };
        await ImportManifest.update({
          where: { id: manifestId },
          data: { status: 'staged', provenance: baseProvenance },
        });
      } else {
        baseProvenance = {
          phase: 'prepared',
          ownerId,
          targetDatabase: database,
          targetSchema: schema,
          leaseExpiresAt,
          startedAt: nowIso,
          sourceId: plan.sourceId,
          snapshotDigest: plan.snapshotDigest,
        };
        const created = await ImportManifest.create({
          data: {
            source: plan.sourceId,
            snapshot_digest: plan.snapshotDigest,
            captured_at: new Date(plan.capturedAt),
            status: 'staged',
            counts: plan.expectedCounts,
            provenance: baseProvenance,
          },
        });
        manifestId = created.id;
        baseProvenance = { ...baseProvenance, phase: 'importing' };
        await ImportManifest.update({
          where: { id: manifestId },
          data: { provenance: baseProvenance },
        });
      }

      // Load existing LegacyMap rows for resume/idempotency verification.
      const existingMaps = await LegacyMap.findMany({ where: { source: plan.sourceId } });
      const resolvedId = new Map<string, string>();
      const existingHash = new Map<string, string>();

      for (const m of existingMaps) {
        const entity = m.entity as LegacyEntityName;
        const col = ENTITY_MAP_COLUMN[entity];
        const targetId = m[col];
        if (typeof targetId === 'string') {
          const key = `${entity}:${m.legacy_id}`;
          resolvedId.set(key, targetId);
          const prov = m.provenance as Record<string, unknown> | undefined;
          if (typeof prov?.recordHash === 'string') existingHash.set(key, prov.recordHash);
        }
      }

      const requireMapped = (entity: LegacyEntityName, legacyId: string): string => {
        const id = resolvedId.get(`${entity}:${legacyId}`);
        if (!id) throw new ImportError('MISSING_DEPENDENCY_MAP', `Missing mapped UUID for (${entity}, ${legacyId})`);
        return id;
      };

      const checkOrSkipExisting = (entity: LegacyEntityName, legacyId: string, sourceHash: string): string | null => {
        const key = `${entity}:${legacyId}`;
        const existing = resolvedId.get(key);
        if (!existing) return null;
        const prevHash = existingHash.get(key);
        if (prevHash && prevHash !== sourceHash) {
          throw new ImportError(
            'EXISTING_MAP_DIVERGENCE',
            `Existing mapped record (${entity}, ${legacyId}) hash diverged (${prevHash} !== ${sourceHash})`,
          );
        }
        return existing;
      };

      const recordMap = async (
        entity: LegacyEntityName,
        legacyId: string,
        targetId: string,
        sourceHash: string,
      ): Promise<void> => {
        const col = ENTITY_MAP_COLUMN[entity];
        await LegacyMap.create({
          data: {
            manifest: manifestId,
            source: plan.sourceId,
            entity,
            legacy_id: legacyId,
            [col]: targetId,
            provenance: { snapshotDigest: plan.snapshotDigest, recordHash: sourceHash, entity, legacyId },
          } as Parameters<typeof LegacyMap.create>[0]['data'],
        });
        resolvedId.set(`${entity}:${legacyId}`, targetId);
        existingHash.set(`${entity}:${legacyId}`, sourceHash);
      };

      let currentStep = 'init';
      try {
        // Step 1: Roles
        currentStep = 'roles';
        await transaction(async () => {
          for (let i = 0; i < plan.roles.length; i++) {
            const role = plan.roles[i]!;
            if (checkOrSkipExisting('Role', role.legacyId, role.sourceHash)) continue;
            const created = await Role.create({
              data: { name: role.name, description: role.description, permissions: role.permissions },
            });
            await recordMap('Role', role.legacyId, created.id, role.sourceHash);
            if (options.injectFailureAt === 'roles:mid' && i === 0) {
              throw new ImportError('INJECTED_FAILURE', 'Injected failure mid-roles transaction');
            }
          }
          if (options.injectFailureAt === 'roles:mid' && plan.roles.length === 0) {
            throw new ImportError('INJECTED_FAILURE', 'Injected failure mid-roles transaction');
          }
        });

        // Step 2: Users
        currentStep = 'users';
        await transaction(async () => {
          for (const u of plan.users) {
            if (checkOrSkipExisting('User', u.legacyId, u.sourceHash)) continue;
            const created = await User.create({
              data: omitNulls({
                name: u.name,
                email: u.email,
                password: u.password,
                role: u.role,
                avatar: u.avatar,
                isVerified: u.isVerified,
                isActive: u.isActive,
                verifyToken: u.verifyToken,
                resetToken: u.resetToken,
                resetTokenExpiry: u.resetTokenExpiry ? new Date(u.resetTokenExpiry) : undefined,
                refreshToken: u.refreshToken,
                refreshTokenExpiry: u.refreshTokenExpiry ? new Date(u.refreshTokenExpiry) : undefined,
                createdAt: u.createdAt ? new Date(u.createdAt) : undefined,
                updatedAt: u.updatedAt ? new Date(u.updatedAt) : undefined,
              }) as Parameters<typeof User.create>[0]['data'],
            });
            await recordMap('User', u.legacyId, created.id, u.sourceHash);
            if (u.createdAt || u.updatedAt) await UserClock.update({ where: { id: created.id }, data: {
              ...(u.createdAt ? { createdAt: new Date(u.createdAt) } : {}),
              ...(u.updatedAt ? { updatedAt: new Date(u.updatedAt) } : {}),
            } });
          }
        });

        // Step 3: Admins
        currentStep = 'admins';
        await transaction(async () => {
          for (const a of plan.admins) {
            if (checkOrSkipExisting('Admin', a.legacyId, a.sourceHash)) continue;
            const created = await Admin.create({
              data: omitNulls({
                name: a.name,
                email: a.email,
                password: a.password,
                role: a.role,
                permissions: a.permissions,
                isActive: a.isActive,
                resetToken: a.resetToken,
                resetTokenExpiry: a.resetTokenExpiry ? new Date(a.resetTokenExpiry) : undefined,
                refreshToken: a.refreshToken,
                refreshTokenExpiry: a.refreshTokenExpiry ? new Date(a.refreshTokenExpiry) : undefined,
                createdAt: a.createdAt ? new Date(a.createdAt) : undefined,
                updatedAt: a.updatedAt ? new Date(a.updatedAt) : undefined,
              }) as Parameters<typeof Admin.create>[0]['data'],
            });
            await recordMap('Admin', a.legacyId, created.id, a.sourceHash);
            if (a.createdAt || a.updatedAt) await AdminClock.update({ where: { id: created.id }, data: {
              ...(a.createdAt ? { createdAt: new Date(a.createdAt) } : {}),
              ...(a.updatedAt ? { updatedAt: new Date(a.updatedAt) } : {}),
            } });
          }
        });

        // Step 4: Sessions
        currentStep = 'sessions';
        await transaction(async () => {
          for (const s of plan.sessions) {
            if (checkOrSkipExisting('Session', s.legacyId, s.sourceHash)) continue;
            const ownerUuid =
              s.ownerKind === 'user' ? requireMapped('User', s.ownerLegacyId) : requireMapped('Admin', s.ownerLegacyId);
            const created = await Session.create({
              data: {
                ...(s.ownerKind === 'user' ? { user: ownerUuid } : { admin: ownerUuid }),
                token: s.token,
                ip: s.ip,
                userAgent: s.userAgent,
                expiresAt: new Date(s.expiresAt),
                isActive: s.isActive,
              },
            });
            await recordMap('Session', s.legacyId, created.id, s.sourceHash);
          }
        });

        // Step 5: Places
        currentStep = 'places';
        await transaction(async () => {
          for (const p of plan.places) {
            if (checkOrSkipExisting('VisitingPlace', p.legacyId, p.sourceHash)) continue;
            const created = await Place.create({
              data: omitNulls({
                name: p.name,
                description: p.description,
                lat: p.lat,
                long: p.long,
                badge: p.badge,
                visit_threshold_meters: p.visit_threshold_meters,
                visitor_count: p.visitor_count,
              }) as Parameters<typeof Place.create>[0]['data'],
            });
            await recordMap('VisitingPlace', p.legacyId, created.id, p.sourceHash);
          }
        });
        if (options.injectFailureAt === 'places:after') {
          throw new ImportError('INJECTED_FAILURE', 'Injected failure after places commit');
        }

        // Step 6: Waypoints
        currentStep = 'waypoints';
        await transaction(async () => {
          for (const w of plan.waypoints) {
            if (checkOrSkipExisting('VisitingRoutes', w.legacyId, w.sourceHash)) continue;
            const placeUuid = requireMapped('VisitingPlace', w.placeLegacyId);
            const created = await Waypoint.create({
              data: omitNulls({
                place: placeUuid,
                name: w.name,
                description: w.description,
                type: w.type,
                lat: w.lat,
                long: w.long,
                index: w.index,
                media: w.media,
                video: w.video,
                model3d: w.model3d,
              }) as Parameters<typeof Waypoint.create>[0]['data'],
            });
            await recordMap('VisitingRoutes', w.legacyId, created.id, w.sourceHash);
          }
        });

        // Step 7: Quizzes + Questions + Options (deferred FK validates at commit)
        currentStep = 'quizzes';
        await transaction(async () => {
          for (const q of plan.quizzes) {
            if (checkOrSkipExisting('Quiz', q.legacyId, q.sourceHash)) continue;
            const placeUuid = requireMapped('VisitingPlace', q.placeLegacyId);
            const createdQuiz = await Quiz.create({ data: { place: placeUuid } });
            await recordMap('Quiz', q.legacyId, createdQuiz.id, q.sourceHash);
            for (const qq of q.questions) {
              const createdQ = await Question.create({
                data: {
                  quiz: createdQuiz.id,
                  index: qq.index,
                  question: qq.question,
                  correct_index: qq.correct_index,
                },
              });
              for (let optIdx = 0; optIdx < qq.options.length; optIdx++) {
                await Option.create({
                  data: { question: createdQ.id, index: optIdx, label: qq.options[optIdx]! },
                });
              }
            }
          }
        });

        // Step 8: Progresses + ProgressSteps
        currentStep = 'progresses';
        await transaction(async () => {
          for (const prog of plan.progresses) {
            if (checkOrSkipExisting('UserProgress', prog.legacyId, prog.sourceHash)) continue;
            const userUuid = requireMapped('User', prog.userLegacyId);
            const placeUuid = requireMapped('VisitingPlace', prog.placeLegacyId);
            const createdProg = await Progress.create({ data: { user: userUuid, place: placeUuid } });
            await recordMap('UserProgress', prog.legacyId, createdProg.id, prog.sourceHash);
            for (const step of prog.steps) {
              const wpUuid = requireMapped('VisitingRoutes', step.waypointLegacyId);
              await ProgressStep.create({
                data: {
                  progress: createdProg.id,
                  place: placeUuid,
                  waypoint: wpUuid,
                  index: step.index,
                  visited: step.visited,
                },
              });
            }
          }
        });

        // Step 9: Visits
        currentStep = 'visits';
        const visitUuidByKey = new Map<string, string>();
        await transaction(async () => {
          for (const v of plan.visits) {
            const userUuid = requireMapped('User', v.userLegacyId);
            const wpUuid = requireMapped('VisitingRoutes', v.waypointLegacyId);
            const existing = await Visit.findFirst({ where: { user: userUuid, waypoint: wpUuid } });
            if (existing) {
              visitUuidByKey.set(`${v.userLegacyId}:${v.waypointLegacyId}`, existing.id);
              continue;
            }
            const created = await Visit.create({
              data: {
                user: userUuid,
                waypoint: wpUuid,
                waypoint_type: v.waypoint_type,
                visited_at: new Date(v.visited_at),
              },
            });
            visitUuidByKey.set(`${v.userLegacyId}:${v.waypointLegacyId}`, created.id);
          }
        });

        // Step 10: QuizAttempts
        currentStep = 'quizAttempts';
        await transaction(async () => {
          for (const att of plan.quizAttempts) {
            if (checkOrSkipExisting('QuizAttempt', att.legacyId, att.sourceHash)) continue;
            const userUuid = requireMapped('User', att.userLegacyId);
            const quizUuid = requireMapped('Quiz', att.quizLegacyId);
            const created = await QuizAttempt.create({
              data: {
                user: userUuid,
                quiz: quizUuid,
                answers: att.answers,
                snapshot: att.snapshot,
                correct_count: att.correct_count,
                points: att.points,
              },
            });
            await recordMap('QuizAttempt', att.legacyId, created.id, att.sourceHash);
          }
        });

        // Step 11: Wallets
        currentStep = 'wallets';
        await transaction(async () => {
          for (const w of plan.wallets) {
            if (checkOrSkipExisting('ArPoints', w.legacyId, w.sourceHash)) continue;
            const userUuid = requireMapped('User', w.userLegacyId);
            const created = await Wallet.create({ data: { user: userUuid, total: w.total } });
            await recordMap('ArPoints', w.legacyId, created.id, w.sourceHash);
          }
        });

        // Step 12: Redemptions + RewardEvents (single atomic ledger transaction)
        currentStep = 'ledger';
        await transaction(async () => {
          const redemptionUuidByKey = new Map<string, string>();
          for (const r of plan.redemptions) {
            const userUuid = requireMapped('User', r.userLegacyId);
            const existing = await Redemption.findFirst({ where: { user: userUuid, request_key: r.request_key } });
            if (existing) {
              if (existing.cost !== r.cost || existing.catalog_id !== r.catalog_id || existing.label !== r.label) {
                throw new ImportError('REDEMPTION_DIVERGENCE', `Existing redemption (${r.userLegacyId}, ${r.request_key}) diverged`);
              }
              redemptionUuidByKey.set(`${r.userLegacyId}:${r.request_key}`, existing.id);
              continue;
            }
            const created = await Redemption.create({
              data: {
                user: userUuid,
                request_key: r.request_key,
                catalog_id: r.catalog_id,
                label: r.label,
                cost: r.cost,
                redeemed_at: new Date(r.redeemed_at),
              },
            });
            redemptionUuidByKey.set(`${r.userLegacyId}:${r.request_key}`, created.id);
          }

          for (let i = 0; i < plan.rewardEvents.length; i++) {
            const ev = plan.rewardEvents[i]!;
            const userUuid = requireMapped('User', ev.userLegacyId);
            const existing = await RewardEvent.findFirst({ where: { user: userUuid, event_key: ev.event_key } });
            if (existing) {
              if (existing.points !== ev.points || existing.kind !== ev.kind || existing.label !== ev.label) {
                throw new ImportError('REWARD_EVENT_DIVERGENCE', `Existing reward event (${ev.userLegacyId}, ${ev.event_key}) diverged`);
              }
              continue;
            }
            let targetField: Record<string, string>;
            if (ev.kind === 'milestone' || ev.kind === 'side_quest') {
              const vUuid = visitUuidByKey.get(`${ev.userLegacyId}:${ev.targetLegacyId}`);
              if (!vUuid) throw new ImportError('MISSING_VISIT_FOR_AWARD', `Missing Visit for (${ev.userLegacyId}, ${ev.targetLegacyId})`);
              targetField = { visit: vUuid };
            } else if (ev.kind === 'quiz') {
              targetField = { attempt: requireMapped('QuizAttempt', ev.targetLegacyId) };
            } else if (ev.kind === 'place_complete') {
              targetField = { place: requireMapped('VisitingPlace', ev.targetLegacyId) };
            } else {
              const rUuid = redemptionUuidByKey.get(`${ev.userLegacyId}:${ev.targetLegacyId}`);
              if (!rUuid) throw new ImportError('MISSING_REDEMPTION_FOR_EVENT', `Missing Redemption for (${ev.userLegacyId}, ${ev.targetLegacyId})`);
              targetField = { redemption: rUuid };
            }
            await RewardEvent.create({
              data: {
                user: userUuid,
                event_key: ev.event_key,
                kind: ev.kind,
                ...targetField,
                label: ev.label,
                points: ev.points,
                earned_at: new Date(ev.earned_at),
              } as Parameters<typeof RewardEvent.create>[0]['data'],
            });
            if (options.injectFailureAt === 'ledger:mid' && i === Math.floor(plan.rewardEvents.length / 2)) {
              throw new ImportError('INJECTED_FAILURE', 'Injected failure mid-ledger transaction');
            }
          }
          if (options.injectFailureAt === 'ledger:mid' && plan.rewardEvents.length === 0) {
            throw new ImportError('INJECTED_FAILURE', 'Injected failure mid-ledger transaction');
          }
        });

        // Step 13: SourceArchives + MilestoneObservations
        currentStep = 'archives';
        await transaction(async () => {
          for (const arch of plan.archives) {
            const existing = await SourceArchive.findFirst({
              where: {
                manifest: manifestId,
                entity: arch.entity,
                source_record: arch.source_record,
                section: arch.section,
                ordinal: arch.ordinal,
              },
            });
            if (existing) continue;
            await SourceArchive.create({
              data: {
                manifest: manifestId,
                source: plan.sourceId,
                entity: arch.entity,
                source_record: arch.source_record,
                section: arch.section,
                ordinal: arch.ordinal,
                payload: arch.payload,
                provenance: arch.provenance,
              },
            });
          }

          for (const obs of plan.milestoneObservations) {
            const existing = await MilestoneObservation.findFirst({
              where: { manifest: manifestId, source_record: obs.source_record, ordinal: obs.ordinal },
            });
            if (existing) continue;
            const userUuid = requireMapped('User', obs.userLegacyId);
            await MilestoneObservation.create({
              data: {
                manifest: manifestId,
                source: plan.sourceId,
                source_record: obs.source_record,
                ordinal: obs.ordinal,
                user: userUuid,
                name: obs.name,
                earned_at: obs.earned_at,
                provenance: obs.provenance,
              },
            });
          }
        });

        // Step 14: Mandatory reconciliation gate before marking verified/reconciled.
        currentStep = 'reconcile';
        await ImportManifest.update({
          where: { id: manifestId },
          data: { status: 'validated', provenance: { ...baseProvenance, phase: 'reconciling' } },
        });
        if (options.injectFailureAt === 'reconcile:before') {
          throw new ImportError('INJECTED_FAILURE', 'Injected failure before reconciliation');
        }

        const afterDigest = options.verifySourceAfter ? await options.verifySourceAfter() : undefined;
        const reconciliation = await reconcileTarget(url.href, plan, manifestId, afterDigest);
        if (!reconciliation.passed) {
          const summary = reconciliation.discrepancies.map((d) => `${d.check}: ${d.message}`).join('; ');
          throw new ImportError(
            'RECONCILIATION_FAILED',
            `Reconciliation failed with ${reconciliation.discrepancies.length} discrepancy(ies): ${summary}`,
            { discrepancies: reconciliation.discrepancies },
          );
        }

        await ImportManifest.update({
          where: { id: manifestId },
          data: {
            status: 'reconciled',
            counts: reconciliation.entityCounts,
            provenance: {
              ...baseProvenance,
              phase: 'verified',
              verifiedAt: new Date().toISOString(),
              leaseExpiresAt: new Date().toISOString(),
              globalFinancials: {
                earned: reconciliation.financials.globalEarned,
                redeemed: reconciliation.financials.globalRedeemed,
                balance: reconciliation.financials.globalBalance,
              },
            },
          },
        });

        return {
          mode,
          manifestId,
          ownerId,
          targetDatabase: database,
          targetSchema: schema,
          reconciliation,
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const code = err instanceof ImportError ? err.code : 'IMPORT_STEP_FAILED';
        await ImportManifest.update({
          where: { id: manifestId },
          data: {
            status: 'failed',
            provenance: {
              ...baseProvenance,
              phase: 'failed',
              failedStep: currentStep,
              failureCode: code,
              failureMessage: message,
              failedAt: new Date().toISOString(),
              leaseExpiresAt: new Date().toISOString(),
            },
          },
        }).catch(() => {});
        throw err;
      }
    });
  } finally {
    await lockClient.query(`SELECT pg_advisory_unlock(hashtext($1))`, [lockKey]).catch(() => {});
    await lockClient.end().catch(() => {});
  }
}

/**
 * Removes ONLY destination rows owned by a recorded import manifest for `sourceId`.
 * Never drops databases, never touches source databases, and never removes
 * non-import-owned rows (such as seeded content or rows from another source).
 */
export async function cleanupImportOwnedRows(
  targetUrl: string,
  sourceId: string,
  plan?: ConversionPlan,
): Promise<{ deletedManifests: number; deletedMappings: number }> {
  const { schema, lockClient } = await verifyOwnedTarget(targetUrl);
  const lockKey = `aradhana_pg_import:${schema}:${sourceId}`;

  try {
    const lockRes = await lockClient.query(`SELECT pg_try_advisory_lock(hashtext($1)) AS acquired`, [lockKey]);
    if (lockRes.rows[0]?.acquired !== true) {
      throw new ImportError('CONCURRENT_IMPORT_ACTIVE', 'Cannot clean up while an import lock is active');
    }

    const manifests = (await lockClient.query(`SELECT id,snapshot_digest FROM importmanifests WHERE source = $1`, [sourceId])).rows;
    if (manifests.length === 0) {
      throw new ImportError('NO_OWNED_MANIFEST', `Refusing cleanup: no ImportManifest owned by source "${sourceId}" exists`);
    }
    const manifestIds = manifests.map((m) => String(m.id));
    if (!plan || plan.sourceId !== sourceId || !plan.promotable || manifests.length !== 1 || manifests[0]!.snapshot_digest !== plan.snapshotDigest) {
      throw new ImportError('CLEANUP_REQUIRES_SNAPSHOT', 'Cleanup requires the original immutable conversion plan and one matching manifest');
    }

    await lockClient.query('BEGIN');
    try {
      // Freeze all destination mutation while checking the original projection.
      // A schema marker/user mapping does not establish ownership of later
      // activity. Any divergence refuses the entire cleanup before a deletion.
      await lockClient.query(`LOCK TABLE users,admins,sessions,roles,places,waypoints,quizes,questions,options,progresses,progresssteps,visits,quizattempts,wallets,redemptions,rewardevents,legacymaps,sourcearchives,milestoneobservations,importmanifests IN SHARE ROW EXCLUSIVE MODE`);
      const reconciliation = await reconcileTarget(targetUrl, plan, manifestIds[0]!);
      if (!reconciliation.passed) {
        throw new ImportError('CLEANUP_TARGET_DIVERGED', 'Refusing cleanup: destination differs from the immutable import; preserve later or changed activity');
      }
      const maps = (
        await lockClient.query(
          `SELECT entity, "user", admin, session, role, place, waypoint, quiz, progress, attempt, wallet
           FROM legacymaps WHERE source = $1`,
          [sourceId],
        )
      ).rows;

      const byEntity = (entity: LegacyEntityName, col: string) =>
        maps.filter((m) => m.entity === entity && typeof m[col] === 'string').map((m) => String(m[col]));

      const userIds = byEntity('User', 'user');
      const adminIds = byEntity('Admin', 'admin');
      const sessionIds = byEntity('Session', 'session');
      const roleIds = byEntity('Role', 'role');
      const placeIds = byEntity('VisitingPlace', 'place');
      const waypointIds = byEntity('VisitingRoutes', 'waypoint');
      const quizIds = byEntity('Quiz', 'quiz');
      const progressIds = byEntity('UserProgress', 'progress');
      const attemptIds = byEntity('QuizAttempt', 'attempt');
      const walletIds = byEntity('ArPoints', 'wallet');

      await lockClient.query(`DELETE FROM milestoneobservations WHERE manifest = ANY($1::uuid[])`, [manifestIds]);
      await lockClient.query(`DELETE FROM sourcearchives WHERE manifest = ANY($1::uuid[])`, [manifestIds]);
      await lockClient.query(`DELETE FROM legacymaps WHERE source = $1`, [sourceId]);

      if (userIds.length) {
        await lockClient.query(`DELETE FROM rewardevents WHERE "user" = ANY($1::uuid[])`, [userIds]);
        await lockClient.query(`DELETE FROM redemptions WHERE "user" = ANY($1::uuid[])`, [userIds]);
        await lockClient.query(`DELETE FROM visits WHERE "user" = ANY($1::uuid[])`, [userIds]);
      }
      if (walletIds.length) await lockClient.query(`DELETE FROM wallets WHERE id = ANY($1::uuid[])`, [walletIds]);
      if (attemptIds.length) await lockClient.query(`DELETE FROM quizattempts WHERE id = ANY($1::uuid[])`, [attemptIds]);
      if (progressIds.length) {
        await lockClient.query(`DELETE FROM progresssteps WHERE progress = ANY($1::uuid[])`, [progressIds]);
        await lockClient.query(`DELETE FROM progresses WHERE id = ANY($1::uuid[])`, [progressIds]);
      }
      if (quizIds.length) {
        await lockClient.query(`DELETE FROM options WHERE question IN (SELECT id FROM questions WHERE quiz = ANY($1::uuid[]))`, [quizIds]);
        await lockClient.query(`DELETE FROM questions WHERE quiz = ANY($1::uuid[])`, [quizIds]);
        await lockClient.query(`DELETE FROM quizes WHERE id = ANY($1::uuid[])`, [quizIds]);
      }
      if (waypointIds.length) await lockClient.query(`DELETE FROM waypoints WHERE id = ANY($1::uuid[])`, [waypointIds]);
      if (placeIds.length) await lockClient.query(`DELETE FROM places WHERE id = ANY($1::uuid[])`, [placeIds]);
      if (sessionIds.length) await lockClient.query(`DELETE FROM sessions WHERE id = ANY($1::uuid[])`, [sessionIds]);
      if (adminIds.length) await lockClient.query(`DELETE FROM admins WHERE id = ANY($1::uuid[])`, [adminIds]);
      if (userIds.length) await lockClient.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [userIds]);
      if (roleIds.length) await lockClient.query(`DELETE FROM roles WHERE id = ANY($1::uuid[])`, [roleIds]);

      await lockClient.query(`DELETE FROM importmanifests WHERE id = ANY($1::uuid[])`, [manifestIds]);
      await lockClient.query('COMMIT');
      return { deletedManifests: manifestIds.length, deletedMappings: maps.length };
    } catch (err) {
      await lockClient.query('ROLLBACK').catch(() => {});
      throw err;
    }
  } finally {
    await lockClient.query(`SELECT pg_advisory_unlock(hashtext($1))`, [lockKey]).catch(() => {});
    await lockClient.end().catch(() => {});
  }
}
