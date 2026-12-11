import { HttpError } from 'express-file-cluster';
import type { Place, Waypoint } from '../model/Content.js';
import type { Progress, ProgressStep } from '../model/Journey.js';
import { pgPool, withPgTransaction, type PgConnection } from './pgTx.js';
import { progressDto } from './dto.js';
import { MILESTONE_POINTS, SIDE_QUEST_POINTS, PLACE_COMPLETE_POINTS } from './arPoints.js';

export const DEFAULT_VISIT_THRESHOLD_METERS = 10;

function toRad(d: number): number {
  return (d * Math.PI) / 180;
}

export function haversineDistanceMeters(lat1: number, long1: number, lat2: number, long2: number): number {
  const R = 6371000;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dPhi = toRad(lat2 - lat1);
  const dLambda = toRad(long2 - long1);
  const a = Math.sin(dPhi / 2) ** 2 + Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function bearingDegrees(lat1: number, long1: number, lat2: number, long2: number): number {
  const dLng = toRad(long2 - long1);
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const x = Math.sin(dLng) * Math.cos(phi2);
  const y = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLng);
  return ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360;
}

export async function getVisitThresholdMeters(visitingPlaceId: string, client?: PgConnection): Promise<number> {
  const q = client ?? pgPool();
  const { rows } = await q.query<{ visit_threshold_meters: number }>(
    `SELECT visit_threshold_meters FROM places WHERE id = $1`,
    [visitingPlaceId],
  );
  const threshold = Number(rows[0]?.visit_threshold_meters);
  return Number.isFinite(threshold) && threshold > 0 ? threshold : DEFAULT_VISIT_THRESHOLD_METERS;
}

async function seedProgressInTx(
  client: PgConnection,
  userId: string,
  visitingPlaceId: string,
): Promise<{ progress: Progress; steps: ProgressStep[] }> {
  const placeExists = (await client.query(`SELECT id FROM places WHERE id = $1`, [visitingPlaceId])).rows[0];
  if (!placeExists) throw new HttpError(404, 'Place not found');

  const inserted = (
    await client.query<Progress>(
      `INSERT INTO progresses ("user", place, "createdAt", "updatedAt")
       VALUES ($1, $2, now(), now())
       ON CONFLICT ("user", place) DO NOTHING
       RETURNING id, "user", place, "createdAt", "updatedAt"`,
      [userId, visitingPlaceId],
    )
  ).rows[0];

  const progress = (
    await client.query<Progress>(
      `SELECT id, "user", place, "createdAt", "updatedAt"
       FROM progresses WHERE "user" = $1 AND place = $2 FOR UPDATE`,
      [userId, visitingPlaceId],
    )
  ).rows[0]!;

  if (inserted) {
    await client.query(
      `INSERT INTO progresssteps (progress, place, waypoint, index, visited, "createdAt", "updatedAt")
       SELECT $1, w.place, w.id, w.index, false, now(), now()
       FROM waypoints w
       WHERE w.place = $2
       ORDER BY w.index ASC
       ON CONFLICT (progress, waypoint) DO NOTHING`,
      [progress.id, visitingPlaceId],
    );
  }

  const steps = (
    await client.query<ProgressStep>(
      `SELECT id, progress, place, waypoint, index, visited, "createdAt", "updatedAt"
       FROM progresssteps WHERE progress = $1 ORDER BY index ASC`,
      [progress.id],
    )
  ).rows;

  return { progress, steps };
}

export async function seedUserProgress(userId: string, visitingPlaceId: string) {
  return withPgTransaction(async (client) => {
    const { progress, steps } = await seedProgressInTx(client, userId, visitingPlaceId);
    return progressDto(progress, steps);
  });
}

export async function resetUserProgress(userId: string, visitingPlaceId: string) {
  return withPgTransaction(async (client) => {
    const placeExists = (await client.query(`SELECT id FROM places WHERE id = $1`, [visitingPlaceId])).rows[0];
    if (!placeExists) throw new HttpError(404, 'Place not found');

    const existing = (
      await client.query<{ id: string }>(
        `SELECT id FROM progresses WHERE "user" = $1 AND place = $2 FOR UPDATE`,
        [userId, visitingPlaceId],
      )
    ).rows[0];

    if (existing) {
      await client.query(`DELETE FROM progresssteps WHERE progress = $1`, [existing.id]);
      await client.query(`DELETE FROM progresses WHERE id = $1`, [existing.id]);
    }

    const { progress, steps } = await seedProgressInTx(client, userId, visitingPlaceId);
    return progressDto(progress, steps);
  });
}

export async function getUserProgress(userId: string, visitingPlaceId: string) {
  const progress = (
    await pgPool().query<Progress>(
      `SELECT id, "user", place, "createdAt", "updatedAt" FROM progresses WHERE "user" = $1 AND place = $2`,
      [userId, visitingPlaceId],
    )
  ).rows[0];
  if (!progress) return null;

  const steps = (
    await pgPool().query<ProgressStep>(
      `SELECT id, progress, place, waypoint, index, visited, "createdAt", "updatedAt"
       FROM progresssteps WHERE progress = $1 ORDER BY index ASC`,
      [progress.id],
    )
  ).rows;
  return progressDto(progress, steps);
}

export interface ProximityResult {
  nextWaypoint: {
    id: string;
    name: string;
    description: string;
    type: string;
    media?: string;
    video?: string;
    model3d?: string;
    index: number;
    coordinates: { lat: string; long: string };
  } | null;
  distanceMeters: number | null;
  bearingDegrees: number | null;
  thresholdMeters: number;
  arrived: boolean;
  allVisited: boolean;
}

export async function evaluateProximity(params: {
  userId: string;
  visitingPlaceId: string;
  lat: number;
  long: number;
}): Promise<ProximityResult> {
  const { userId, visitingPlaceId, lat, long } = params;

  const thresholdMeters = await getVisitThresholdMeters(visitingPlaceId);
  const progress = await seedUserProgress(userId, visitingPlaceId);
  const next = progress.route_progress.find((p) => !p.visited) ?? null;

  if (!next) {
    return { nextWaypoint: null, distanceMeters: null, bearingDegrees: null, thresholdMeters, arrived: false, allVisited: true };
  }

  const route = (
    await pgPool().query<Waypoint>(
      `SELECT id, place, name, description, type, lat, long, index, media, video, model3d
       FROM waypoints WHERE id = $1 AND place = $2`,
      [next.route_id, visitingPlaceId],
    )
  ).rows[0];

  if (!route) {
    return { nextWaypoint: null, distanceMeters: null, bearingDegrees: null, thresholdMeters, arrived: false, allVisited: true };
  }

  const distance = haversineDistanceMeters(lat, long, Number(route.lat), Number(route.long));
  const bearing = bearingDegrees(lat, long, Number(route.lat), Number(route.long));

  return {
    nextWaypoint: {
      id: route.id,
      name: route.name,
      description: route.description,
      type: route.type,
      media: route.media ?? undefined,
      video: route.video ?? undefined,
      model3d: route.model3d ?? undefined,
      index: route.index,
      coordinates: { lat: String(route.lat), long: String(route.long) },
    },
    distanceMeters: Math.round(distance),
    bearingDegrees: Math.round(bearing),
    thresholdMeters,
    arrived: distance <= thresholdMeters,
    allVisited: false,
  };
}

export type ConfirmVisitResult =
  | { confirmed: true; progress: ProximityResult }
  | { confirmed: false; reason: string; progress: ProximityResult };

export async function confirmVisit(
  params: {
    userId: string;
    visitingPlaceId: string;
    routeId: string;
    lat: number;
    long: number;
  },
  options: { failAt?: string } = {},
): Promise<ConfirmVisitResult> {
  const { userId, visitingPlaceId, routeId, lat, long } = params;

  const outcome = await withPgTransaction<{ confirmed: true } | { confirmed: false; reason: string }>(
    async (client, checkpoint) => {
      // Ensure wallet row exists before any rewardevent insert (FK: rewardevents.user -> wallets.user).
      await client.query(
        `INSERT INTO wallets ("user", total, "createdAt", "updatedAt")
         VALUES ($1, 0, now(), now())
         ON CONFLICT ("user") DO NOTHING`,
        [userId],
      );

      // Lock user's progress row for this place so concurrent confirm_visit calls serialize cleanly.
      const { progress, steps } = await seedProgressInTx(client, userId, visitingPlaceId);
      const next = steps.find((s) => !s.visited) ?? null;
      if (!next) {
        return { confirmed: false, reason: 'All checkpoints are already visited.' };
      }
      if (next.waypoint !== routeId) {
        return { confirmed: false, reason: 'This is not the current checkpoint.' };
      }

      const route = (
        await client.query<Waypoint>(
          `SELECT id, place, name, description, type, lat, long, index FROM waypoints WHERE id = $1 AND place = $2`,
          [routeId, visitingPlaceId],
        )
      ).rows[0];
      if (!route) {
        return { confirmed: false, reason: 'Checkpoint not found.' };
      }

      const place = (
        await client.query<Pick<Place, 'id' | 'name' | 'visit_threshold_meters'>>(
          `SELECT id, name, visit_threshold_meters FROM places WHERE id = $1`,
          [visitingPlaceId],
        )
      ).rows[0];
      const thresholdMeters =
        place && Number.isFinite(Number(place.visit_threshold_meters)) && Number(place.visit_threshold_meters) > 0
          ? Number(place.visit_threshold_meters)
          : DEFAULT_VISIT_THRESHOLD_METERS;

      const distance = haversineDistanceMeters(lat, long, Number(route.lat), Number(route.long));
      if (distance > thresholdMeters) {
        return { confirmed: false, reason: `You're still ${Math.round(distance)} m away from this checkpoint.` };
      }

      // Conditional step update guards against double-marking even within complex flows.
      const stepUpdate = await client.query(
        `UPDATE progresssteps SET visited = true, "updatedAt" = now()
         WHERE id = $1 AND visited = false`,
        [next.id],
      );
      if (stepUpdate.rowCount !== 1) {
        return { confirmed: false, reason: 'This checkpoint was already confirmed.' };
      }

      // Permanent lifetime visit record — survives progress resets; ON CONFLICT ensures idempotency.
      let visitId = (
        await client.query<{ id: string }>(
          `INSERT INTO visits ("user", waypoint, waypoint_type, visited_at, "createdAt", "updatedAt")
           VALUES ($1, $2, $3, now(), now(), now())
           ON CONFLICT ("user", waypoint) DO NOTHING
           RETURNING id`,
          [userId, route.id, route.type],
        )
      ).rows[0]?.id;

      if (!visitId) {
        visitId = (
          await client.query<{ id: string }>(
            `SELECT id FROM visits WHERE "user" = $1 AND waypoint = $2`,
            [userId, route.id],
          )
        ).rows[0]!.id;
      }
      checkpoint('after_visit');

      // Once-ever milestone / side_quest award backed by partial unique index event_visit_once.
      if (route.type === 'milestone' || route.type === 'side_quest') {
        const pts = route.type === 'milestone' ? MILESTONE_POINTS : SIDE_QUEST_POINTS;
        const eventKey = `${route.type}:${route.id}`;
        const awarded = await client.query<{ id: string }>(
          `INSERT INTO rewardevents ("user", event_key, kind, visit, label, points, earned_at, "createdAt", "updatedAt")
           VALUES ($1, $2, $3, $4, $5, $6, now(), now(), now())
           ON CONFLICT DO NOTHING
           RETURNING id`,
          [userId, eventKey, route.type, visitId, route.name, pts],
        );
        if (awarded.rowCount === 1) {
          await client.query(
            `UPDATE wallets SET total = total + $2, "updatedAt" = now() WHERE "user" = $1`,
            [userId, pts],
          );
        }
        checkpoint('after_milestone_award');
      }

      // Check if every step of this place is now visited -> once-ever place_complete award + visitor_count bump.
      const remaining = Number(
        (
          await client.query<{ n: number }>(
            `SELECT count(*)::int AS n FROM progresssteps WHERE progress = $1 AND visited = false`,
            [progress.id],
          )
        ).rows[0]?.n ?? 0,
      );

      if (steps.length > 0 && remaining === 0) {
        const placeEventKey = `place_complete:${visitingPlaceId}`;
        const placeAwarded = await client.query<{ id: string }>(
          `INSERT INTO rewardevents ("user", event_key, kind, place, label, points, earned_at, "createdAt", "updatedAt")
           VALUES ($1, $2, 'place_complete', $3, $4, $5, now(), now(), now())
           ON CONFLICT DO NOTHING
           RETURNING id`,
          [userId, placeEventKey, visitingPlaceId, `Completed ${place?.name ?? 'a place'}`, PLACE_COMPLETE_POINTS],
        );
        if (placeAwarded.rowCount === 1) {
          await client.query(
            `UPDATE wallets SET total = total + $2, "updatedAt" = now() WHERE "user" = $1`,
            [userId, PLACE_COMPLETE_POINTS],
          );
          await client.query(
            `UPDATE places SET visitor_count = visitor_count + 1, "updatedAt" = now() WHERE id = $1`,
            [visitingPlaceId],
          );
        }
        checkpoint('after_place_award');
      }

      return { confirmed: true };
    },
    options,
  );

  const progress = await evaluateProximity({ userId, visitingPlaceId, lat, long });
  return outcome.confirmed ? { confirmed: true, progress } : { confirmed: false, reason: outcome.reason, progress };
}
