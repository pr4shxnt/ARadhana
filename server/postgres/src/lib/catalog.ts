export interface Queryable {
  query(sql: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}

export interface CatalogSnapshot {
  tables: string[];
  constraints: { table: string; name: string; type: string; validated: boolean }[];
  indexes: { table: string; name: string; unique: boolean }[];
  notNullColumns: { table: string; column: string; dataType: string }[];
}

export const EXPECTED_TABLES = [
  'admins',
  'efc_migrations',
  'foundationprobes',
  'importmanifests',
  'legacymaps',
  'milestoneobservations',
  'oauthaccounts',
  'options',
  'places',
  'progresses',
  'progresssteps',
  'questions',
  'quizattempts',
  'quizes',
  'redemptions',
  'rewardevents',
  'roles',
  'sessions',
  'sourcearchives',
  'users',
  'visits',
  'wallets',
  'waypoints',
] as const;

export const REQUIRED_CUSTOM_CONSTRAINTS: readonly [table: string, name: string, type: 'c' | 'f' | 'u' | 't'][] = [
  ['admins', 'admins_nonempty', 'c'],
  ['users', 'users_nonempty', 'c'],
  ['roles', 'role_nonempty', 'c'],
  ['sessions', 'session_nonempty', 'c'],
  ['sessions', 'session_owner_xor', 'c'],
  ['oauthaccounts', 'oauthaccounts_provider_enum', 'c'],
  ['places', 'places_bounds', 'c'],
  ['places', 'place_counts', 'c'],
  ['waypoints', 'waypoints_bounds', 'c'],
  ['waypoints', 'waypoint_order', 'c'],
  ['waypoints', 'waypoints_type_enum', 'c'],
  ['waypoints', 'waypoint_place_order_identity', 'u'],
  ['waypoints', 'waypoint_type_identity', 'u'],
  ['questions', 'question_valid', 'c'],
  ['questions', 'correct_option', 'f'],
  ['options', 'option_valid', 'c'],
  ['quizes', 'quiz_content', 't'],
  ['progresses', 'progress_place_identity', 'u'],
  ['progresssteps', 'step_progress_place', 'f'],
  ['progresssteps', 'step_waypoint_place_order', 'f'],
  ['progresssteps', 'step_order', 'c'],
  ['visits', 'visits_waypoint_type_enum', 'c'],
  ['visits', 'visit_waypoint_type', 'f'],
  ['visits', 'visit_timestamp', 'c'],
  ['visits', 'visit_owner_type_identity', 'u'],
  ['quizattempts', 'attempt_owner_identity', 'u'],
  ['quizattempts', 'attempt_values', 'c'],
  ['wallets', 'wallet_nonnegative', 'c'],
  ['redemptions', 'redemption_values', 'c'],
  ['redemptions', 'redemption_owner_identity', 'u'],
  ['rewardevents', 'rewardevents_kind_enum', 'c'],
  ['rewardevents', 'event_wallet', 'f'],
  ['rewardevents', 'event_visit_owner_kind', 'f'],
  ['rewardevents', 'event_attempt_owner', 'f'],
  ['rewardevents', 'event_redemption_owner', 'f'],
  ['rewardevents', 'event_target_sign', 'c'],
  ['importmanifests', 'importmanifests_status_enum', 'c'],
  ['importmanifests', 'manifest_values', 'c'],
  ['importmanifests', 'manifest_source_identity', 'u'],
  ['legacymaps', 'legacymaps_entity_enum', 'c'],
  ['legacymaps', 'legacymaps_provenance', 'c'],
  ['legacymaps', 'mapping_typed_target', 'c'],
  ['legacymaps', 'legacymaps_source_manifest', 'f'],
  ['sourcearchives', 'sourcearchives_section_enum', 'c'],
  ['sourcearchives', 'archive_values', 'c'],
  ['sourcearchives', 'sourcearchives_provenance', 'c'],
  ['sourcearchives', 'sourcearchives_source_manifest', 'f'],
  ['milestoneobservations', 'milestone_observation_values', 'c'],
  ['milestoneobservations', 'milestoneobservations_provenance', 'c'],
  ['milestoneobservations', 'milestoneobservations_source_manifest', 'f'],
];

export const REQUIRED_UNIQUE_INDEXES: readonly [table: string, name: string][] = [
  ['users', 'users_email_key'],
  ['admins', 'admins_email_key'],
  ['roles', 'roles_name_key'],
  ['sessions', 'sessions_token_key'],
  ['oauthaccounts', 'oauthaccounts_key_key'],
  ['places', 'places_seed_key_key'],
  ['waypoints', 'waypoints_seed_key_key'],
  ['waypoints', 'waypoints_place_index_key'],
  ['quizes', 'quizes_place_key'],
  ['quizes', 'quizes_seed_key_key'],
  ['questions', 'questions_quiz_index_key'],
  ['options', 'options_question_index_key'],
  ['progresses', 'progresses_user_place_key'],
  ['progresssteps', 'progresssteps_progress_waypoint_key'],
  ['progresssteps', 'progresssteps_progress_index_key'],
  ['visits', 'visits_user_waypoint_key'],
  ['quizattempts', 'quizattempts_user_quiz_key'],
  ['wallets', 'wallets_user_key'],
  ['redemptions', 'redemptions_user_request_key_key'],
  ['rewardevents', 'rewardevents_user_event_key_key'],
  ['rewardevents', 'event_visit_once'],
  ['rewardevents', 'event_attempt_once'],
  ['rewardevents', 'event_place_once'],
  ['rewardevents', 'event_redemption_once'],
  ['legacymaps', 'legacymaps_source_entity_legacy_id_key'],
  ['sourcearchives', 'sourcearchives_record_ordinal_key'],
  ['milestoneobservations', 'milestoneobservations_manifest_source_record_ordinal_key'],
];

export async function inspectCatalog(db: Queryable): Promise<CatalogSnapshot> {
  const tables = (
    await db.query(`SELECT tablename FROM pg_tables WHERE schemaname = current_schema() ORDER BY tablename`)
  ).rows.map((row) => String(row.tablename));

  const constraints = (
    await db.query(`
      SELECT c.relname AS tbl, con.conname AS name, con.contype AS type, con.convalidated AS validated
      FROM pg_constraint con
      JOIN pg_class c ON c.oid = con.conrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = current_schema()
      ORDER BY c.relname, con.contype, con.conname
    `)
  ).rows.map((row) => ({
    table: String(row.tbl),
    name: String(row.name),
    type: String(row.type),
    validated: Boolean(row.validated),
  }));

  const indexes = (
    await db.query(`
      SELECT t.relname AS tbl, i.relname AS name, ix.indisunique AS is_unique
      FROM pg_index ix
      JOIN pg_class i ON i.oid = ix.indexrelid
      JOIN pg_class t ON t.oid = ix.indrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = current_schema()
      ORDER BY t.relname, i.relname
    `)
  ).rows.map((row) => ({
    table: String(row.tbl),
    name: String(row.name),
    unique: Boolean(row.is_unique),
  }));

  const notNullColumns = (
    await db.query(`
      SELECT table_name AS tbl, column_name AS col, data_type
      FROM information_schema.columns
      WHERE table_schema = current_schema() AND is_nullable = 'NO'
      ORDER BY table_name, column_name
    `)
  ).rows.map((row) => ({
    table: String(row.tbl),
    column: String(row.col),
    dataType: String(row.data_type),
  }));

  return { tables, constraints, indexes, notNullColumns };
}

export async function assertValidCatalog(db: Queryable): Promise<CatalogSnapshot> {
  const snapshot = await inspectCatalog(db);
  const issues: string[] = [];

  if (JSON.stringify(snapshot.tables) !== JSON.stringify([...EXPECTED_TABLES])) {
    issues.push(`Table mismatch: expected [${EXPECTED_TABLES.join(', ')}], got [${snapshot.tables.join(', ')}]`);
  }

  for (const con of snapshot.constraints) {
    if (!con.validated) {
      issues.push(`Unvalidated constraint: ${con.table}.${con.name}`);
    }
  }

  const conKey = new Set(snapshot.constraints.map((c) => `${c.table}:${c.name}:${c.type}`));
  for (const [table, name, type] of REQUIRED_CUSTOM_CONSTRAINTS) {
    if (!conKey.has(`${table}:${name}:${type}`)) {
      issues.push(`Missing required constraint: ${table}.${name} (${type})`);
    }
  }

  const idxMap = new Map(snapshot.indexes.map((i) => [`${i.table}:${i.name}`, i.unique]));
  for (const [table, name] of REQUIRED_UNIQUE_INDEXES) {
    if (idxMap.get(`${table}:${name}`) !== true) {
      issues.push(`Missing required unique index: ${table}.${name}`);
    }
  }

  const notNullSet = new Set(snapshot.notNullColumns.map((c) => `${c.table}.${c.column}`));
  for (const required of [
    'places.lat', 'places.long', 'waypoints.lat', 'waypoints.long', 'waypoints.index',
    'users.email', 'admins.email', 'sessions.token', 'wallets.total', 'rewardevents.points',
    'redemptions.request_key', 'quizattempts.snapshot', 'legacymaps.legacy_id', 'sourcearchives.ordinal',
  ]) {
    if (!notNullSet.has(required)) {
      issues.push(`Missing NOT NULL column: ${required}`);
    }
  }

  if (issues.length > 0) {
    throw new Error(`Catalog verification failed:\n${issues.map((i) => `  - ${i}`).join('\n')}`);
  }
  return snapshot;
}
