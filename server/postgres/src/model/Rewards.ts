import { defineTable, type InferRecord } from 'express-file-cluster';

export const Wallet = defineTable('Wallet', {
  user: { type: 'uuid', ref: 'User', required: true, unique: true, onDelete: 'restrict' },
  total: { type: 'integer', required: true, min: 0, default: 0 },
});
export const Redemption = defineTable('Redemption', {
  user: { type: 'uuid', ref: 'User', required: true, onDelete: 'restrict' },
  request_key: { type: 'string', required: true },
  catalog_id: { type: 'string', required: true },
  label: { type: 'string', required: true },
  cost: { type: 'integer', required: true, min: 1 },
  redeemed_at: { type: 'date', required: true },
}, { indexes: [{ fields: { user: 1, request_key: 1 }, unique: true }] });
export const RewardEvent = defineTable('RewardEvent', {
  user: { type: 'uuid', ref: 'User', required: true, onDelete: 'restrict' },
  event_key: { type: 'string', required: true },
  kind: { type: 'string', required: true, enum: ['quiz', 'side_quest', 'milestone', 'place_complete', 'redeem'] },
  visit: { type: 'uuid', ref: 'Visit', onDelete: 'restrict' },
  attempt: { type: 'uuid', ref: 'QuizAttempt', onDelete: 'restrict' },
  place: { type: 'uuid', ref: 'Place', onDelete: 'restrict' },
  redemption: { type: 'uuid', ref: 'Redemption', onDelete: 'restrict' },
  label: { type: 'string', required: true },
  points: { type: 'integer', required: true },
  earned_at: { type: 'date', required: true },
}, { indexes: [{ fields: { user: 1, event_key: 1 }, unique: true }] });
export type Wallet = InferRecord<typeof Wallet>;
export type Redemption = InferRecord<typeof Redemption>;
export type RewardEvent = InferRecord<typeof RewardEvent>;
