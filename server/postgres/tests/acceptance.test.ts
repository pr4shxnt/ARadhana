import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { describe, expect, test } from 'vitest';
import { ownedFixture, connectTarget } from './helpers/target.js';
import { efc, foundationRoot } from './helpers/schema.js';
import { createOwnedMongoSource } from './helpers/mongoSource.js';
import { assertValidCatalog } from '../src/lib/catalog.js';
import { extractFromMongo } from '../src/import/source.js';
import type { RedactedRehearsalReport } from '../src/import/run.js';

const execFileAsync = promisify(execFile);

async function runImportCli(args: string[]) {
  const start = Date.now();
  try {
    const res = await execFileAsync(process.execPath, ['scripts/import.mjs', ...args], {
      cwd: foundationRoot,
      timeout: 30_000,
      maxBuffer: 2_000_000,
      env: { PATH: process.env.PATH, NODE_ENV: 'test' },
    });
    return { exitCode: 0, stdout: res.stdout, stderr: res.stderr, ms: Date.now() - start };
  } catch (err) {
    const e = err as { code?: number; stdout?: string; stderr?: string };
    return {
      exitCode: typeof e.code === 'number' ? e.code : 1,
      stdout: e.stdout ?? '',
      stderr: e.stderr ?? '',
      ms: Date.now() - start,
    };
  }
}

describe('whole-foundation acceptance tracer', () => {
  test('acceptance traces clean PostgreSQL provisioning through migrate, repeated seeds, verified synthetic import, rerun idempotency, catalog/drift checks, and unchanged Mongo source', async () => {
    const timings: Record<string, number> = {};
    const fixture = await ownedFixture();
    const mongo = await createOwnedMongoSource();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aradhana-acceptance-'));
    const adminPassword = 'Acceptance-Only-Secret-Pass-9876!';
    const db = await connectTarget(fixture.url);

    try {
      // 1. Fresh schema migration
      let t0 = Date.now();
      await efc(fixture.url, ['migrate']);
      timings.migrateMs = Date.now() - t0;

      // 2. Repeated content seed (non-destructive, zero duplicates)
      t0 = Date.now();
      await efc(fixture.url, ['seed', 'content']);
      await efc(fixture.url, ['seed', 'content']);
      timings.seedContentTwiceMs = Date.now() - t0;

      expect(Number((await db.query(`SELECT count(*)::int AS n FROM places WHERE seed_key IS NOT NULL`)).rows[0]?.n)).toBe(2);
      expect(Number((await db.query(`SELECT count(*)::int AS n FROM waypoints WHERE seed_key IS NOT NULL`)).rows[0]?.n)).toBe(15);
      expect(Number((await db.query(`SELECT count(*)::int AS n FROM quizes WHERE seed_key IS NOT NULL`)).rows[0]?.n)).toBe(2);

      // 3. Repeated configurable admin seed (zero credential leaks in output)
      t0 = Date.now();
      const seedAdminEnv = {
        SEED_ADMIN_EMAIL: 'acceptance-admin@example.invalid',
        SEED_ADMIN_NAME: 'Acceptance Admin',
        SEED_ADMIN_PASSWORD: adminPassword,
      };
      const admin1 = await efc(fixture.url, ['seed', 'admin'], seedAdminEnv);
      const admin2 = await efc(fixture.url, ['seed', 'admin'], seedAdminEnv);
      timings.seedAdminTwiceMs = Date.now() - t0;

      expect(admin1.stdout + admin1.stderr + admin2.stdout + admin2.stderr).not.toContain(adminPassword);
      expect(Number((await db.query(`SELECT count(*)::int AS n FROM admins WHERE email = 'acceptance-admin@example.invalid'`)).rows[0]?.n)).toBe(1);

      // 4. Record Mongo source digest BEFORE import
      const beforeSnapshot = await extractFromMongo({
        uri: mongo.uri,
        sourceId: mongo.dbName,
        consistencyMethod: 'isolated-fixture-snapshot',
        requireTestNamespace: true,
      });

      // 5. Full guarded pg:import rehearsal from real owned Mongo source into migrated+seeded PostgreSQL target
      const reportPath1 = path.join(tmpDir, 'acceptance-rehearsal-1.json');
      const privateSnapPath = path.join(tmpDir, 'acceptance-private-snapshot.json');
      const firstRun = await runImportCli([
        '--mode',
        'rehearsal',
        '--source-kind',
        'synthetic',
        '--source-mongo',
        mongo.uri,
        '--source-id',
        mongo.dbName,
        '--consistency',
        'isolated-fixture-snapshot',
        '--require-test-namespace',
        '--target-pg',
        fixture.url,
        '--private-snapshot-out',
        privateSnapPath,
        '--report-out',
        reportPath1,
      ]);
      timings.firstImportMs = firstRun.ms;

      expect(firstRun.exitCode).toBe(0);
      expect(fs.statSync(privateSnapPath).mode & 0o777).toBe(0o600);
      const report1Text = fs.readFileSync(reportPath1, 'utf8');
      for (const secret of [
        adminPassword,
        'syntheticUserPasswordHashValue',
        'syntheticAdminPasswordHashValue',
        'synthetic-secret-refresh-token-user',
        'synthetic-secret-session-token-1',
      ]) {
        expect(firstRun.stdout).not.toContain(secret);
        expect(firstRun.stderr).not.toContain(secret);
        expect(report1Text).not.toContain(secret);
      }

      const report1 = JSON.parse(report1Text) as RedactedRehearsalReport;
      expect(report1.verified).toBe(true);
      expect(report1.sourceKind).toBe('synthetic');
      expect(report1.actualSourceAcceptance).toBe(false);
      expect(report1.target?.applyMode).toBe('applied');
      expect(report1.reconciliation?.passed).toBe(true);
      expect(report1.reconciliation?.sourceUnchanged).toBe(true);
      expect(report1.reconciliation?.financials.globalBalance).toBe(60);

      // Seeded content + imported content coexist cleanly without collision (2 seeded + 1 imported place = 3).
      expect(Number((await db.query(`SELECT count(*)::int AS n FROM places`)).rows[0]?.n)).toBe(3);
      expect(Number((await db.query(`SELECT count(*)::int AS n FROM admins`)).rows[0]?.n)).toBe(2);

      // 6. Rerun pg:import on the exact same snapshot -> idempotent reuse with zero duplicated histories/maps
      const reportPath2 = path.join(tmpDir, 'acceptance-rehearsal-2.json');
      const secondRun = await runImportCli([
        '--mode',
        'rehearsal',
        '--source-kind',
        'synthetic',
        '--source-snapshot',
        privateSnapPath,
        '--target-pg',
        fixture.url,
        '--report-out',
        reportPath2,
      ]);
      timings.rerunImportMs = secondRun.ms;
      expect(secondRun.exitCode).toBe(0);
      const report2 = JSON.parse(fs.readFileSync(reportPath2, 'utf8')) as RedactedRehearsalReport;
      expect(report2.verified).toBe(true);
      expect(report2.target?.applyMode).toBe('idempotent_reuse');
      expect(report2.target?.manifestId).toBe(report1.target?.manifestId);
      expect(Number((await db.query(`SELECT count(*)::int AS n FROM rewardevents`)).rows[0]?.n)).toBe(5);
      expect(Number((await db.query(`SELECT count(*)::int AS n FROM legacymaps`)).rows[0]?.n)).toBe(12);

      // 7. Catalog validation + EFC schema verification + zero drift check
      t0 = Date.now();
      const catalogReport = await assertValidCatalog(db);
      expect(catalogReport.constraints.filter((c) => !c.validated)).toHaveLength(0);
      expect(catalogReport.tables.length).toBe(22);
      await efc(fixture.url, ['generate', '--verify']);
      await efc(fixture.url, ['sync', '--dry-run', '--exit-code']);
      timings.catalogAndDriftMs = Date.now() - t0;

      // 8. Independent post-import Mongo source hash equality proof
      const afterSnapshot = await extractFromMongo({
        uri: mongo.uri,
        sourceId: mongo.dbName,
        consistencyMethod: 'isolated-fixture-snapshot',
        requireTestNamespace: true,
      });
      expect(afterSnapshot.digest).toBe(beforeSnapshot.digest);

      // Sanity-check that real timings were captured across every phase.
      expect(timings.migrateMs).toBeGreaterThan(0);
      expect(timings.firstImportMs).toBeGreaterThan(0);
      expect(timings.catalogAndDriftMs).toBeGreaterThan(0);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      await db.end().catch(() => {});
      await fixture.cleanup();
      await mongo.cleanup();
    }
  });
});
