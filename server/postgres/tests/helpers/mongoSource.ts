import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { validateExplicitMongoSourceUri } from '../../src/import/source.js';

const require = createRequire(import.meta.url);

interface MongoClientLike {
  connect(): Promise<MongoClientLike>;
  db(name?: string): {
    collection(name: string): {
      insertMany(docs: Record<string, unknown>[]): Promise<unknown>;
      insertOne(doc: Record<string, unknown>): Promise<unknown>;
      deleteMany(filter: Record<string, unknown>): Promise<unknown>;
    };
    listCollections(filter?: Record<string, unknown>, opts?: { nameOnly?: boolean }): { toArray(): Promise<{ name: string }[]> };
  };
  close(): Promise<void>;
}

export interface OwnedMongoSource {
  readonly uri: string;
  readonly dbName: string;
  readonly owner: string;
  readonly ids: {
    userId: string;
    adminId: string;
    roleId: string;
    sessionId: string;
    placeId: string;
    startWpId: string;
    milestoneWpId: string;
    sideQuestWpId: string;
    quizId: string;
    progressId: string;
    attemptId: string;
    walletId: string;
  };
  insertExtra(collection: string, doc: Record<string, unknown>): Promise<void>;
  cleanup(): Promise<void>;
}

export function buildSyntheticSourceData() {
  const userId = '66a000000000000000000001';
  const adminId = '66a000000000000000000002';
  const roleId = '66a000000000000000000003';
  const sessionId = '66a000000000000000000004';
  const placeId = '66a000000000000000000010';
  const startWpId = '66a000000000000000000011';
  const milestoneWpId = '66a000000000000000000012';
  const sideQuestWpId = '66a000000000000000000013';
  const quizId = '66a000000000000000000020';
  const progressId = '66a000000000000000000030';
  const attemptId = '66a000000000000000000040';
  const walletId = '66a000000000000000000050';

  const questions = [0, 1, 2, 3, 4].map((idx) => ({
    question: `Synthetic Question ${idx + 1}?`,
    options: ['Alpha', 'Beta', 'Gamma'],
    correct_index: idx % 3,
  }));

  return {
    ids: {
      userId, adminId, roleId, sessionId, placeId,
      startWpId, milestoneWpId, sideQuestWpId, quizId,
      progressId, attemptId, walletId,
    },
    collections: {
      users: [
        {
          _id: userId,
          name: 'Synthetic Visitor',
          email: 'shared-contact@example.invalid',
          password: '$2b$10$syntheticUserPasswordHashValue000000000000000000000000',
          role: 'user',
          milestones: [{ name: 'Synthetic Milestone Gate', earned_at: '2026-12-01T10:00:00.000Z' }],
          avatar: 'https://example.invalid/avatar.png',
          isVerified: true,
          isActive: true,
          refreshToken: 'synthetic-secret-refresh-token-user',
          refreshTokenExpiry: '2027-01-01T00:00:00.000Z',
          createdAt: '2026-12-01T09:00:00.000Z',
          updatedAt: '2026-12-01T10:05:00.000Z',
        },
      ],
      admins: [
        {
          _id: adminId,
          name: 'Synthetic Admin',
          // Same email as User is explicitly allowed under SEPARATE account ownership.
          email: 'shared-contact@example.invalid',
          password: '$2b$10$syntheticAdminPasswordHashValue00000000000000000000000',
          role: 'admin',
          permissions: ['*'],
          isActive: true,
          refreshToken: 'synthetic-secret-refresh-token-admin',
          refreshTokenExpiry: '2027-01-01T00:00:00.000Z',
        },
      ],
      roles: [
        { _id: roleId, name: 'curator', description: 'Heritage curator', permissions: ['places:write'] },
      ],
      sessions: [
        {
          _id: sessionId,
          userId,
          token: 'synthetic-secret-session-token-1',
          ip: '127.0.0.1',
          userAgent: 'SyntheticBrowser/1.0',
          expiresAt: '2027-01-01T00:00:00.000Z',
          isActive: true,
        },
      ],
      visitingplaces: [
        {
          _id: placeId,
          name: 'Synthetic Courtyard',
          description: 'Synthetic heritage courtyard',
          lat: '27.702247',
          long: '85.346473',
          badge: 'https://example.invalid/badge.png',
          visit_threshold_meters: 10,
          visitor_count: 1,
        },
      ],
      visitingroutes: [
        {
          _id: startWpId,
          visiting_place_id: placeId,
          name: 'Entrance Gate',
          description: 'Start point',
          type: 'start',
          coordinates: { lat: '27.702018', long: '85.348198' },
          media: 'https://example.invalid/start.png',
          index: 0,
        },
        {
          _id: milestoneWpId,
          visiting_place_id: placeId,
          name: 'Synthetic Milestone Gate',
          description: 'Milestone checkpoint',
          type: 'milestone',
          // Equal coordinates to start point at a distinct order — must stay separate!
          coordinates: { lat: '27.702018', long: '85.348198' },
          video: 'https://example.invalid/story.mp4',
          index: 1,
        },
        {
          _id: sideQuestWpId,
          visiting_place_id: placeId,
          name: 'Synthetic Side Quest',
          description: 'Side quest checkpoint',
          type: 'side_quest',
          coordinates: { lat: '27.702100', long: '85.348000' },
          video: 'https://example.invalid/quest.mp4',
          index: 2,
        },
      ],
      quizzes: [
        { _id: quizId, visiting_place_id: placeId, questions },
      ],
      userprogresses: [
        {
          _id: progressId,
          user_id: userId,
          visiting_place_id: placeId,
          route_progress: [
            { route_id: startWpId, route_index: 0, visited: true },
            { route_id: milestoneWpId, route_index: 1, visited: true },
            { route_id: sideQuestWpId, route_index: 2, visited: true },
          ],
          createdAt: '2026-12-01T09:30:00.000Z',
          updatedAt: '2026-12-01T10:00:00.000Z',
        },
      ],
      quizattempts: [
        {
          _id: attemptId,
          user_id: userId,
          quiz_id: quizId,
          answers: [0, 1, 2, 0, 1],
          correct_count: 5,
          points: 35,
        },
      ],
      arpoints: [
        {
          _id: walletId,
          user_id: userId,
          total: 60, // 10 + 25 + 20 + 35 - 30 = 60
          entries: [
            { source: 'milestone', ref_id: milestoneWpId, label: 'Synthetic Milestone Gate', points: 10, earned_at: '2026-12-01T10:00:00.000Z' },
            { source: 'side_quest', ref_id: sideQuestWpId, label: 'Synthetic Side Quest', points: 25, earned_at: '2026-12-01T10:02:00.000Z' },
            { source: 'place_complete', ref_id: placeId, label: 'Completed Synthetic Courtyard', points: 20, earned_at: '2026-12-01T10:03:00.000Z' },
            { source: 'quiz', ref_id: quizId, label: 'Quiz · Synthetic Courtyard', points: 35, earned_at: '2026-12-01T10:04:00.000Z' },
            { source: 'redeem', ref_id: 'canteen-tea:4', label: 'Redeemed Canteen tea voucher', points: -30, earned_at: '2026-12-01T10:05:00.000Z' },
          ],
        },
      ],
    },
  };
}

export async function createOwnedMongoSource(
  mutate?: (collections: ReturnType<typeof buildSyntheticSourceData>['collections']) => void,
): Promise<OwnedMongoSource> {
  const baseUrl = validateExplicitMongoSourceUri(process.env.ARADHANA_TEST_MONGO_URI, true);
  const owner = randomUUID().replaceAll('-', '');
  const dbName = `aradhana_baseline_test_${owner}`;
  const url = new URL(baseUrl.href);
  url.pathname = `/${dbName}`;

  const data = buildSyntheticSourceData();
  mutate?.(data.collections);

  const { MongoClient } = require('mongodb') as {
    MongoClient: new (uri: string, opts?: Record<string, unknown>) => MongoClientLike;
  };
  const client = new MongoClient(url.href, { serverSelectionTimeoutMS: 3_000, connectTimeoutMS: 3_000, maxPoolSize: 2 });
  await client.connect();
  try {
    const db = client.db(dbName);
    await db.collection('_baseline_owners').insertOne({ owner, database: dbName });
    for (const [name, docs] of Object.entries(data.collections)) {
      if (docs.length > 0) {
        await db.collection(name).insertMany(docs.map((doc) => ({ ...doc, _baselineOwner: owner })));
      }
    }
  } finally {
    await client.close();
  }

  return {
    uri: url.href,
    dbName,
    owner,
    ids: data.ids,
    async insertExtra(collection, doc) {
      const c = new MongoClient(url.href, { serverSelectionTimeoutMS: 3_000, connectTimeoutMS: 3_000, maxPoolSize: 2 });
      await c.connect();
      try {
        await c.db(dbName).collection(collection).insertOne({ ...doc, _baselineOwner: owner });
      } finally {
        await c.close();
      }
    },
    async cleanup() {
      const c = new MongoClient(url.href, { serverSelectionTimeoutMS: 3_000, connectTimeoutMS: 3_000, maxPoolSize: 2 });
      await c.connect();
      try {
        const db = c.db(dbName);
        const cols = await db.listCollections({}, { nameOnly: true }).toArray();
        for (const col of cols) {
          if (col.name.startsWith('system.')) continue;
          if (col.name === '_baseline_owners') {
            await db.collection(col.name).deleteMany({ owner, database: dbName });
          } else {
            await db.collection(col.name).deleteMany({ _baselineOwner: owner });
          }
        }
      } finally {
        await c.close();
      }
    },
  };
}
