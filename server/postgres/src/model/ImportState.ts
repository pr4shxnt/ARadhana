import { defineTable, type InferRecord } from 'express-file-cluster';

export const ImportManifest = defineTable('ImportManifest', {
  source: { type: 'string', required: true },
  snapshot_digest: { type: 'string', required: true },
  captured_at: { type: 'date', required: true },
  status: { type: 'string', required: true, enum: ['staged', 'validated', 'reconciled', 'failed'] },
  counts: { type: 'json', required: true },
  provenance: { type: 'json', required: true },
});
export const LegacyMap = defineTable('LegacyMap', {
  manifest: { type: 'uuid', ref: 'ImportManifest', required: true, onDelete: 'restrict' },
  source: { type: 'string', required: true },
  entity: { type: 'string', required: true, enum: ['User', 'Admin', 'Session', 'Role', 'VisitingPlace', 'VisitingRoutes', 'Quiz', 'UserProgress', 'QuizAttempt', 'ArPoints'] },
  legacy_id: { type: 'string', required: true },
  user: { type: 'uuid', ref: 'User', onDelete: 'restrict' },
  admin: { type: 'uuid', ref: 'Admin', onDelete: 'restrict' },
  session: { type: 'uuid', ref: 'Session', onDelete: 'restrict' },
  role: { type: 'uuid', ref: 'Role', onDelete: 'restrict' },
  place: { type: 'uuid', ref: 'Place', onDelete: 'restrict' },
  waypoint: { type: 'uuid', ref: 'Waypoint', onDelete: 'restrict' },
  quiz: { type: 'uuid', ref: 'Quiz', onDelete: 'restrict' },
  progress: { type: 'uuid', ref: 'Progress', onDelete: 'restrict' },
  attempt: { type: 'uuid', ref: 'QuizAttempt', onDelete: 'restrict' },
  wallet: { type: 'uuid', ref: 'Wallet', onDelete: 'restrict' },
  provenance: { type: 'json', required: true },
}, { indexes: [{ fields: { source: 1, entity: 1, legacy_id: 1 }, unique: true }] });
// Archive source payloads and ordinals for reconciliation; these observations
// do not create wallet effects or infer relationships from human labels.
export const SourceArchive = defineTable('SourceArchive', {
  manifest: { type: 'uuid', ref: 'ImportManifest', required: true, onDelete: 'restrict' },
  source: { type: 'string', required: true }, entity: { type: 'string', required: true },
  source_record: { type: 'string', required: true },
  section: { type: 'string', required: true, enum: ['record', 'ledger_entry', 'progress_step', 'quiz_question', 'quiz_answer'] },
  ordinal: { type: 'integer', required: true, min: 0 },
  payload: { type: 'json', required: true }, provenance: { type: 'json', required: true },
}, { indexes: [{ name: 'sourcearchives_record_ordinal_key', fields: { manifest: 1, entity: 1, source_record: 1, section: 1, ordinal: 1 }, unique: true }] });
export const MilestoneObservation = defineTable('MilestoneObservation', {
  manifest: { type: 'uuid', ref: 'ImportManifest', required: true, onDelete: 'restrict' },
  source: { type: 'string', required: true }, source_record: { type: 'string', required: true },
  ordinal: { type: 'integer', required: true, min: 0 },
  user: { type: 'uuid', ref: 'User', required: true, onDelete: 'restrict' },
  name: { type: 'string', required: true },
  earned_at: { type: 'string', required: true },
  provenance: { type: 'json', required: true },
}, { indexes: [{ fields: { manifest: 1, source_record: 1, ordinal: 1 }, unique: true }] });
export type ImportManifest = InferRecord<typeof ImportManifest>;
export type LegacyMap = InferRecord<typeof LegacyMap>;
export type SourceArchive = InferRecord<typeof SourceArchive>;
export type MilestoneObservation = InferRecord<typeof MilestoneObservation>;
