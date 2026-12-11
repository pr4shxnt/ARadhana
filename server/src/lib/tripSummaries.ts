import { pgPool } from './pgTx.js';

export interface TripSummary {
  progress_id: string;
  place: { id: string; name: string; description: string; badge: string | null };
  total_points: number; visited_points: number;
  milestones: { id: string; name: string; description: string; index: number; visited: boolean }[];
  badge_earned: boolean;
}
export async function hasCompletedPlace(userId: string, placeId: string): Promise<boolean> {
  const { rows } = await pgPool().query<{ completed: boolean }>(`SELECT
    EXISTS(SELECT 1 FROM rewardevents WHERE "user"=$1 AND place=$2 AND kind='place_complete')
    OR EXISTS(SELECT 1 FROM progresses p WHERE p."user"=$1 AND p.place=$2
      AND EXISTS(SELECT 1 FROM progresssteps s WHERE s.progress=p.id)
      AND NOT EXISTS(SELECT 1 FROM progresssteps s WHERE s.progress=p.id AND NOT s.visited)) AS completed`, [userId, placeId]);
  return rows[0].completed;
}
/** One bounded relational query; no name-based joins between unrelated milestones. */
export async function buildTripSummaries(userId: string): Promise<TripSummary[]> {
  const { rows } = await pgPool().query<TripSummary>(`SELECT p.id AS progress_id,
    jsonb_build_object('id', l.id, 'name', l.name, 'description', l.description, 'badge', l.badge) AS place,
    (SELECT count(*)::int FROM progresssteps s WHERE s.progress=p.id) AS total_points,
    (SELECT count(*)::int FROM progresssteps s WHERE s.progress=p.id AND s.visited) AS visited_points,
    coalesce((SELECT jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'description', w.description,
      'index', w.index, 'visited', coalesce(s.visited, false)) ORDER BY w.index)
      FROM waypoints w LEFT JOIN progresssteps s ON s.waypoint=w.id AND s.progress=p.id
      WHERE w.place=l.id AND w.type='milestone'), '[]'::jsonb) AS milestones,
    (EXISTS(SELECT 1 FROM rewardevents e WHERE e."user"=$1 AND e.place=l.id AND e.kind='place_complete')
      OR CASE WHEN EXISTS(SELECT 1 FROM waypoints w WHERE w.place=l.id AND w.type='milestone')
        THEN NOT EXISTS(SELECT 1 FROM waypoints w WHERE w.place=l.id AND w.type='milestone'
          AND NOT EXISTS(SELECT 1 FROM visits v WHERE v."user"=$1 AND v.waypoint=w.id)
          AND NOT EXISTS(SELECT 1 FROM progresssteps s WHERE s.progress=p.id AND s.waypoint=w.id AND s.visited))
        ELSE EXISTS(SELECT 1 FROM progresssteps s WHERE s.progress=p.id)
          AND NOT EXISTS(SELECT 1 FROM progresssteps s WHERE s.progress=p.id AND NOT s.visited)
        END) AS badge_earned
    FROM progresses p JOIN places l ON l.id=p.place WHERE p."user"=$1
    ORDER BY p."createdAt" DESC, p.id DESC LIMIT 200`, [userId]);
  return rows;
}
