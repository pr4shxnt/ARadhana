import { describe, expect, test } from 'vitest';
import { createOwnedMongoSource } from './helpers/mongoSource.js';
import { migrated, efc } from './helpers/schema.js';
import { connectTarget } from './helpers/target.js';
import { extractFromMongo } from '../src/import/source.js';
import { convertSnapshot } from '../src/import/convert.js';
import { applyConversionPlan, cleanupImportOwnedRows, ImportError } from '../src/import/apply.js';

describe('import recovery, retries, concurrency, and owned cleanup', () => {
  test('import recovery guarantees idempotent reruns and rejects changed source snapshots', async () => {
    const mongo = await createOwnedMongoSource();
    const pg = await migrated();
    try {
      const snap1 = await extractFromMongo({
        uri: mongo.uri,
        sourceId: mongo.dbName,
        consistencyMethod: 'isolated-fixture-snapshot',
        requireTestNamespace: true,
      });
      const plan1 = convertSnapshot(snap1);

      const first = await applyConversionPlan(pg.url, plan1);
      expect(first.mode).toBe('applied');
      expect(first.reconciliation.passed).toBe(true);

      // Identical rerun reuses existing manifest & rows with zero duplicates.
      const second = await applyConversionPlan(pg.url, plan1);
      expect(second.mode).toBe('idempotent_reuse');
      expect(second.manifestId).toBe(first.manifestId);
      expect(Number((await pg.db.query(`SELECT count(*)::int AS n FROM users`)).rows[0]?.n)).toBe(1);
      expect(Number((await pg.db.query(`SELECT count(*)::int AS n FROM rewardevents`)).rows[0]?.n)).toBe(5);
      expect(Number((await pg.db.query(`SELECT count(*)::int AS n FROM legacymaps`)).rows[0]?.n)).toBe(12);

      // Mutate Mongo source -> snapshot digest changes -> reuse MUST be rejected without altering target.
      await mongo.insertExtra('roles', {
        _id: '66a000000000000000000099',
        name: 'auditor',
        description: 'Added after import',
        permissions: ['read'],
      });
      const snap2 = await extractFromMongo({
        uri: mongo.uri,
        sourceId: mongo.dbName,
        consistencyMethod: 'isolated-fixture-snapshot',
        requireTestNamespace: true,
      });
      expect(snap2.digest).not.toBe(snap1.digest);
      const plan2 = convertSnapshot(snap2);
      await expect(applyConversionPlan(pg.url, plan2)).rejects.toMatchObject({
        name: 'ImportError',
        code: 'SOURCE_SNAPSHOT_CHANGED',
      });
      expect(Number((await pg.db.query(`SELECT count(*)::int AS n FROM roles`)).rows[0]?.n)).toBe(1);
    } finally {
      await pg.close();
      await mongo.cleanup();
    }
  });

  test('import recovery blocks competing active locks and unexpired leases, and resumes expired killed-worker leases safely', async () => {
    const mongo = await createOwnedMongoSource();
    const pg = await migrated();
    const competingLockHolder = await connectTarget(pg.url);
    try {
      const snap = await extractFromMongo({
        uri: mongo.uri,
        sourceId: mongo.dbName,
        consistencyMethod: 'isolated-fixture-snapshot',
        requireTestNamespace: true,
      });
      const plan = convertSnapshot(snap);

      // 1. Active advisory lock held by a competing worker -> immediately rejected without stealing or duplicating.
      const lockKey = `aradhana_pg_import:${pg.schema}:${plan.sourceId}`;
      const locked = await competingLockHolder.query(`SELECT pg_try_advisory_lock(hashtext($1)) AS acquired`, [lockKey]);
      expect(locked.rows[0]?.acquired).toBe(true);

      await expect(applyConversionPlan(pg.url, plan, { ownerId: 'worker-b' })).rejects.toMatchObject({
        name: 'ImportError',
        code: 'CONCURRENT_IMPORT_ACTIVE',
      });
      expect(Number((await pg.db.query(`SELECT count(*)::int AS n FROM importmanifests`)).rows[0]?.n)).toBe(0);

      await competingLockHolder.query(`SELECT pg_advisory_unlock(hashtext($1))`, [lockKey]);

      // 2. Simulated crashed/active worker manifest with unexpired lease -> refused by another owner.
      const futureIso = new Date(Date.now() + 300_000).toISOString();
      const insertedManifest = (
        await pg.db.query(
          `INSERT INTO importmanifests (source, snapshot_digest, captured_at, status, counts, provenance, "createdAt", "updatedAt")
           VALUES ($1, $2, $3, 'staged', $4::jsonb, $5::jsonb, now(), now()) RETURNING id`,
          [
            plan.sourceId,
            plan.snapshotDigest,
            plan.capturedAt,
            JSON.stringify(plan.expectedCounts),
            JSON.stringify({ phase: 'importing', ownerId: 'worker-alive', leaseExpiresAt: futureIso }),
          ],
        )
      ).rows[0]!;

      await expect(applyConversionPlan(pg.url, plan, { ownerId: 'worker-other' })).rejects.toMatchObject({
        name: 'ImportError',
        code: 'ACTIVE_IMPORT_LEASE',
      });

      // 3. Expire the dead worker's lease -> new owner deterministically resumes and reconciles cleanly.
      const pastIso = new Date(Date.now() - 60_000).toISOString();
      await pg.db.query(
        `UPDATE importmanifests SET provenance = $2::jsonb WHERE id = $1`,
        [
          insertedManifest.id,
          JSON.stringify({ phase: 'importing', ownerId: 'worker-killed', leaseExpiresAt: pastIso }),
        ],
      );

      const resumed = await applyConversionPlan(pg.url, plan, { ownerId: 'worker-recovery' });
      expect(resumed.mode).toBe('resumed');
      expect(resumed.manifestId).toBe(String(insertedManifest.id));
      expect(resumed.reconciliation.passed).toBe(true);
    } finally {
      await competingLockHolder.end().catch(() => {});
      await pg.close();
      await mongo.cleanup();
    }
  });

  test('import recovery rolls back injected mid-transaction failures, marks manifest failed, preserves source, and resumes deterministically', async () => {
    const mongo = await createOwnedMongoSource();
    const pg = await migrated();
    try {
      const before = await extractFromMongo({
        uri: mongo.uri,
        sourceId: mongo.dbName,
        consistencyMethod: 'isolated-fixture-snapshot',
        requireTestNamespace: true,
      });
      const plan = convertSnapshot(before);

      // 1. Inject failure mid-roles transaction -> entire roles tx rolls back (0 roles, 0 maps), manifest = failed.
      await expect(applyConversionPlan(pg.url, plan, { injectFailureAt: 'roles:mid' })).rejects.toThrow(ImportError);
      expect(Number((await pg.db.query(`SELECT count(*)::int AS n FROM roles`)).rows[0]?.n)).toBe(0);
      expect(Number((await pg.db.query(`SELECT count(*)::int AS n FROM legacymaps`)).rows[0]?.n)).toBe(0);
      const afterRolesFail = (await pg.db.query(`SELECT id, status, provenance FROM importmanifests`)).rows[0]!;
      expect(afterRolesFail.status).toBe('failed');
      expect((afterRolesFail.provenance as Record<string, unknown>).failedStep).toBe('roles');

      // 2. Resume and inject failure after places commit -> roles..places durable, manifest = failed (not reconciled).
      await expect(applyConversionPlan(pg.url, plan, { injectFailureAt: 'places:after' })).rejects.toThrow(ImportError);
      expect(Number((await pg.db.query(`SELECT count(*)::int AS n FROM places`)).rows[0]?.n)).toBe(1);
      expect(Number((await pg.db.query(`SELECT count(*)::int AS n FROM waypoints`)).rows[0]?.n)).toBe(0);
      const placeIdAfterPartial = String((await pg.db.query(`SELECT id FROM places`)).rows[0]!.id);

      // 3. Resume and inject failure mid-ledger transaction -> redemptions & rewardevents roll back atomically (0 partial rows!).
      await expect(applyConversionPlan(pg.url, plan, { injectFailureAt: 'ledger:mid' })).rejects.toThrow(ImportError);
      expect(Number((await pg.db.query(`SELECT count(*)::int AS n FROM redemptions`)).rows[0]?.n)).toBe(0);
      expect(Number((await pg.db.query(`SELECT count(*)::int AS n FROM rewardevents`)).rows[0]?.n)).toBe(0);
      const afterLedgerFail = (await pg.db.query(`SELECT status, provenance FROM importmanifests WHERE id = $1`, [afterRolesFail.id])).rows[0]!;
      expect(afterLedgerFail.status).toBe('failed');
      expect((afterLedgerFail.provenance as Record<string, unknown>).failedStep).toBe('ledger');

      // 4. Final clean resume -> reuses exact earlier UUIDs, writes remaining ledger/archives, reconciles 100%, source unchanged.
      const finalRes = await applyConversionPlan(pg.url, plan, {
        verifySourceAfter: async () => {
          const after = await extractFromMongo({
            uri: mongo.uri,
            sourceId: mongo.dbName,
            consistencyMethod: 'isolated-fixture-snapshot',
            requireTestNamespace: true,
          });
          return after.digest;
        },
      });
      expect(finalRes.mode).toBe('resumed');
      expect(finalRes.manifestId).toBe(String(afterRolesFail.id));
      expect(finalRes.reconciliation.passed).toBe(true);
      expect(finalRes.reconciliation.sourceUnchanged).toBe(true);
      expect(String((await pg.db.query(`SELECT id FROM places`)).rows[0]!.id)).toBe(placeIdAfterPartial);
      expect(Number((await pg.db.query(`SELECT count(*)::int AS n FROM rewardevents`)).rows[0]?.n)).toBe(5);
    } finally {
      await pg.close();
      await mongo.cleanup();
    }
  });

  test('import recovery cleanup removes only import-owned rows while preserving seeded content and rejecting foreign cleanup', async () => {
    const mongo = await createOwnedMongoSource();
    const pg = await migrated();
    try {
      // Seed content first (rows with seed_key IS NOT NULL).
      await efc(pg.url, ['seed', 'content']);
      const seededPlaceCount = Number((await pg.db.query(`SELECT count(*)::int AS n FROM places WHERE seed_key IS NOT NULL`)).rows[0]?.n);
      expect(seededPlaceCount).toBe(2);

      // Refusing cleanup when no owned manifest exists.
      await expect(cleanupImportOwnedRows(pg.url, 'nonexistent-source')).rejects.toMatchObject({
        name: 'ImportError',
        code: 'NO_OWNED_MANIFEST',
      });

      // Import synthetic source alongside seeded content.
      const snap = await extractFromMongo({
        uri: mongo.uri,
        sourceId: mongo.dbName,
        consistencyMethod: 'isolated-fixture-snapshot',
        requireTestNamespace: true,
      });
      const plan = convertSnapshot(snap);
      const applied = await applyConversionPlan(pg.url, plan);
      expect(applied.reconciliation.passed).toBe(true);
      expect(Number((await pg.db.query(`SELECT count(*)::int AS n FROM places`)).rows[0]?.n)).toBe(3);

      // Cleanup deletes ONLY import-owned rows; seeded tours remain intact.
      const importedUser = (await pg.db.query(`SELECT "user" FROM legacymaps WHERE entity='User'`)).rows[0]!.user;
      const seededWaypoint = (await pg.db.query(`SELECT id,type FROM waypoints WHERE seed_key IS NOT NULL LIMIT 1`)).rows[0]!;
      const laterVisit = (await pg.db.query(`INSERT INTO visits ("user",waypoint,waypoint_type,visited_at) VALUES ($1,$2,$3,now()) RETURNING id`, [importedUser,seededWaypoint.id,seededWaypoint.type])).rows[0]!;
      await expect(cleanupImportOwnedRows(pg.url, plan.sourceId, plan)).rejects.toMatchObject({ code: 'CLEANUP_TARGET_DIVERGED' });
      expect((await pg.db.query('SELECT id FROM visits WHERE id=$1',[laterVisit.id])).rows).toHaveLength(1);
      expect(Number((await pg.db.query('SELECT count(*)::int AS n FROM importmanifests')).rows[0]!.n)).toBe(1);
      await pg.db.query('DELETE FROM visits WHERE id=$1',[laterVisit.id]);
      const cleaned = await cleanupImportOwnedRows(pg.url, plan.sourceId, plan);
      expect(cleaned.deletedManifests).toBe(1);
      expect(cleaned.deletedMappings).toBe(12);
      expect(Number((await pg.db.query(`SELECT count(*)::int AS n FROM places WHERE seed_key IS NOT NULL`)).rows[0]?.n)).toBe(2);
      expect(Number((await pg.db.query(`SELECT count(*)::int AS n FROM places WHERE seed_key IS NULL`)).rows[0]?.n)).toBe(0);
      expect(Number((await pg.db.query(`SELECT count(*)::int AS n FROM users`)).rows[0]?.n)).toBe(0);
      expect(Number((await pg.db.query(`SELECT count(*)::int AS n FROM importmanifests`)).rows[0]?.n)).toBe(0);
    } finally {
      await pg.close();
      await mongo.cleanup();
    }
  });
});
