import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

export type ConsistencyMethod =
  | 'immutable-export'
  | 'maintenance-window'
  | 'isolated-fixture-snapshot'
  | 'read-only-replica';

export type ReadOnlyVerification =
  | 'immutable-snapshot-hash'
  | 'principal-denied-write'
  | 'declared-read-only-window';

export interface SourceRecord {
  id: string;
  hash: string;
  data: Record<string, unknown>;
}

export interface SourceCollectionSnapshot {
  name: string;
  count: number;
  digest: string;
  records: SourceRecord[];
}

export interface SourceSnapshot {
  schemaVersion: '1.0.0';
  sourceId: string;
  sourceMode: 'mongo' | 'snapshot';
  sourceLocationRedacted: string;
  capturedAt: string;
  consistencyMethod: ConsistencyMethod;
  readOnlyVerification: ReadOnlyVerification;
  digest: string;
  collections: Record<string, SourceCollectionSnapshot>;
}

export function redactUri(raw: string): string {
  try {
    const parsed = new URL(raw);
    if (parsed.username || parsed.password) {
      parsed.username = parsed.username ? '[redacted]' : '';
      parsed.password = parsed.password ? '[redacted]' : '';
    }
    return parsed.href;
  } catch {
    return '[redacted-uri]';
  }
}

function normalizeValue(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') {
    // Handle BSON ObjectId / Decimal128 / Binary cleanly without importing mongoose.
    const tagged = value as { _bsontype?: string; toHexString?: () => string; toString?: () => string };
    if (tagged._bsontype === 'ObjectId' && typeof tagged.toHexString === 'function') {
      return tagged.toHexString();
    }
    if (tagged._bsontype && typeof tagged.toString === 'function') {
      return tagged.toString();
    }
    if (Array.isArray(value)) {
      return value.map((item) => normalizeValue(item));
    }
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) out[key] = normalizeValue(v);
    }
    return out;
  }
  return value;
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(normalizeValue(value));
}

export function sha256(input: string | Buffer): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function validateExplicitMongoSourceUri(input: string | undefined, requireTestNamespace = false): URL {
  if (!input || !input.trim()) {
    throw new Error('Explicit MongoDB source URI is required; application .env fallback is forbidden');
  }
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new Error('Invalid MongoDB source URI');
  }
  if (url.protocol !== 'mongodb:' && url.protocol !== 'mongodb+srv:') {
    throw new Error('Source URI must use mongodb: or mongodb+srv: protocol');
  }
  if (!url.pathname || url.pathname === '/') {
    throw new Error('Source URI must name an explicit database');
  }
  if (requireTestNamespace) {
    if (url.protocol !== 'mongodb:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
      throw new Error('Test source URI must target loopback mongodb://');
    }
    if (!/^\/aradhana_baseline_test(?:_[a-z0-9]+)*$/.test(url.pathname)) {
      throw new Error('Test source URI must stay inside the aradhana_baseline_test namespace');
    }
  }
  return url;
}

function buildCollectionSnapshot(name: string, rawDocs: Record<string, unknown>[]): SourceCollectionSnapshot {
  const records: SourceRecord[] = rawDocs.map((raw, idx) => {
    const normalized = normalizeValue(raw) as Record<string, unknown>;
    const rawId = normalized._id ?? normalized.id ?? `__ordinal_${idx}`;
    const id = typeof rawId === 'string' ? rawId : String(rawId);
    const hash = sha256(canonicalJson(normalized));
    return { id, hash, data: normalized };
  });
  records.sort((a, b) => a.id.localeCompare(b.id) || a.hash.localeCompare(b.hash));
  const digest = sha256(canonicalJson(records.map((r) => ({ id: r.id, hash: r.hash }))));
  return { name, count: records.length, digest, records };
}

export function computeSnapshotDigest(collections: Record<string, SourceCollectionSnapshot>): string {
  const ordered = Object.keys(collections)
    .sort()
    .map((name) => ({ name, count: collections[name]!.count, digest: collections[name]!.digest }));
  return sha256(canonicalJson(ordered));
}

interface MongoCursorLike {
  toArray(): Promise<Record<string, unknown>[]>;
}
interface MongoCollectionLike {
  find(filter: Record<string, unknown>): MongoCursorLike;
  insertOne(doc: Record<string, unknown>): Promise<unknown>;
}
interface MongoDbLike {
  databaseName: string;
  listCollections(filter?: Record<string, unknown>, options?: { nameOnly?: boolean }): { toArray(): Promise<{ name: string }[]> };
  collection(name: string): MongoCollectionLike;
}
interface MongoClientLike {
  connect(): Promise<MongoClientLike>;
  db(name?: string): MongoDbLike;
  close(): Promise<void>;
}

export interface ExtractMongoOptions {
  uri: string | undefined;
  sourceId: string;
  consistencyMethod: ConsistencyMethod;
  requireTestNamespace?: boolean;
  probeReadOnly?: boolean;
  /** Optional test hook invoked between first and verification read to simulate concurrent source mutation. */
  betweenReadsHook?: () => Promise<void>;
}

export async function extractFromMongo(options: ExtractMongoOptions): Promise<SourceSnapshot> {
  if (!options.sourceId || !options.sourceId.trim()) {
    throw new Error('Explicit sourceId is required for extraction');
  }
  const url = validateExplicitMongoSourceUri(options.uri, options.requireTestNamespace ?? false);
  // A write-denial probe cannot establish read-only access without risking a
  // committed source write. Until effective privileges can be verified without
  // mutation, require the immutable snapshot route for this requested guarantee.
  if (options.probeReadOnly) {
    throw new Error('Non-mutating read-only principal verification is unavailable; use an immutable snapshot');
  }
  const { MongoClient } = require('mongodb') as {
    MongoClient: new (uri: string, opts?: Record<string, unknown>) => MongoClientLike;
  };
  const client = new MongoClient(url.href, {
    serverSelectionTimeoutMS: 3_000,
    connectTimeoutMS: 3_000,
    socketTimeoutMS: 10_000,
    maxPoolSize: 2,
  });

  await client.connect();
  try {
    const db = client.db(url.pathname.slice(1));
    const readOnlyVerification: ReadOnlyVerification = 'declared-read-only-window';

    const readAll = async (): Promise<Record<string, SourceCollectionSnapshot>> => {
      const listed = await db.listCollections({}, { nameOnly: true }).toArray();
      const names = listed
        .map((c) => c.name)
        .filter((name) => !name.startsWith('system.'))
        .sort();
      const result: Record<string, SourceCollectionSnapshot> = {};
      for (const name of names) {
        const docs = await db.collection(name).find({}).toArray();
        result[name] = buildCollectionSnapshot(name, docs);
      }
      return result;
    };

    const capturedAt = new Date().toISOString();
    const first = await readAll();
    const firstDigest = computeSnapshotDigest(first);

    await options.betweenReadsHook?.();

    const verify = await readAll();
    const verifyDigest = computeSnapshotDigest(verify);
    if (firstDigest !== verifyDigest) {
      throw new Error(
        `Source snapshot consistency check failed: digest changed during extraction (${firstDigest.slice(0, 12)} -> ${verifyDigest.slice(0, 12)})`,
      );
    }

    return {
      schemaVersion: '1.0.0',
      sourceId: options.sourceId.trim(),
      sourceMode: 'mongo',
      sourceLocationRedacted: redactUri(url.href),
      capturedAt,
      consistencyMethod: options.consistencyMethod,
      readOnlyVerification,
      digest: firstDigest,
      collections: first,
    };
  } finally {
    await client.close();
  }
}

export interface SnapshotFilePayload {
  sourceId: string;
  capturedAt: string;
  consistencyMethod: ConsistencyMethod;
  collections: Record<string, Record<string, unknown>[]>;
}

export interface ExtractSnapshotFileOptions {
  filePath: string | undefined;
  expectedFileSha256?: string;
}

export function extractFromSnapshotFile(options: ExtractSnapshotFileOptions): {
  snapshot: SourceSnapshot;
  fileSha256: string;
} {
  if (!options.filePath || !options.filePath.trim()) {
    throw new Error('Explicit immutable snapshot filePath is required');
  }
  const absPath = path.resolve(options.filePath);
  if (!fs.existsSync(absPath)) {
    throw new Error(`Snapshot file does not exist: ${absPath}`);
  }
  const beforeBytes = fs.readFileSync(absPath);
  const beforeHash = sha256(beforeBytes);
  if (options.expectedFileSha256 && beforeHash !== options.expectedFileSha256) {
    throw new Error(`Snapshot file SHA-256 mismatch: expected ${options.expectedFileSha256}, got ${beforeHash}`);
  }

  const parsed = JSON.parse(beforeBytes.toString('utf8')) as Partial<SnapshotFilePayload>;
  if (
    !parsed ||
    typeof parsed.sourceId !== 'string' ||
    !parsed.sourceId.trim() ||
    typeof parsed.capturedAt !== 'string' ||
    !parsed.collections ||
    typeof parsed.collections !== 'object' ||
    Array.isArray(parsed.collections)
  ) {
    throw new Error('Invalid snapshot file format: sourceId, capturedAt, and collections map are required');
  }

  const collections: Record<string, SourceCollectionSnapshot> = {};
  for (const name of Object.keys(parsed.collections).sort()) {
    const docs = parsed.collections[name];
    if (!Array.isArray(docs)) {
      throw new Error(`Invalid snapshot collection "${name}": expected array of records`);
    }
    collections[name] = buildCollectionSnapshot(name, docs);
  }

  const afterHash = sha256(fs.readFileSync(absPath));
  if (afterHash !== beforeHash) {
    throw new Error('Snapshot file mutated while reading');
  }

  return {
    fileSha256: beforeHash,
    snapshot: {
      schemaVersion: '1.0.0',
      sourceId: parsed.sourceId.trim(),
      sourceMode: 'snapshot',
      sourceLocationRedacted: path.basename(absPath),
      capturedAt: parsed.capturedAt,
      consistencyMethod: parsed.consistencyMethod ?? 'immutable-export',
      readOnlyVerification: 'immutable-snapshot-hash',
      digest: computeSnapshotDigest(collections),
      collections,
    },
  };
}

/**
 * Persist full sensitive-field-bearing snapshot strictly with owner-only 0600 permissions.
 */
export function writePrivateSnapshot(snapshot: SourceSnapshot, destPath: string): { filePath: string; fileSha256: string } {
  const absPath = path.resolve(destPath);
  fs.mkdirSync(path.dirname(absPath), { recursive: true, mode: 0o700 });
  const payload: SnapshotFilePayload = {
    sourceId: snapshot.sourceId,
    capturedAt: snapshot.capturedAt,
    consistencyMethod: snapshot.consistencyMethod,
    collections: Object.fromEntries(
      Object.entries(snapshot.collections).map(([name, col]) => [name, col.records.map((r) => r.data)]),
    ),
  };
  const body = JSON.stringify(payload, null, 2);
  // Exclusive creation refuses existing files, symlinks and hardlink aliases.
  const fd = fs.openSync(absPath, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_NOFOLLOW, 0o600);
  try {
    fs.fchmodSync(fd, 0o600);
    fs.writeFileSync(fd, body);
  } finally { fs.closeSync(fd); }
  return { filePath: absPath, fileSha256: sha256(body) };
}
