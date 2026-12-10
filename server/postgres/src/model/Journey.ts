import { defineTable, type InferRecord } from 'express-file-cluster';

export const Progress = defineTable('Progress', {
  user: { type: 'uuid', ref: 'User', required: true, onDelete: 'restrict' },
  place: { type: 'uuid', ref: 'Place', required: true, onDelete: 'restrict' },
}, { indexes: [{ fields: { user: 1, place: 1 }, unique: true }] });
export const ProgressStep = defineTable('ProgressStep', {
  progress: { type: 'uuid', ref: 'Progress', required: true, onDelete: 'restrict' },
  place: { type: 'uuid', ref: 'Place', required: true, onDelete: 'restrict' },
  waypoint: { type: 'uuid', ref: 'Waypoint', required: true, onDelete: 'restrict' },
  index: { type: 'integer', required: true, min: 0 },
  visited: { type: 'boolean', required: true, default: false },
}, { indexes: [{ fields: { progress: 1, waypoint: 1 }, unique: true }, { fields: { progress: 1, index: 1 }, unique: true }] });
export const Visit = defineTable('Visit', {
  user: { type: 'uuid', ref: 'User', required: true, onDelete: 'restrict' },
  waypoint: { type: 'uuid', ref: 'Waypoint', required: true, onDelete: 'restrict' },
  waypoint_type: { type: 'string', required: true, enum: ['milestone', 'node', 'start', 'end', 'side_quest'] },
  visited_at: { type: 'date', required: true },
}, { indexes: [{ fields: { user: 1, waypoint: 1 }, unique: true }] });
export const QuizAttempt = defineTable('QuizAttempt', {
  user: { type: 'uuid', ref: 'User', required: true, onDelete: 'restrict' },
  quiz: { type: 'uuid', ref: 'Quiz', required: true, onDelete: 'restrict' },
  answers: { type: 'array', of: 'integer', required: true },
  // Retain the exact ordered content used for scoring even after content changes.
  snapshot: { type: 'json', required: true },
  correct_count: { type: 'integer', required: true, min: 0, max: 5 },
  points: { type: 'integer', required: true, min: 0 },
}, { indexes: [{ fields: { user: 1, quiz: 1 }, unique: true }] });
export type Progress = InferRecord<typeof Progress>;
export type ProgressStep = InferRecord<typeof ProgressStep>;
export type Visit = InferRecord<typeof Visit>;
export type QuizAttempt = InferRecord<typeof QuizAttempt>;
