import { expect, test } from 'vitest';
import { createOwnedMongoSource } from './helpers/mongoSource.js';
import { migrated } from './helpers/schema.js';
import { extractFromMongo } from '../src/import/source.js';
import { convertSnapshot } from '../src/import/convert.js';
import { applyConversionPlan } from '../src/import/apply.js';
import { reconcileTarget } from '../src/import/reconcile.js';

test('import projection rejects changed target fields with unchanged counts and sums', async () => {
  const mongo = await createOwnedMongoSource();
  const pg = await migrated();
  try {
    const plan = convertSnapshot(await extractFromMongo({ uri: mongo.uri, sourceId: mongo.dbName, consistencyMethod: 'isolated-fixture-snapshot', requireTestNamespace: true }));
    const result = await applyConversionPlan(pg.url, plan);
    const mutations = [
      ['users', 'password', 'changed-hash'], ['admins', 'permissions', ['changed']],
      ['roles', 'description', 'changed'], ['sessions', 'ip', 'changed'],
      ['places', 'description', 'changed'], ['waypoints', 'description', 'changed'],
      ['redemptions', 'label', 'changed'], ['rewardevents', 'label', 'changed'],
      ['sourcearchives', 'payload', { changed: true }], ['milestoneobservations', 'name', 'changed'],
      ['legacymaps', 'provenance', { recordHash: 'changed' }],
    ] as const;
    for (const [table, column, changed] of mutations) {
      const row = (await pg.db.query(`SELECT * FROM ${table} LIMIT 1`)).rows[0]!;
      const encode = (value: unknown) => column === 'payload' || column === 'provenance' ? JSON.stringify(value) : value;
      await pg.db.query(`UPDATE ${table} SET "${column}"=$1 WHERE id=$2`, [encode(changed), row.id]);
      expect((await reconcileTarget(pg.url, plan, result.manifestId)).passed, `${table}.${column}`).toBe(false);
      await expect(applyConversionPlan(pg.url, plan)).rejects.toMatchObject({ code: 'EXISTING_TARGET_DIVERGED' });
      await pg.db.query(`UPDATE ${table} SET "${column}"=$1 WHERE id=$2`, [encode(row[column]), row.id]);
    }
    expect((await reconcileTarget(pg.url, plan, result.manifestId)).passed).toBe(true);
  } finally { await pg.close(); await mongo.cleanup(); }
});
