import type { MigrationContext } from 'express-file-cluster';
import { upsertSeedContent, type SeedPool } from '../lib/seedContent.js';

export default async function seed({ db }: MigrationContext): Promise<void> {
  const summary = await upsertSeedContent(db as SeedPool);
  console.log(
    `[seed:content] places +${summary.placesCreated}/~${summary.placesUpdated}, waypoints +${summary.waypointsCreated}/~${summary.waypointsUpdated}, quizzes +${summary.quizzesCreated}/=${summary.quizzesPreserved}`,
  );
}
