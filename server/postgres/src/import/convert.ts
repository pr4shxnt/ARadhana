import { canonicalJson, sha256, type SourceRecord, type SourceSnapshot } from './source.js';
import { KNOWN_SOURCE_FIELDS } from './inventory.js';

export type LegacyEntityName =
  | 'User'
  | 'Admin'
  | 'Session'
  | 'Role'
  | 'VisitingPlace'
  | 'VisitingRoutes'
  | 'Quiz'
  | 'UserProgress'
  | 'QuizAttempt'
  | 'ArPoints';

export interface ConversionAnomaly {
  code: string;
  severity: 'blocking' | 'warning';
  entity: string;
  legacyId: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface ConvertedUser {
  legacyId: string;
  sourceHash: string;
  name: string;
  email: string;
  password: string;
  role: string;
  avatar: string | null;
  isVerified: boolean;
  isActive: boolean;
  verifyToken: string | null;
  resetToken: string | null;
  resetTokenExpiry: string | null;
  refreshToken: string | null;
  refreshTokenExpiry: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface ConvertedAdmin {
  legacyId: string;
  sourceHash: string;
  name: string;
  email: string;
  password: string;
  role: string;
  permissions: string[];
  isActive: boolean;
  resetToken: string | null;
  resetTokenExpiry: string | null;
  refreshToken: string | null;
  refreshTokenExpiry: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface ConvertedRole {
  legacyId: string;
  sourceHash: string;
  name: string;
  description: string;
  permissions: string[];
}

export interface ConvertedSession {
  legacyId: string;
  sourceHash: string;
  ownerKind: 'user' | 'admin';
  ownerLegacyId: string;
  token: string;
  ip: string;
  userAgent: string;
  expiresAt: string;
  isActive: boolean;
}

export interface ConvertedPlace {
  legacyId: string;
  sourceHash: string;
  name: string;
  description: string;
  lat: number;
  long: number;
  badge: string | null;
  visit_threshold_meters: number;
  visitor_count: number;
}

export interface ConvertedWaypoint {
  legacyId: string;
  sourceHash: string;
  placeLegacyId: string;
  name: string;
  description: string;
  type: 'milestone' | 'node' | 'start' | 'end' | 'side_quest';
  lat: number;
  long: number;
  index: number;
  media: string | null;
  video: string | null;
  model3d: string | null;
}

export interface ConvertedQuiz {
  legacyId: string;
  sourceHash: string;
  placeLegacyId: string;
  questions: { index: number; question: string; options: string[]; correct_index: number }[];
}

export interface ConvertedProgress {
  legacyId: string;
  sourceHash: string;
  userLegacyId: string;
  placeLegacyId: string;
  steps: { waypointLegacyId: string; index: number; visited: boolean }[];
}

export interface ConvertedVisit {
  userLegacyId: string;
  waypointLegacyId: string;
  waypoint_type: 'milestone' | 'node' | 'start' | 'end' | 'side_quest';
  visited_at: string;
}

export interface ConvertedQuizAttempt {
  legacyId: string;
  sourceHash: string;
  userLegacyId: string;
  quizLegacyId: string;
  answers: number[];
  snapshot: { question: string; options: string[]; correct_index: number }[];
  correct_count: number;
  points: number;
}

export interface ConvertedWallet {
  legacyId: string;
  sourceHash: string;
  userLegacyId: string;
  total: number;
}

export interface ConvertedRedemption {
  userLegacyId: string;
  request_key: string;
  catalog_id: string;
  label: string;
  cost: number;
  redeemed_at: string;
}

export interface ConvertedRewardEvent {
  userLegacyId: string;
  event_key: string;
  kind: 'quiz' | 'side_quest' | 'milestone' | 'place_complete' | 'redeem';
  targetLegacyId: string;
  label: string;
  points: number;
  earned_at: string;
}

export interface ConvertedArchive {
  entity: string;
  source_record: string;
  section: 'record' | 'ledger_entry' | 'progress_step' | 'quiz_question' | 'quiz_answer';
  ordinal: number;
  payload: Record<string, unknown>;
  provenance: Record<string, unknown>;
}

export interface ConvertedMilestoneObservation {
  source_record: string;
  ordinal: number;
  userLegacyId: string;
  name: string;
  earned_at: string;
  provenance: Record<string, unknown>;
}

export interface ConversionPlan {
  sourceId: string;
  snapshotDigest: string;
  capturedAt: string;
  promotable: boolean;
  anomalies: ConversionAnomaly[];
  users: ConvertedUser[];
  admins: ConvertedAdmin[];
  roles: ConvertedRole[];
  sessions: ConvertedSession[];
  places: ConvertedPlace[];
  waypoints: ConvertedWaypoint[];
  quizzes: ConvertedQuiz[];
  progresses: ConvertedProgress[];
  visits: ConvertedVisit[];
  quizAttempts: ConvertedQuizAttempt[];
  wallets: ConvertedWallet[];
  redemptions: ConvertedRedemption[];
  rewardEvents: ConvertedRewardEvent[];
  archives: ConvertedArchive[];
  milestoneObservations: ConvertedMilestoneObservation[];
  expectedCounts: Record<string, number>;
  expectedFinancials: {
    globalEarned: number;
    globalRedeemed: number;
    globalBalance: number;
    byUser: Record<string, { earned: number; redeemed: number; balance: number }>;
  };
}

const VALID_WAYPOINT_TYPES = new Set(['milestone', 'node', 'start', 'end', 'side_quest']);
const DECIMAL_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;

/** Strict whole-string coordinate parser: rejects whitespace-only, trailing junk, hex, NaN, Infinity, out-of-bounds. */
export function parseCoordinate(raw: unknown, min: number, max: number): { ok: true; value: number } | { ok: false; reason: string } {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return { ok: false, reason: 'Coordinate must be finite' };
    if (raw < min || raw > max) return { ok: false, reason: `Coordinate ${raw} out of bounds [${min}, ${max}]` };
    return { ok: true, value: raw };
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed || !DECIMAL_RE.test(trimmed)) {
      return { ok: false, reason: `Malformed coordinate string "${raw}"` };
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) return { ok: false, reason: `Non-finite coordinate "${raw}"` };
    if (parsed < min || parsed > max) return { ok: false, reason: `Coordinate ${parsed} out of bounds [${min}, ${max}]` };
    return { ok: true, value: parsed };
  }
  return { ok: false, reason: `Coordinate must be a finite number or decimal string, got ${typeof raw}` };
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function optionalString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function parseIsoDate(value: unknown): string | null {
  if (value instanceof Date && Number.isFinite(value.getTime())) return value.toISOString();
  if (typeof value === 'string' && value.trim().length > 0) {
    const d = new Date(value);
    if (Number.isFinite(d.getTime())) return d.toISOString();
  }
  return null;
}

function parseNonNegativeInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
}

function recordUnknownFields(
  collectionName: string,
  entity: string,
  record: SourceRecord,
  snapshotDigest: string,
  archives: ConvertedArchive[],
  anomalies: ConversionAnomaly[],
): void {
  const known = KNOWN_SOURCE_FIELDS[collectionName];
  if (!known) return;
  const extras: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record.data)) {
    if (!known.has(key)) extras[key] = value;
  }
  // Keep every source record in addition to its normalized projection. In
  // particular, non-account source timestamps remain verbatim in this archive
  // rather than being misrepresented as target row creation timestamps.
  archives.push({
      entity,
      source_record: record.id,
      section: 'record',
      ordinal: 0,
      payload: { record: record.data, ...(Object.keys(extras).length ? { unknownFields: extras } : {}) },
      provenance: { collection: collectionName, snapshotDigest, recordHash: record.hash, reason: 'complete_source_record' },
    });
  if (Object.keys(extras).length > 0) {
    anomalies.push({
      code: 'UNKNOWN_FIELDS_ARCHIVED',
      severity: 'warning',
      entity,
      legacyId: record.id,
      message: `Unknown field(s) preserved in archive: ${Object.keys(extras).sort().join(', ')}`,
    });
  }
}

export function convertSnapshot(snapshot: SourceSnapshot): ConversionPlan {
  const anomalies: ConversionAnomaly[] = [];
  const archives: ConvertedArchive[] = [];
  const milestoneObservations: ConvertedMilestoneObservation[] = [];

  const users: ConvertedUser[] = [];
  const admins: ConvertedAdmin[] = [];
  const roles: ConvertedRole[] = [];
  const sessions: ConvertedSession[] = [];
  const places: ConvertedPlace[] = [];
  const waypoints: ConvertedWaypoint[] = [];
  const quizzes: ConvertedQuiz[] = [];
  const progresses: ConvertedProgress[] = [];
  const visitsByKey = new Map<string, ConvertedVisit>();
  const quizAttempts: ConvertedQuizAttempt[] = [];
  const wallets: ConvertedWallet[] = [];
  const redemptions: ConvertedRedemption[] = [];
  const rewardEvents: ConvertedRewardEvent[] = [];

  // 0. Check for unknown collections (never silently discarded).
  for (const name of Object.keys(snapshot.collections).sort()) {
    if (!(name in KNOWN_SOURCE_FIELDS) && name !== '_baseline_owners') {
      const col = snapshot.collections[name]!;
      anomalies.push({
        code: 'UNKNOWN_COLLECTION',
        severity: 'blocking',
        entity: name,
        legacyId: '*',
        message: `Unknown source collection "${name}" (${col.count} record(s)) requires explicit mapping or archive disposition`,
      });
      for (const rec of col.records) {
        archives.push({
          entity: name,
          source_record: rec.id,
          section: 'record',
          ordinal: 0,
          payload: rec.data,
          provenance: { collection: name, snapshotDigest: snapshot.digest, recordHash: rec.hash, reason: 'unknown_collection' },
        });
      }
    }
  }

  // 1. Users
  const userIds = new Set<string>();
  const userEmails = new Set<string>();
  for (const rec of snapshot.collections.users?.records ?? []) {
    recordUnknownFields('users', 'User', rec, snapshot.digest, archives, anomalies);
    const d = rec.data;
    const name = nonEmptyString(d.name);
    const email = nonEmptyString(d.email);
    const password = nonEmptyString(d.password);
    const role = nonEmptyString(d.role) ?? 'user';
    if (!name || !email || !password) {
      anomalies.push({ code: 'INVALID_USER_RECORD', severity: 'blocking', entity: 'User', legacyId: rec.id, message: 'User requires non-empty name, email, and password' });
      continue;
    }
    if (userIds.has(rec.id) || userEmails.has(email)) {
      anomalies.push({ code: 'DUPLICATE_USER_IDENTITY', severity: 'blocking', entity: 'User', legacyId: rec.id, message: `Duplicate user ID or email "${email}"` });
      continue;
    }
    userIds.add(rec.id);
    userEmails.add(email);
    users.push({
      legacyId: rec.id,
      sourceHash: rec.hash,
      name,
      email,
      password,
      role,
      avatar: optionalString(d.avatar),
      isVerified: Boolean(d.isVerified ?? false),
      isActive: d.isActive === undefined ? true : Boolean(d.isActive),
      verifyToken: optionalString(d.verifyToken),
      resetToken: optionalString(d.resetToken),
      resetTokenExpiry: parseIsoDate(d.resetTokenExpiry),
      refreshToken: optionalString(d.refreshToken),
      refreshTokenExpiry: parseIsoDate(d.refreshTokenExpiry),
      createdAt: parseIsoDate(d.createdAt),
      updatedAt: parseIsoDate(d.updatedAt),
    });

    // Preserve name-only User.milestones[] strictly as MilestoneObservations (never join arbitrarily by name).
    if (Array.isArray(d.milestones)) {
      d.milestones.forEach((rawM, ordinal) => {
        const m = rawM as Record<string, unknown>;
        const mName = nonEmptyString(m?.name);
        const earnedAt = nonEmptyString(m?.earned_at) ?? parseIsoDate(m?.earned_at);
        if (!mName || !earnedAt) {
          anomalies.push({
            code: 'INVALID_MILESTONE_OBSERVATION',
            severity: 'blocking',
            entity: 'User',
            legacyId: rec.id,
            message: `User milestone[${ordinal}] requires non-empty name and earned_at`,
          });
          return;
        }
        milestoneObservations.push({
          source_record: rec.id,
          ordinal,
          userLegacyId: rec.id,
          name: mName,
          earned_at: earnedAt,
          provenance: { collection: 'users', snapshotDigest: snapshot.digest, recordHash: rec.hash, field: 'milestones', ordinal },
        });
      });
    }
  }

  // 2. Admins (separate identity scope; same email as a User is explicitly allowed under SEPARATE policy)
  const adminIds = new Set<string>();
  const adminEmails = new Set<string>();
  for (const rec of snapshot.collections.admins?.records ?? []) {
    recordUnknownFields('admins', 'Admin', rec, snapshot.digest, archives, anomalies);
    const d = rec.data;
    const name = nonEmptyString(d.name);
    const email = nonEmptyString(d.email);
    const password = nonEmptyString(d.password);
    const role = nonEmptyString(d.role) ?? 'admin';
    if (!name || !email || !password) {
      anomalies.push({ code: 'INVALID_ADMIN_RECORD', severity: 'blocking', entity: 'Admin', legacyId: rec.id, message: 'Admin requires non-empty name, email, and password' });
      continue;
    }
    if (adminIds.has(rec.id) || adminEmails.has(email)) {
      anomalies.push({ code: 'DUPLICATE_ADMIN_IDENTITY', severity: 'blocking', entity: 'Admin', legacyId: rec.id, message: `Duplicate admin ID or email "${email}"` });
      continue;
    }
    adminIds.add(rec.id);
    adminEmails.add(email);
    admins.push({
      legacyId: rec.id,
      sourceHash: rec.hash,
      name,
      email,
      password,
      role,
      permissions: Array.isArray(d.permissions) ? d.permissions.map(String) : [],
      isActive: d.isActive === undefined ? true : Boolean(d.isActive),
      resetToken: optionalString(d.resetToken),
      resetTokenExpiry: parseIsoDate(d.resetTokenExpiry),
      refreshToken: optionalString(d.refreshToken),
      refreshTokenExpiry: parseIsoDate(d.refreshTokenExpiry),
      createdAt: parseIsoDate(d.createdAt),
      updatedAt: parseIsoDate(d.updatedAt),
    });
  }

  // 3. Roles
  const roleNames = new Set<string>();
  for (const rec of snapshot.collections.roles?.records ?? []) {
    recordUnknownFields('roles', 'Role', rec, snapshot.digest, archives, anomalies);
    const d = rec.data;
    const name = nonEmptyString(d.name);
    const description = nonEmptyString(d.description);
    if (!name || !description) {
      anomalies.push({ code: 'INVALID_ROLE_RECORD', severity: 'blocking', entity: 'Role', legacyId: rec.id, message: 'Role requires non-empty name and description' });
      continue;
    }
    if (roleNames.has(name)) {
      anomalies.push({ code: 'DUPLICATE_ROLE_NAME', severity: 'blocking', entity: 'Role', legacyId: rec.id, message: `Duplicate role name "${name}"` });
      continue;
    }
    roleNames.add(name);
    roles.push({
      legacyId: rec.id,
      sourceHash: rec.hash,
      name,
      description,
      permissions: Array.isArray(d.permissions) ? d.permissions.map(String) : [],
    });
  }

  // 4. Sessions (XOR owner check: ambiguous or dangling owner blocks import)
  const sessionTokens = new Set<string>();
  for (const rec of snapshot.collections.sessions?.records ?? []) {
    recordUnknownFields('sessions', 'Session', rec, snapshot.digest, archives, anomalies);
    const d = rec.data;
    const ownerId = nonEmptyString(d.userId);
    const token = nonEmptyString(d.token);
    const ip = nonEmptyString(d.ip);
    const userAgent = nonEmptyString(d.userAgent);
    const expiresAt = parseIsoDate(d.expiresAt);
    if (!ownerId || !token || !ip || !userAgent || !expiresAt) {
      anomalies.push({ code: 'INVALID_SESSION_RECORD', severity: 'blocking', entity: 'Session', legacyId: rec.id, message: 'Session requires valid userId, token, ip, userAgent, and expiresAt' });
      continue;
    }
    const inUsers = userIds.has(ownerId);
    const inAdmins = adminIds.has(ownerId);
    if (inUsers && inAdmins) {
      anomalies.push({ code: 'AMBIGUOUS_SESSION_OWNER', severity: 'blocking', entity: 'Session', legacyId: rec.id, message: `Session userId "${ownerId}" matches both User and Admin` });
      continue;
    }
    if (!inUsers && !inAdmins) {
      anomalies.push({ code: 'DANGLING_SESSION_OWNER', severity: 'blocking', entity: 'Session', legacyId: rec.id, message: `Session userId "${ownerId}" matches neither User nor Admin` });
      continue;
    }
    if (sessionTokens.has(token)) {
      anomalies.push({ code: 'DUPLICATE_SESSION_TOKEN', severity: 'blocking', entity: 'Session', legacyId: rec.id, message: 'Duplicate session token' });
      continue;
    }
    sessionTokens.add(token);
    sessions.push({
      legacyId: rec.id,
      sourceHash: rec.hash,
      ownerKind: inUsers ? 'user' : 'admin',
      ownerLegacyId: ownerId,
      token,
      ip,
      userAgent,
      expiresAt,
      isActive: d.isActive === undefined ? true : Boolean(d.isActive),
    });
  }

  // 5. VisitingPlace
  const placeById = new Map<string, ConvertedPlace>();
  for (const rec of snapshot.collections.visitingplaces?.records ?? []) {
    recordUnknownFields('visitingplaces', 'VisitingPlace', rec, snapshot.digest, archives, anomalies);
    const d = rec.data;
    const name = nonEmptyString(d.name);
    const description = nonEmptyString(d.description);
    const lat = parseCoordinate(d.lat, -90, 90);
    const long = parseCoordinate(d.long, -180, 180);
    const threshold = d.visit_threshold_meters === undefined ? 10 : Number(d.visit_threshold_meters);
    const visitorCount = d.visitor_count === undefined ? 0 : Number(d.visitor_count);
    if (!name || !description || !lat.ok || !long.ok || !Number.isFinite(threshold) || threshold <= 0 || !Number.isInteger(visitorCount) || visitorCount < 0) {
      anomalies.push({
        code: 'INVALID_PLACE_RECORD',
        severity: 'blocking',
        entity: 'VisitingPlace',
        legacyId: rec.id,
        message: !lat.ok ? lat.reason : !long.ok ? long.reason : 'Place requires valid name, description, positive threshold, and nonnegative integer visitor_count',
      });
      continue;
    }
    const converted: ConvertedPlace = {
      legacyId: rec.id,
      sourceHash: rec.hash,
      name,
      description,
      lat: lat.value,
      long: long.value,
      badge: optionalString(d.badge),
      visit_threshold_meters: threshold,
      visitor_count: visitorCount,
    };
    places.push(converted);
    placeById.set(rec.id, converted);
  }

  // 6. VisitingRoutes -> Waypoint (equal coordinates at distinct orders remain separate!)
  const waypointById = new Map<string, ConvertedWaypoint>();
  const seenPlaceOrder = new Set<string>();
  for (const rec of snapshot.collections.visitingroutes?.records ?? []) {
    recordUnknownFields('visitingroutes', 'VisitingRoutes', rec, snapshot.digest, archives, anomalies);
    const d = rec.data;
    const placeId = nonEmptyString(d.visiting_place_id);
    const name = nonEmptyString(d.name);
    const description = nonEmptyString(d.description);
    const type = nonEmptyString(d.type);
    const coords = (d.coordinates && typeof d.coordinates === 'object' ? d.coordinates : null) as Record<string, unknown> | null;
    const lat = parseCoordinate(coords?.lat, -90, 90);
    const long = parseCoordinate(coords?.long, -180, 180);
    const index = parseNonNegativeInt(d.index);

    if (!placeId || !placeById.has(placeId)) {
      anomalies.push({ code: 'ORPHAN_WAYPOINT_PLACE', severity: 'blocking', entity: 'VisitingRoutes', legacyId: rec.id, message: `Waypoint references missing VisitingPlace "${placeId ?? ''}"` });
      continue;
    }
    if (!name || !description || !type || !VALID_WAYPOINT_TYPES.has(type) || !lat.ok || !long.ok || index === null) {
      anomalies.push({
        code: 'INVALID_WAYPOINT_RECORD',
        severity: 'blocking',
        entity: 'VisitingRoutes',
        legacyId: rec.id,
        message: !lat.ok ? lat.reason : !long.ok ? long.reason : index === null ? `Invalid waypoint order "${String(d.index)}"` : 'Invalid waypoint fields or type',
      });
      continue;
    }
    const orderKey = `${placeId}:${index}`;
    if (seenPlaceOrder.has(orderKey)) {
      anomalies.push({ code: 'DUPLICATE_WAYPOINT_ORDER', severity: 'blocking', entity: 'VisitingRoutes', legacyId: rec.id, message: `Duplicate waypoint order ${index} for place "${placeId}"` });
      continue;
    }
    seenPlaceOrder.add(orderKey);
    const converted: ConvertedWaypoint = {
      legacyId: rec.id,
      sourceHash: rec.hash,
      placeLegacyId: placeId,
      name,
      description,
      type: type as ConvertedWaypoint['type'],
      lat: lat.value,
      long: long.value,
      index,
      media: optionalString(d.media),
      video: optionalString(d.video),
      model3d: optionalString(d.model3d),
    };
    waypoints.push(converted);
    waypointById.set(rec.id, converted);
  }

  // 7. Quiz (accept both `quizzes` and `quizes` collection names)
  const quizById = new Map<string, ConvertedQuiz>();
  const quizPlaces = new Set<string>();
  const rawQuizzes = [
    ...(snapshot.collections.quizzes?.records ?? []).map((r) => ({ col: 'quizzes', rec: r })),
    ...(snapshot.collections.quizes?.records ?? []).map((r) => ({ col: 'quizes', rec: r })),
  ];
  for (const { col, rec } of rawQuizzes) {
    recordUnknownFields(col, 'Quiz', rec, snapshot.digest, archives, anomalies);
    const d = rec.data;
    const placeId = nonEmptyString(d.visiting_place_id);
    if (!placeId || !placeById.has(placeId)) {
      anomalies.push({ code: 'ORPHAN_QUIZ_PLACE', severity: 'blocking', entity: 'Quiz', legacyId: rec.id, message: `Quiz references missing VisitingPlace "${placeId ?? ''}"` });
      continue;
    }
    if (quizPlaces.has(placeId)) {
      anomalies.push({ code: 'DUPLICATE_PLACE_QUIZ', severity: 'blocking', entity: 'Quiz', legacyId: rec.id, message: `Multiple quizzes reference place "${placeId}"` });
      continue;
    }
    const rawQuestions = Array.isArray(d.questions) ? d.questions : [];
    if (rawQuestions.length !== 5) {
      anomalies.push({ code: 'INVALID_QUIZ_QUESTIONS', severity: 'blocking', entity: 'Quiz', legacyId: rec.id, message: `Quiz must have exactly 5 questions, found ${rawQuestions.length}` });
      continue;
    }
    const convertedQuestions: ConvertedQuiz['questions'] = [];
    let validQuiz = true;
    rawQuestions.forEach((rawQ, qIndex) => {
      const q = rawQ as Record<string, unknown>;
      const text = nonEmptyString(q?.question);
      const opts = Array.isArray(q?.options) ? q.options.map((o) => nonEmptyString(o)) : [];
      const correctIndex = parseNonNegativeInt(q?.correct_index);
      if (!text || opts.length < 2 || opts.some((o) => o === null) || correctIndex === null || correctIndex >= opts.length) {
        validQuiz = false;
        anomalies.push({ code: 'INVALID_QUIZ_QUESTION', severity: 'blocking', entity: 'Quiz', legacyId: rec.id, message: `Quiz question[${qIndex}] has invalid text, options, or correct_index` });
        return;
      }
      convertedQuestions.push({ index: qIndex, question: text, options: opts as string[], correct_index: correctIndex });
      archives.push({
        entity: 'Quiz',
        source_record: rec.id,
        section: 'quiz_question',
        ordinal: qIndex,
        payload: { question: text, options: opts, correct_index: correctIndex },
        provenance: { collection: col, snapshotDigest: snapshot.digest, recordHash: rec.hash, ordinal: qIndex },
      });
    });
    if (!validQuiz) continue;
    quizPlaces.add(placeId);
    const converted: ConvertedQuiz = { legacyId: rec.id, sourceHash: rec.hash, placeLegacyId: placeId, questions: convertedQuestions };
    quizzes.push(converted);
    quizById.set(rec.id, converted);
  }

  // 8. UserProgress -> Progress + ProgressStep + visited Visit candidates
  const seenUserPlaceProgress = new Set<string>();
  for (const rec of snapshot.collections.userprogresses?.records ?? []) {
    recordUnknownFields('userprogresses', 'UserProgress', rec, snapshot.digest, archives, anomalies);
    const d = rec.data;
    const userId = nonEmptyString(d.user_id);
    const placeId = nonEmptyString(d.visiting_place_id);
    if (!userId || !userIds.has(userId) || !placeId || !placeById.has(placeId)) {
      anomalies.push({ code: 'ORPHAN_PROGRESS_REF', severity: 'blocking', entity: 'UserProgress', legacyId: rec.id, message: `Progress references missing user "${userId ?? ''}" or place "${placeId ?? ''}"` });
      continue;
    }
    const pairKey = `${userId}:${placeId}`;
    if (seenUserPlaceProgress.has(pairKey)) {
      anomalies.push({ code: 'DUPLICATE_USER_PLACE_PROGRESS', severity: 'blocking', entity: 'UserProgress', legacyId: rec.id, message: `Duplicate UserProgress for (${userId}, ${placeId})` });
      continue;
    }
    const rawSteps = Array.isArray(d.route_progress) ? d.route_progress : [];
    const steps: ConvertedProgress['steps'] = [];
    const seenStepWp = new Set<string>();
    const seenStepIdx = new Set<number>();
    let validProgress = true;
    rawSteps.forEach((rawS, ordinal) => {
      const s = rawS as Record<string, unknown>;
      const routeId = nonEmptyString(s?.route_id);
      const routeIndex = parseNonNegativeInt(s?.route_index);
      const visited = typeof s?.visited === 'boolean' ? s.visited : null;
      const wp = routeId ? waypointById.get(routeId) : undefined;
      if (!routeId || !wp || wp.placeLegacyId !== placeId || routeIndex === null || routeIndex !== wp.index || visited === null) {
        validProgress = false;
        anomalies.push({
          code: 'INVALID_PROGRESS_STEP',
          severity: 'blocking',
          entity: 'UserProgress',
          legacyId: rec.id,
          message: `route_progress[${ordinal}] has orphan route_id, wrong place, or route_index mismatch`,
        });
        return;
      }
      if (seenStepWp.has(routeId) || seenStepIdx.has(routeIndex)) {
        validProgress = false;
        anomalies.push({ code: 'DUPLICATE_PROGRESS_STEP', severity: 'blocking', entity: 'UserProgress', legacyId: rec.id, message: `Duplicate step waypoint/index in route_progress[${ordinal}]` });
        return;
      }
      seenStepWp.add(routeId);
      seenStepIdx.add(routeIndex);
      steps.push({ waypointLegacyId: routeId, index: routeIndex, visited });
      archives.push({
        entity: 'UserProgress',
        source_record: rec.id,
        section: 'progress_step',
        ordinal,
        payload: { route_id: routeId, route_index: routeIndex, visited },
        provenance: { collection: 'userprogresses', snapshotDigest: snapshot.digest, recordHash: rec.hash, ordinal },
      });
      if (visited) {
        const visitKey = `${userId}:${routeId}`;
        if (!visitsByKey.has(visitKey)) {
          visitsByKey.set(visitKey, {
            userLegacyId: userId,
            waypointLegacyId: routeId,
            waypoint_type: wp.type,
            visited_at: parseIsoDate(d.updatedAt) ?? parseIsoDate(d.createdAt) ?? snapshot.capturedAt,
          });
        }
      }
    });
    if (!validProgress) continue;
    seenUserPlaceProgress.add(pairKey);
    progresses.push({ legacyId: rec.id, sourceHash: rec.hash, userLegacyId: userId, placeLegacyId: placeId, steps });
  }

  // 9. QuizAttempt (verify answers & score against Quiz snapshot without rewriting history)
  const attemptByUserQuiz = new Map<string, ConvertedQuizAttempt>();
  for (const rec of snapshot.collections.quizattempts?.records ?? []) {
    recordUnknownFields('quizattempts', 'QuizAttempt', rec, snapshot.digest, archives, anomalies);
    const d = rec.data;
    const userId = nonEmptyString(d.user_id);
    const quizId = nonEmptyString(d.quiz_id);
    const quiz = quizId ? quizById.get(quizId) : undefined;
    if (!userId || !userIds.has(userId) || !quizId || !quiz) {
      anomalies.push({ code: 'ORPHAN_QUIZ_ATTEMPT_REF', severity: 'blocking', entity: 'QuizAttempt', legacyId: rec.id, message: `QuizAttempt references missing user "${userId ?? ''}" or quiz "${quizId ?? ''}"` });
      continue;
    }
    const pairKey = `${userId}:${quizId}`;
    if (attemptByUserQuiz.has(pairKey)) {
      anomalies.push({ code: 'DUPLICATE_QUIZ_ATTEMPT', severity: 'blocking', entity: 'QuizAttempt', legacyId: rec.id, message: `Duplicate QuizAttempt for (${userId}, ${quizId})` });
      continue;
    }
    const rawAnswers = Array.isArray(d.answers) ? d.answers : [];
    const correctCount = parseNonNegativeInt(d.correct_count);
    const points = parseNonNegativeInt(d.points);
    if (rawAnswers.length !== 5 || rawAnswers.some((a) => parseNonNegativeInt(a) === null) || correctCount === null || correctCount > 5 || points === null) {
      anomalies.push({ code: 'INVALID_QUIZ_ATTEMPT_DATA', severity: 'blocking', entity: 'QuizAttempt', legacyId: rec.id, message: 'QuizAttempt requires 5 nonnegative integer answers, correct_count in [0,5], and nonnegative integer points' });
      continue;
    }
    const answers = rawAnswers as number[];
    let outOfRange = false;
    let computedCorrect = 0;
    quiz.questions.forEach((q, idx) => {
      if (answers[idx]! >= q.options.length) outOfRange = true;
      else if (answers[idx] === q.correct_index) computedCorrect += 1;
      archives.push({
        entity: 'QuizAttempt',
        source_record: rec.id,
        section: 'quiz_answer',
        ordinal: idx,
        payload: { answer: answers[idx] },
        provenance: { collection: 'quizattempts', snapshotDigest: snapshot.digest, recordHash: rec.hash, ordinal: idx },
      });
    });
    if (outOfRange || computedCorrect !== correctCount) {
      anomalies.push({
        code: 'QUIZ_ATTEMPT_SCORE_MISMATCH',
        severity: 'blocking',
        entity: 'QuizAttempt',
        legacyId: rec.id,
        message: outOfRange
          ? 'QuizAttempt answer index exceeds question options length'
          : `QuizAttempt stored correct_count=${correctCount} disagrees with quiz snapshot (${computedCorrect}); refusing to rewrite history`,
      });
      continue;
    }
    const converted: ConvertedQuizAttempt = {
      legacyId: rec.id,
      sourceHash: rec.hash,
      userLegacyId: userId,
      quizLegacyId: quizId,
      answers,
      snapshot: quiz.questions.map((q) => ({ question: q.question, options: [...q.options], correct_index: q.correct_index })),
      correct_count: correctCount,
      points,
    };
    quizAttempts.push(converted);
    attemptByUserQuiz.set(pairKey, converted);
  }

  // 10. ArPoints -> Wallet + Redemption + RewardEvent + financial reconciliation
  const seenWalletUsers = new Set<string>();
  const placeCompletors = new Map<string, Set<string>>();
  let globalEarned = 0;
  let globalRedeemed = 0;
  let globalBalance = 0;
  const byUserFinancials: Record<string, { earned: number; redeemed: number; balance: number }> = {};

  for (const rec of snapshot.collections.arpoints?.records ?? []) {
    recordUnknownFields('arpoints', 'ArPoints', rec, snapshot.digest, archives, anomalies);
    const d = rec.data;
    const userId = nonEmptyString(d.user_id);
    if (!userId || !userIds.has(userId)) {
      anomalies.push({ code: 'ORPHAN_WALLET_USER', severity: 'blocking', entity: 'ArPoints', legacyId: rec.id, message: `ArPoints references missing User "${userId ?? ''}"` });
      continue;
    }
    if (seenWalletUsers.has(userId)) {
      anomalies.push({ code: 'DUPLICATE_USER_WALLET', severity: 'blocking', entity: 'ArPoints', legacyId: rec.id, message: `Duplicate ArPoints wallet for user "${userId}"` });
      continue;
    }
    const storedTotal = typeof d.total === 'number' && Number.isInteger(d.total) ? d.total : null;
    if (storedTotal === null || storedTotal < 0) {
      anomalies.push({ code: 'WALLET_NEGATIVE_OR_INVALID_BALANCE', severity: 'blocking', entity: 'ArPoints', legacyId: rec.id, message: `ArPoints total must be a nonnegative integer, got ${String(d.total)}` });
      continue;
    }
    seenWalletUsers.add(userId);
    const rawEntries = Array.isArray(d.entries) ? d.entries : [];
    let sumPoints = 0;
    let userEarned = 0;
    let userRedeemed = 0;
    const seenEventKeys = new Set<string>();
    const seenRedeemKeys = new Set<string>();

    rawEntries.forEach((rawE, ordinal) => {
      const e = rawE as Record<string, unknown>;
      const kind = nonEmptyString(e?.source);
      const refId = nonEmptyString(e?.ref_id);
      const label = nonEmptyString(e?.label);
      const pts = typeof e?.points === 'number' && Number.isInteger(e.points) ? e.points : null;
      const earnedAt = parseIsoDate(e?.earned_at);

      archives.push({
        entity: 'ArPoints',
        source_record: rec.id,
        section: 'ledger_entry',
        ordinal,
        payload: { source: e?.source ?? null, ref_id: e?.ref_id ?? null, label: e?.label ?? null, points: e?.points ?? null, earned_at: e?.earned_at ?? null },
        provenance: { collection: 'arpoints', snapshotDigest: snapshot.digest, recordHash: rec.hash, ordinal },
      });

      if (!kind || !refId || !label || pts === null || !earnedAt) {
        anomalies.push({ code: 'INVALID_LEDGER_ENTRY', severity: 'blocking', entity: 'ArPoints', legacyId: rec.id, message: `entries[${ordinal}] has invalid source, ref_id, label, points, or earned_at` });
        return;
      }

      sumPoints += pts;
      if (pts >= 0) userEarned += pts;
      else userRedeemed += -pts;

      const eventKey = `${kind}:${refId}`;
      if (seenEventKeys.has(eventKey)) {
        anomalies.push({ code: 'DUPLICATE_AWARD_KEY', severity: 'blocking', entity: 'ArPoints', legacyId: rec.id, message: `Duplicate ledger event (${kind}, ${refId}) in entries[${ordinal}]` });
        return;
      }
      seenEventKeys.add(eventKey);

      if (kind === 'milestone' || kind === 'side_quest') {
        const wp = waypointById.get(refId);
        if (!wp || wp.type !== kind || pts <= 0) {
          anomalies.push({ code: 'INVALID_VISIT_AWARD_TARGET', severity: 'blocking', entity: 'ArPoints', legacyId: rec.id, message: `entries[${ordinal}] (${kind}, ${refId}) has missing/mismatched waypoint or non-positive points` });
          return;
        }
        const visitKey = `${userId}:${refId}`;
        if (!visitsByKey.has(visitKey)) {
          visitsByKey.set(visitKey, { userLegacyId: userId, waypointLegacyId: refId, waypoint_type: kind, visited_at: earnedAt });
        }
        rewardEvents.push({ userLegacyId: userId, event_key: eventKey, kind, targetLegacyId: refId, label, points: pts, earned_at: earnedAt });
      } else if (kind === 'quiz') {
        const attempt = attemptByUserQuiz.get(`${userId}:${refId}`);
        if (!attempt || pts < 0) {
          anomalies.push({ code: 'ORPHAN_QUIZ_AWARD', severity: 'blocking', entity: 'ArPoints', legacyId: rec.id, message: `entries[${ordinal}] quiz award for "${refId}" has no matching QuizAttempt (refusing to fabricate attempt)` });
          return;
        }
        rewardEvents.push({ userLegacyId: userId, event_key: eventKey, kind: 'quiz', targetLegacyId: attempt.legacyId, label, points: pts, earned_at: earnedAt });
      } else if (kind === 'place_complete') {
        if (!placeById.has(refId) || pts <= 0) {
          anomalies.push({ code: 'INVALID_PLACE_COMPLETE_TARGET', severity: 'blocking', entity: 'ArPoints', legacyId: rec.id, message: `entries[${ordinal}] place_complete references missing place "${refId}" or non-positive points` });
          return;
        }
        const set = placeCompletors.get(refId) ?? new Set<string>();
        set.add(userId);
        placeCompletors.set(refId, set);
        rewardEvents.push({ userLegacyId: userId, event_key: eventKey, kind: 'place_complete', targetLegacyId: refId, label, points: pts, earned_at: earnedAt });
      } else if (kind === 'redeem') {
        if (pts >= 0) {
          anomalies.push({ code: 'INVALID_REDEEM_SIGN', severity: 'blocking', entity: 'ArPoints', legacyId: rec.id, message: `entries[${ordinal}] redeem must have negative points, got ${pts}` });
          return;
        }
        if (seenRedeemKeys.has(refId)) {
          anomalies.push({ code: 'DUPLICATE_REDEMPTION_KEY', severity: 'blocking', entity: 'ArPoints', legacyId: rec.id, message: `Duplicate redemption request_key "${refId}"` });
          return;
        }
        seenRedeemKeys.add(refId);
        // Preserve opaque source ref_id as request_key without parsing it as an ObjectId.
        const catalogId = refId.includes(':') ? refId.slice(0, refId.indexOf(':')) || refId : refId;
        redemptions.push({ userLegacyId: userId, request_key: refId, catalog_id: catalogId, label, cost: -pts, redeemed_at: earnedAt });
        rewardEvents.push({ userLegacyId: userId, event_key: eventKey, kind: 'redeem', targetLegacyId: refId, label, points: pts, earned_at: earnedAt });
      } else {
        anomalies.push({ code: 'UNKNOWN_LEDGER_KIND', severity: 'blocking', entity: 'ArPoints', legacyId: rec.id, message: `Unknown ledger entry source "${kind}" in entries[${ordinal}]` });
      }
    });

    if (sumPoints !== storedTotal) {
      anomalies.push({
        code: 'WALLET_BALANCE_MISMATCH',
        severity: 'blocking',
        entity: 'ArPoints',
        legacyId: rec.id,
        message: `Stored ArPoints.total=${storedTotal} does not equal sum of entries (${sumPoints}); refusing to invent balancing adjustments`,
      });
    }

    wallets.push({ legacyId: rec.id, sourceHash: rec.hash, userLegacyId: userId, total: storedTotal });
    byUserFinancials[userId] = { earned: userEarned, redeemed: userRedeemed, balance: storedTotal };
    globalEarned += userEarned;
    globalRedeemed += userRedeemed;
    globalBalance += storedTotal;
  }

  // 11. Reconcile VisitingPlace.visitor_count against durable place_complete completion evidence.
  for (const place of places) {
    const durableCompletors = placeCompletors.get(place.legacyId)?.size ?? 0;
    if (place.visitor_count !== durableCompletors) {
      anomalies.push({
        code: 'VISITOR_COUNT_MISMATCH',
        severity: 'blocking',
        entity: 'VisitingPlace',
        legacyId: place.legacyId,
        message: `Place "${place.name}" stored visitor_count=${place.visitor_count} disagrees with durable place_complete count=${durableCompletors}`,
      });
    }
  }

  const visits = [...visitsByKey.values()].sort(
    (a, b) => a.userLegacyId.localeCompare(b.userLegacyId) || a.waypointLegacyId.localeCompare(b.waypointLegacyId),
  );
  const promotable = anomalies.every((a) => a.severity !== 'blocking');

  return {
    sourceId: snapshot.sourceId,
    snapshotDigest: snapshot.digest,
    capturedAt: snapshot.capturedAt,
    promotable,
    anomalies,
    users,
    admins,
    roles,
    sessions,
    places,
    waypoints,
    quizzes,
    progresses,
    visits,
    quizAttempts,
    wallets,
    redemptions,
    rewardEvents,
    archives,
    milestoneObservations,
    expectedCounts: {
      users: users.length,
      admins: admins.length,
      roles: roles.length,
      sessions: sessions.length,
      places: places.length,
      waypoints: waypoints.length,
      quizzes: quizzes.length,
      progresses: progresses.length,
      visits: visits.length,
      quizAttempts: quizAttempts.length,
      wallets: wallets.length,
      redemptions: redemptions.length,
      rewardEvents: rewardEvents.length,
      archives: archives.length,
      milestoneObservations: milestoneObservations.length,
    },
    expectedFinancials: {
      globalEarned,
      globalRedeemed,
      globalBalance,
      byUser: byUserFinancials,
    },
  };
}

export function conversionDigest(plan: ConversionPlan): string {
  return sha256(
    canonicalJson({
      sourceId: plan.sourceId,
      snapshotDigest: plan.snapshotDigest,
      expectedCounts: plan.expectedCounts,
      expectedFinancials: plan.expectedFinancials,
      anomalies: plan.anomalies,
    }),
  );
}
