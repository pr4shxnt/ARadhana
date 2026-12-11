import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { describe, expect, test } from 'vitest';
import { createOwnedMongoSource } from './helpers/mongoSource.js';
import { migrated, insert, foundationRoot } from './helpers/schema.js';
import { extractFromMongo } from '../src/import/source.js';
import { convertSnapshot } from '../src/import/convert.js';
import { applyConversionPlan } from '../src/import/apply.js';
import type { RedactedRehearsalReport } from '../src/import/run.js';

const execFileAsync = promisify(execFile);

async function runImportCli(args: string[]) {
  try {
    const res = await execFileAsync(process.execPath, ['scripts/import.mjs', ...args], {
      cwd: foundationRoot,
      timeout: 30_000,
      maxBuffer: 2_000_000,
      env: { PATH: process.env.PATH, NODE_ENV: 'test' },
    });
    return { exitCode: 0, stdout: res.stdout, stderr: res.stderr };
  } catch (err) {
    const e = err as { code?: number; stdout?: string; stderr?: string };
    return { exitCode: typeof e.code === 'number' ? e.code : 1, stdout: e.stdout ?? '', stderr: e.stderr ?? '' };
  }
}

describe('import roundtrip and guarded CLI', () => {
  test('import roundtrip maps all 10 legacy entities via EFC defineTable/transaction, reconciles counts/history/balances/visitors, and preserves Mongo source', async () => {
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
      expect(plan.promotable).toBe(true);
      expect(plan.anomalies).toHaveLength(0);

      const result = await applyConversionPlan(pg.url, plan, {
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

      expect(result.mode).toBe('applied');
      expect(result.reconciliation.passed).toBe(true);
      expect(result.reconciliation.sourceUnchanged).toBe(true);
      expect(result.reconciliation.discrepancies).toHaveLength(0);

      const account = (await pg.db.query(`SELECT "createdAt", "updatedAt" FROM users`)).rows[0]!;
      expect(new Date(String(account.createdAt)).toISOString()).toBe(plan.users[0]!.createdAt);
      expect(new Date(String(account.updatedAt)).toISOString()).toBe(plan.users[0]!.updatedAt);
      const archivedAccount = (await pg.db.query(`SELECT payload FROM sourcearchives WHERE entity='User' AND section='record'`)).rows[0]!;
      expect((archivedAccount.payload as { record: unknown }).record).toEqual(before.collections.users!.records[0]!.data);

      // Verify entity-qualified LegacyMap completeness across all 10 families.
      expect(result.reconciliation.mappedCounts).toEqual({
        User: 1,
        Admin: 1,
        Session: 1,
        Role: 1,
        VisitingPlace: 1,
        VisitingRoutes: 3,
        Quiz: 1,
        UserProgress: 1,
        QuizAttempt: 1,
        ArPoints: 1,
      });

      // Verify exact financial sums (10 + 25 + 20 + 35 = 90 earned, 30 redeemed, 60 balance) and visitor count.
      expect(result.reconciliation.financials.globalEarned).toBe(90);
      expect(result.reconciliation.financials.globalRedeemed).toBe(30);
      expect(result.reconciliation.financials.globalBalance).toBe(60);
      expect(result.reconciliation.visitorCounts[mongo.ids.placeId]).toEqual({ stored: 1, durableCompletors: 1 });

      // Verify target UUIDs are generated (distinct from 24-hex legacy IDs) and stored atomically with LegacyMap.
      const mapRows = (
        await pg.db.query(`SELECT entity, legacy_id, "user", admin, place, waypoint, quiz, progress, attempt, wallet FROM legacymaps WHERE source = $1`, [
          mongo.dbName,
        ])
      ).rows;
      expect(mapRows).toHaveLength(12);
      const userMap = mapRows.find((r) => r.entity === 'User')!;
      expect(String(userMap.user)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
      expect(userMap.legacy_id).toBe(mongo.ids.userId);

      // Verify equal-coordinate waypoints remained two distinct rows with distinct UUIDs & orders.
      const wpRows = (await pg.db.query(`SELECT id, index, lat, long FROM waypoints ORDER BY index ASC`)).rows;
      expect(wpRows).toHaveLength(3);
      expect(wpRows[0]!.id).not.toBe(wpRows[1]!.id);
      expect(Number(wpRows[0]!.lat)).toBe(Number(wpRows[1]!.lat));
      expect(Number(wpRows[0]!.long)).toBe(Number(wpRows[1]!.long));

      // Verify manifest status reached reconciled with verified phase.
      const manifest = (await pg.db.query(`SELECT status, provenance FROM importmanifests WHERE id = $1`, [result.manifestId])).rows[0]!;
      expect(manifest.status).toBe('reconciled');
      expect((manifest.provenance as Record<string, unknown>).phase).toBe('verified');

      // Verify MilestoneObservation & SourceArchive preserved.
      const obsRows = (await pg.db.query(`SELECT name, earned_at FROM milestoneobservations WHERE manifest = $1`, [result.manifestId])).rows;
      expect(obsRows).toHaveLength(1);
      expect(obsRows[0]!.name).toBe('Synthetic Milestone Gate');

      // Independently verify Mongo source digest did not change by a single byte.
      const afterCheck = await extractFromMongo({
        uri: mongo.uri,
        sourceId: mongo.dbName,
        consistencyMethod: 'isolated-fixture-snapshot',
        requireTestNamespace: true,
      });
      expect(afterCheck.digest).toBe(before.digest);
    } finally {
      await pg.close();
      await mongo.cleanup();
    }
  });

  test('import cli rejects missing/unsafe/same-target/nonempty-unowned targets and produces redacted synthetic rehearsal report', async () => {
    const mongo = await createOwnedMongoSource();
    const pg = await migrated();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aradhana-import-cli-'));
    try {
      // 1. Missing target in rehearsal mode -> exit != 0
      const missingTarget = await runImportCli([
        '--mode',
        'rehearsal',
        '--source-mongo',
        mongo.uri,
        '--consistency',
        'isolated-fixture-snapshot',
        '--require-test-namespace',
      ]);
      expect(missingTarget.exitCode).not.toBe(0);

      // 2. Unsafe non-test PG target -> exit != 0
      const unsafeTarget = await runImportCli([
        '--mode',
        'rehearsal',
        '--source-mongo',
        mongo.uri,
        '--consistency',
        'isolated-fixture-snapshot',
        '--require-test-namespace',
        '--target-pg',
        'postgresql://127.0.0.1:55432/production_db',
      ]);
      expect(unsafeTarget.exitCode).not.toBe(0);

      // 3. Same source and target URL -> exit != 0
      const sameTarget = await runImportCli([
        '--mode',
        'rehearsal',
        '--source-mongo',
        pg.url,
        '--consistency',
        'isolated-fixture-snapshot',
        '--target-pg',
        pg.url,
      ]);
      expect(sameTarget.exitCode).not.toBe(0);

      // 4. Nonempty unowned destination -> fails without importing or modifying unowned row
      await insert(pg.db, 'users', {
        name: 'Preexisting Stranger',
        email: 'stranger@example.invalid',
        password: 'hash',
        role: 'user',
        isVerified: true,
        isActive: true,
      });
      const unownedRes = await runImportCli([
        '--mode',
        'rehearsal',
        '--source-mongo',
        mongo.uri,
        '--source-id',
        mongo.dbName,
        '--consistency',
        'isolated-fixture-snapshot',
        '--require-test-namespace',
        '--target-pg',
        pg.url,
      ]);
      expect(unownedRes.exitCode).not.toBe(0);
      expect(unownedRes.stdout).toContain('TARGET_NOT_EMPTY_UNOWNED');
      expect(Number((await pg.db.query(`SELECT count(*)::int AS n FROM legacymaps`)).rows[0]?.n)).toBe(0);

      // Remove stranger row so we can test clean inventory + rehearsal CLI flow.
      await pg.db.query(`DELETE FROM users WHERE email = 'stranger@example.invalid'`);

      // 5. Inventory mode -> writes 0600 private snapshot and redacted report (zero secrets).
      const privateSnapshotPath = path.join(tmpDir, 'private-snapshot.json');
      const inventoryReportPath = path.join(tmpDir, 'inventory-report.json');
      const invRes = await runImportCli([
        '--mode',
        'inventory',
        '--source-kind',
        'synthetic',
        '--source-mongo',
        mongo.uri,
        '--source-id',
        mongo.dbName,
        '--consistency',
        'isolated-fixture-snapshot',
        '--require-test-namespace',
        '--private-snapshot-out',
        privateSnapshotPath,
        '--report-out',
        inventoryReportPath,
      ]);
      expect(invRes.exitCode).toBe(0);
      expect(fs.statSync(privateSnapshotPath).mode & 0o777).toBe(0o600);
      const invReportText = fs.readFileSync(inventoryReportPath, 'utf8');
      expect(invReportText).not.toContain('syntheticUserPasswordHashValue');
      expect(invReportText).not.toContain('synthetic-secret-refresh-token-user');
      expect(invReportText).not.toContain('synthetic-secret-session-token-1');

      // 6. Rehearsal mode from immutable private snapshot -> verified synthetic report, never claims actual-source acceptance.
      const rehearsalReportPath = path.join(tmpDir, 'synthetic-rehearsal-report.json');
      const rehRes = await runImportCli([
        '--mode',
        'rehearsal',
        '--source-kind',
        'synthetic',
        '--source-snapshot',
        privateSnapshotPath,
        '--target-pg',
        pg.url,
        '--report-out',
        rehearsalReportPath,
      ]);
      expect(rehRes.exitCode).toBe(0);
      const reportText = fs.readFileSync(rehearsalReportPath, 'utf8');
      expect(reportText).not.toContain('syntheticUserPasswordHashValue');
      expect(reportText).not.toContain('synthetic-secret-session-token-1');
      expect(rehRes.stdout).not.toContain('syntheticUserPasswordHashValue');

      const report = JSON.parse(reportText) as RedactedRehearsalReport;
      expect(report.mode).toBe('rehearsal');
      expect(report.sourceKind).toBe('synthetic');
      expect(report.actualSourceAcceptance).toBe(false);
      expect(report.verified).toBe(true);
      expect(report.target?.applyMode).toBe('applied');
      expect(report.reconciliation?.passed).toBe(true);
      expect(report.reconciliation?.financials.globalBalance).toBe(60);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      await pg.close();
      await mongo.cleanup();
    }
  });
});
