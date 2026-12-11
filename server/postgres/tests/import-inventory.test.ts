import { expect, test } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  extractFromMongo,
  extractFromSnapshotFile,
  writePrivateSnapshot,
} from '../src/import/source.js';
import { inventorySnapshot } from '../src/import/inventory.js';
import { convertSnapshot } from '../src/import/convert.js';
import { buildRedactedReport } from '../src/import/report.js';
import { createOwnedMongoSource } from './helpers/mongoSource.js';

test('import inventory read-only verification refuses writable credentials without changing source', async () => {
  const source = await createOwnedMongoSource();
  const options = { uri: source.uri, sourceId: source.dbName, consistencyMethod: 'isolated-fixture-snapshot' as const, requireTestNamespace: true };
  try {
    const before = await extractFromMongo(options);
    await expect(extractFromMongo({ ...options, probeReadOnly: true })).rejects.toThrow(/read.only|immutable snapshot/i);
    const after = await extractFromMongo(options);
    expect(after.digest).toBe(before.digest);
    expect(Object.keys(after.collections)).toEqual(Object.keys(before.collections));
  } finally {
    await source.cleanup();
  }
});

test('import inventory extracts complete owned Mongo source with hashes, detects unknown collections/fields, and leaves source unchanged', async () => {
  const source = await createOwnedMongoSource();
  try {
    await source.insertExtra('legacy_mystery_notes', { _id: 'extra-1', note: 'unmapped' });
    await source.insertExtra('roles', { _id: 'role-extra', name: 'extra-role', description: 'Extra', permissions: [], undocumented_flag: true });

    const before = await extractFromMongo({
      uri: source.uri,
      sourceId: 'synthetic-owned-mongo',
      consistencyMethod: 'isolated-fixture-snapshot',
      requireTestNamespace: true,
    });
    const report = inventorySnapshot(before);

    expect(report.unknownCollections).toEqual(['legacy_mystery_notes']);
    const rolesCol = report.collections.find((c) => c.name === 'roles')!;
    expect(rolesCol.unknownFields).toEqual(['undocumented_flag']);
    expect(report.collections.find((c) => c.name === 'users')?.redactedSecretFieldCounts).toMatchObject({
      password: 1,
      refreshToken: 1,
    });

    // Re-extracting confirms original bytes/hashes were never mutated.
    const after = await extractFromMongo({
      uri: source.uri,
      sourceId: 'synthetic-owned-mongo',
      consistencyMethod: 'isolated-fixture-snapshot',
      requireTestNamespace: true,
    });
    expect(after.digest).toBe(before.digest);
  } finally {
    await source.cleanup();
  }
});

test('import inventory rejects absent/implicit source and blocks mid-extraction snapshot mutation', async () => {
  await expect(
    extractFromMongo({ uri: undefined, sourceId: 'missing', consistencyMethod: 'maintenance-window' }),
  ).rejects.toThrow(/Explicit MongoDB source URI/);
  await expect(
    extractFromMongo({ uri: 'mongodb://127.0.0.1:27018/retained_prod', sourceId: 'unsafe', consistencyMethod: 'maintenance-window', requireTestNamespace: true }),
  ).rejects.toThrow(/aradhana_baseline_test/);

  const source = await createOwnedMongoSource();
  try {
    await expect(
      extractFromMongo({
        uri: source.uri,
        sourceId: 'mutated-during-read',
        consistencyMethod: 'isolated-fixture-snapshot',
        requireTestNamespace: true,
        betweenReadsHook: async () => {
          await source.insertExtra('roles', { _id: 'concurrent-write', name: 'raced', description: 'raced', permissions: [] });
        },
      }),
    ).rejects.toThrow(/consistency check failed/);
  } finally {
    await source.cleanup();
  }
});

test('import inventory preserves secrets in 0600 private snapshot while omitting all secrets from redacted reports', async () => {
  const source = await createOwnedMongoSource();
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aradhana-snap-'));
  try {
    const extracted = await extractFromMongo({
      uri: source.uri,
      sourceId: 'privacy-check',
      consistencyMethod: 'isolated-fixture-snapshot',
      requireTestNamespace: true,
    });
    const privatePath = path.join(tempDir, 'private-snapshot.json');
    const saved = writePrivateSnapshot(extracted, privatePath);
    expect(fs.statSync(privatePath).mode & 0o777).toBe(0o600);

    // Immutable file extraction verifies SHA-256 and retains sensitive data internally.
    const reloaded = extractFromSnapshotFile({ filePath: privatePath, expectedFileSha256: saved.fileSha256 });
    expect(reloaded.snapshot.digest).toBe(extracted.digest);
    expect(reloaded.snapshot.readOnlyVerification).toBe('immutable-snapshot-hash');
    expect(reloaded.snapshot.collections.users?.records[0]?.data.refreshToken).toBe('synthetic-secret-refresh-token-user');

    // Public redacted report must contain ZERO secret values.
    const inv = inventorySnapshot(reloaded.snapshot);
    const conv = convertSnapshot(reloaded.snapshot);
    const redacted = JSON.stringify(buildRedactedReport(inv, conv));
    for (const secret of [
      'synthetic-secret-refresh-token-user',
      'synthetic-secret-refresh-token-admin',
      'synthetic-secret-session-token-1',
      '$2b$10$syntheticUserPasswordHashValue',
      '$2b$10$syntheticAdminPasswordHashValue',
    ]) {
      expect(redacted).not.toContain(secret);
    }

    // Wrong digest fails closed.
    expect(() => extractFromSnapshotFile({ filePath: privatePath, expectedFileSha256: '0'.repeat(64) })).toThrow(/SHA-256 mismatch/);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
    await source.cleanup();
  }
});
