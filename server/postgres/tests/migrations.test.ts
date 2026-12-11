import { expect, test } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createRequire } from 'node:module';
import { ownedFixture, connectTarget } from './helpers/target.js';
import { efc, foundationRoot, insert } from './helpers/schema.js';
import { assertValidCatalog } from '../src/lib/catalog.js';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);

test('migrations replay into two fresh targets matches catalog, second migrate is no-op, verify and drift exit 0', async () => {
  const migrationDir = path.join(foundationRoot, 'src/migrations');
  const migrationFiles = fs.readdirSync(migrationDir).filter((f) => f.endsWith('.ts')).sort();
  expect(migrationFiles).toHaveLength(4);
  for (const file of migrationFiles) {
    const src = fs.readFileSync(path.join(migrationDir, file), 'utf8');
    expect(src).not.toMatch(/\.sync\s*\(/);
  }

  const [first, second] = await Promise.all([ownedFixture(), ownedFixture()]);
  try {
    await efc(first.url, ['migrate']);
    const statusBefore = await efc(first.url, ['status']);
    expect(statusBefore.stdout).toContain('20261210000100_foundation_probe');
    expect(statusBefore.stdout).toContain('20261210000200_identity_content');
    expect(statusBefore.stdout).toContain('20261210000300_journeys_rewards');
    expect(statusBefore.stdout).toContain('20261211132653_oauth_accounts');

    // Second migrate must be a clean no-op keeping identical migration history.
    await efc(first.url, ['migrate']);
    await efc(first.url, ['generate', '--verify']);
    await efc(first.url, ['sync', '--dry-run', '--exit-code']);

    await efc(second.url, ['migrate']);
    await efc(second.url, ['generate', '--verify']);
    await efc(second.url, ['sync', '--dry-run', '--exit-code']);

    const [db1, db2] = await Promise.all([connectTarget(first.url), connectTarget(second.url)]);
    try {
      const [cat1, cat2] = await Promise.all([assertValidCatalog(db1), assertValidCatalog(db2)]);
      expect(cat1).toEqual(cat2);
      const history1 = (await db1.query('SELECT name, batch FROM efc_migrations ORDER BY name')).rows;
      const history2 = (await db2.query('SELECT name, batch FROM efc_migrations ORDER BY name')).rows;
      expect(history1).toHaveLength(4);
      expect(history1).toEqual(history2);
    } finally {
      await Promise.all([db1.end(), db2.end()]);
    }
  } finally {
    await Promise.all([first.cleanup(), second.cleanup()]);
  }
});

test('migrations rollback and replay restores validated schema and rejects raw invalid writes', async () => {
  const fixture = await ownedFixture();
  try {
    await efc(fixture.url, ['migrate']);
    const db = await connectTarget(fixture.url);
    try {
      const before = await assertValidCatalog(db);
      await efc(fixture.url, ['rollback', '--steps', '1']);
      const afterRollback = (
        await db.query(`SELECT tablename FROM pg_tables WHERE schemaname = current_schema() AND tablename <> 'efc_migrations'`)
      ).rows;
      expect(afterRollback).toEqual([]);
      expect((await db.query('SELECT * FROM efc_migrations')).rows).toHaveLength(0);

      await efc(fixture.url, ['migrate']);
      await efc(fixture.url, ['sync', '--dry-run', '--exit-code']);
      const replayed = await assertValidCatalog(db);
      expect(replayed).toEqual(before);

      // Raw invalid SQL rows must still be rejected after rollback + replay.
      await expect(
        insert(db, 'places', { name: 'Bad', description: 'Out of bounds', lat: 91, long: 85, visit_threshold_meters: 10, visitor_count: 0 }),
      ).rejects.toMatchObject({ code: '23514' });
      await expect(
        insert(db, 'sessions', { token: 'orphan', ip: '127.0.0.1', userAgent: 'Test', expiresAt: new Date(), isActive: true }),
      ).rejects.toMatchObject({ code: '23514' });
    } finally {
      await db.end();
    }
  } finally {
    await fixture.cleanup();
  }
});

test('migrations failed migration stops unrecorded without discarding prior batch and retries cleanly once fixed', async () => {
  const fixture = await ownedFixture();
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aradhana-pg-migfail-'));
  try {
    fs.cpSync(path.join(foundationRoot, 'src'), path.join(tempRoot, 'src'), { recursive: true });
    fs.copyFileSync(path.join(foundationRoot, 'efc.config.ts'), path.join(tempRoot, 'efc.config.ts'));
    fs.copyFileSync(path.join(foundationRoot, 'tsconfig.json'), path.join(tempRoot, 'tsconfig.json'));
    const efcBin = path.join(path.dirname(require.resolve('express-file-cluster')), 'cli/index.js');
    const runIsolated = (args: string[]) =>
      execFileAsync(process.execPath, [efcBin, 'db', ...args], {
        cwd: tempRoot,
        timeout: 20_000,
        env: { PATH: process.env.PATH, NODE_ENV: 'test', DATABASE_URL: fixture.url },
      });

    // Apply existing committed migrations in batch 1.
    await runIsolated(['migrate']);

    // Inject a 5th migration that throws mid-run; batch 1 must remain intact and 5th must stay unrecorded.
    const failingPath = path.join(tempRoot, 'src/migrations/20261212000500_injected_failure.ts');
    fs.writeFileSync(
      failingPath,
      `import type { MigrationContext } from 'express-file-cluster';\nexport async function up(_ctx: MigrationContext): Promise<void> { throw new Error('Injected migration failure'); }\nexport async function down(_ctx: MigrationContext): Promise<void> {}\n`,
    );
    await expect(runIsolated(['migrate'])).rejects.toMatchObject({ code: 1 });

    const db = await connectTarget(fixture.url);
    try {
      const afterFail = (await db.query('SELECT name, batch FROM efc_migrations ORDER BY name')).rows;
      expect(afterFail).toHaveLength(4);
      expect(afterFail.every((row) => Number(row.batch) === 1)).toBe(true);

      // Fix the 5th migration in the isolated copy and retry: records cleanly as batch 2.
      fs.writeFileSync(
        failingPath,
        `import type { MigrationContext } from 'express-file-cluster';\nexport async function up({ db }: MigrationContext): Promise<void> { await db.query('SELECT 1'); }\nexport async function down(_ctx: MigrationContext): Promise<void> {}\n`,
      );
      await runIsolated(['migrate']);
      const afterRetry = (await db.query('SELECT name, batch FROM efc_migrations ORDER BY name')).rows;
      expect(afterRetry).toHaveLength(5);
      expect(afterRetry.find((r) => r.name === '20261212000500_injected_failure')?.batch).toBe(2);
    } finally {
      await db.end();
    }
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
    await fixture.cleanup();
  }
});
