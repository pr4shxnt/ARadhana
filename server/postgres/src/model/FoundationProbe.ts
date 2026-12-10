import { defineTable, type InferRecord } from 'express-file-cluster';

export const FoundationProbe = defineTable('FoundationProbe', {
  latitude: { type: 'number', required: true, min: -90, max: 90 },
  longitude: { type: 'number', required: true, min: -180, max: 180 },
});
export type FoundationProbe = InferRecord<typeof FoundationProbe>;
