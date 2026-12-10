import { defineTable, type InferRecord } from 'express-file-cluster';

const coordinates = {
  lat: { type: 'number', required: true, min: -90, max: 90 },
  long: { type: 'number', required: true, min: -180, max: 180 },
} as const;
export const Place = defineTable('Place', {
  name: { type: 'string', required: true }, description: { type: 'string', required: true },
  ...coordinates, badge: { type: 'string' }, seed_key: { type: 'string', unique: true },
  visit_threshold_meters: { type: 'number', required: true, min: 0, default: 10 },
  visitor_count: { type: 'integer', required: true, min: 0, default: 0 },
});
export const Waypoint = defineTable('Waypoint', {
  place: { type: 'uuid', ref: 'Place', required: true, onDelete: 'restrict' },
  name: { type: 'string', required: true }, description: { type: 'string', required: true },
  type: { type: 'string', required: true, enum: ['milestone', 'node', 'start', 'end', 'side_quest'] },
  ...coordinates, index: { type: 'integer', required: true, min: 0 },
  media: { type: 'string' }, video: { type: 'string' }, model3d: { type: 'string' },
  seed_key: { type: 'string', unique: true },
}, { indexes: [{ fields: { place: 1, index: 1 }, unique: true }] });
export const Quiz = defineTable('Quiz', {
  place: { type: 'uuid', ref: 'Place', required: true, unique: true, onDelete: 'restrict' },
  seed_key: { type: 'string', unique: true },
});
// The deferred SQL answer FK permits inserting the ordered options in the same
// transaction as their question, while requiring an actual correct option at commit.
export const Question = defineTable('Question', {
  quiz: { type: 'uuid', ref: 'Quiz', required: true, onDelete: 'restrict' },
  index: { type: 'integer', required: true, min: 0, max: 4 },
  question: { type: 'string', required: true },
  correct_index: { type: 'integer', required: true, min: 0 },
}, { indexes: [{ fields: { quiz: 1, index: 1 }, unique: true }] });
export const Option = defineTable('Option', {
  question: { type: 'uuid', ref: 'Question', required: true, onDelete: 'restrict' },
  index: { type: 'integer', required: true, min: 0 },
  label: { type: 'string', required: true },
}, { indexes: [{ fields: { question: 1, index: 1 }, unique: true }] });
export type Place = InferRecord<typeof Place>;
export type Waypoint = InferRecord<typeof Waypoint>;
export type Quiz = InferRecord<typeof Quiz>;
export type Question = InferRecord<typeof Question>;
export type Option = InferRecord<typeof Option>;
