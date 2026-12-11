import { defineTable, type InferRecord } from 'express-file-cluster';

// One row per external provider identity ("google:<sub>"), linked to the User it signs in as.
export const OAuthAccount = defineTable('OAuthAccount', {
  key: { type: 'string', required: true, unique: true },
  provider: { type: 'string', required: true, enum: ['google'] },
  providerId: { type: 'string', required: true },
  email: { type: 'string' },
  user: { type: 'uuid', ref: 'User', required: true, onDelete: 'cascade' },
});

export type OAuthAccount = InferRecord<typeof OAuthAccount>;
