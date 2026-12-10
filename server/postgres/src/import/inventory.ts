import type { SourceSnapshot } from './source.js';

export const KNOWN_SOURCE_FIELDS: Record<string, ReadonlySet<string>> = {
  users: new Set([
    '_id', '__v', 'createdAt', 'updatedAt', 'name', 'email', 'password', 'role',
    'milestones', 'avatar', 'isVerified', 'isActive', 'verifyToken',
    'resetToken', 'resetTokenExpiry', 'refreshToken', 'refreshTokenExpiry', '_baselineOwner',
  ]),
  admins: new Set([
    '_id', '__v', 'createdAt', 'updatedAt', 'name', 'email', 'password', 'role',
    'permissions', 'isActive', 'resetToken', 'resetTokenExpiry',
    'refreshToken', 'refreshTokenExpiry', '_baselineOwner',
  ]),
  sessions: new Set([
    '_id', '__v', 'createdAt', 'updatedAt', 'userId', 'token', 'ip', 'userAgent',
    'expiresAt', 'isActive', '_baselineOwner',
  ]),
  roles: new Set([
    '_id', '__v', 'createdAt', 'updatedAt', 'name', 'description', 'permissions', '_baselineOwner',
  ]),
  visitingplaces: new Set([
    '_id', '__v', 'createdAt', 'updatedAt', 'name', 'description', 'lat', 'long',
    'badge', 'visit_threshold_meters', 'visitor_count', '_baselineOwner',
  ]),
  visitingroutes: new Set([
    '_id', '__v', 'createdAt', 'updatedAt', 'coordinates', 'type', 'description',
    'name', 'visiting_place_id', 'media', 'video', 'model3d', 'index', '_baselineOwner',
  ]),
  quizzes: new Set([
    '_id', '__v', 'createdAt', 'updatedAt', 'visiting_place_id', 'questions', '_baselineOwner',
  ]),
  quizes: new Set([
    '_id', '__v', 'createdAt', 'updatedAt', 'visiting_place_id', 'questions', '_baselineOwner',
  ]),
  userprogresses: new Set([
    '_id', '__v', 'createdAt', 'updatedAt', 'user_id', 'visiting_place_id',
    'route_progress', '_baselineOwner',
  ]),
  quizattempts: new Set([
    '_id', '__v', 'createdAt', 'updatedAt', 'user_id', 'quiz_id', 'answers',
    'correct_count', 'points', '_baselineOwner',
  ]),
  arpoints: new Set([
    '_id', '__v', 'createdAt', 'updatedAt', 'user_id', 'total', 'entries', '_baselineOwner',
  ]),
};

export const SECRET_FIELD_NAMES = new Set([
  'password',
  'refreshToken',
  'resetToken',
  'verifyToken',
  'token',
  'secret',
]);

export interface CollectionInventory {
  name: string;
  known: boolean;
  count: number;
  digest: string;
  fields: string[];
  unknownFields: string[];
  redactedSecretFieldCounts: Record<string, number>;
}

export interface InventoryReport {
  schemaVersion: '1.0.0';
  sourceId: string;
  sourceMode: 'mongo' | 'snapshot';
  sourceLocationRedacted: string;
  capturedAt: string;
  consistencyMethod: string;
  readOnlyVerification: string;
  snapshotDigest: string;
  totalCollections: number;
  totalRecords: number;
  unknownCollections: string[];
  collections: CollectionInventory[];
}

export function redactRecordForReport(value: unknown): unknown {
  if (value === null || value === undefined || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => redactRecordForReport(item));
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (SECRET_FIELD_NAMES.has(key)) {
      out[key] = val === null || val === undefined || val === '' ? val : '[redacted]';
    } else {
      out[key] = redactRecordForReport(val);
    }
  }
  return out;
}

export function inventorySnapshot(snapshot: SourceSnapshot): InventoryReport {
  const collections: CollectionInventory[] = [];
  const unknownCollections: string[] = [];
  let totalRecords = 0;

  for (const name of Object.keys(snapshot.collections).sort()) {
    const col = snapshot.collections[name]!;
    totalRecords += col.count;
    const knownSchema = KNOWN_SOURCE_FIELDS[name];
    const known = knownSchema !== undefined;
    if (!known && name !== '_baseline_owners') {
      unknownCollections.push(name);
    }

    const fieldSet = new Set<string>();
    const unknownSet = new Set<string>();
    const secretCounts: Record<string, number> = {};

    for (const record of col.records) {
      for (const [key, val] of Object.entries(record.data)) {
        fieldSet.add(key);
        if (known && !knownSchema.has(key)) {
          unknownSet.add(key);
        }
        if (SECRET_FIELD_NAMES.has(key) && val !== undefined && val !== null && val !== '') {
          secretCounts[key] = (secretCounts[key] ?? 0) + 1;
        }
      }
    }

    collections.push({
      name,
      known,
      count: col.count,
      digest: col.digest,
      fields: [...fieldSet].sort(),
      unknownFields: [...unknownSet].sort(),
      redactedSecretFieldCounts: secretCounts,
    });
  }

  return {
    schemaVersion: '1.0.0',
    sourceId: snapshot.sourceId,
    sourceMode: snapshot.sourceMode,
    sourceLocationRedacted: snapshot.sourceLocationRedacted,
    capturedAt: snapshot.capturedAt,
    consistencyMethod: snapshot.consistencyMethod,
    readOnlyVerification: snapshot.readOnlyVerification,
    snapshotDigest: snapshot.digest,
    totalCollections: collections.length,
    totalRecords,
    unknownCollections,
    collections,
  };
}
