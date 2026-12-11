import { pgPool } from './pgTx.js';

export const LEADERBOARD_SORTS = ['milestones', 'places', 'side_quests'] as const;
export type LeaderboardSort = (typeof LEADERBOARD_SORTS)[number];

export interface LeaderboardEntry {
  id: string;
  name: string;
  avatar: string | null;
  milestones: number;
  places: number;
  side_quests: number;
}

const LEADERBOARD_ORDER_SQL: Record<LeaderboardSort, string> = {
  milestones: 'milestones DESC, places DESC, side_quests DESC, u.name ASC, u.id ASC',
  places: 'places DESC, milestones DESC, side_quests DESC, u.name ASC, u.id ASC',
  side_quests: 'side_quests DESC, milestones DESC, places DESC, u.name ASC, u.id ASC',
};

/**
 * Single bounded relational aggregate query for the community leaderboard.
 * Never joins wallets or rewardevents — AR points remain strictly private.
 */
export async function getLeaderboard(
  by: LeaderboardSort,
  limit = 20,
): Promise<{ by: LeaderboardSort; entries: LeaderboardEntry[] }> {
  const safeLimit = Math.min(20, Math.max(1, Math.trunc(limit) || 20));
  const orderSql = LEADERBOARD_ORDER_SQL[by] ?? LEADERBOARD_ORDER_SQL.milestones;

  const { rows } = await pgPool().query<{
    id: string;
    name: string;
    avatar: string | null;
    milestones: number;
    places: number;
    side_quests: number;
  }>(
    `SELECT
       u.id,
       u.name,
       u.avatar,
       COUNT(DISTINCT CASE WHEN s.visited AND w.type = 'milestone' THEN s.id END)::int AS milestones,
       COUNT(DISTINCT CASE WHEN s.visited THEN p.id END)::int AS places,
       COUNT(DISTINCT CASE WHEN s.visited AND w.type = 'side_quest' THEN s.id END)::int AS side_quests
     FROM users u
     LEFT JOIN progresses p ON p."user" = u.id
     LEFT JOIN progresssteps s ON s.progress = p.id AND s.visited = true
     LEFT JOIN waypoints w ON w.id = s.waypoint
     WHERE u."isActive" = true AND u.role = 'user'
     GROUP BY u.id, u.name, u.avatar
     ORDER BY ${orderSql}
     LIMIT $1`,
    [safeLimit],
  );

  return {
    by,
    entries: rows.map((r) => ({
      id: r.id,
      name: r.name,
      avatar: r.avatar ?? null,
      milestones: Number(r.milestones),
      places: Number(r.places),
      side_quests: Number(r.side_quests),
    })),
  };
}

const dayKey = (d: Date) => d.toISOString().slice(0, 10);

function emptySeries(days: number): Map<string, number> {
  const series = new Map<string, number>();
  const today = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setUTCDate(d.getUTCDate() - i);
    series.set(dayKey(d), 0);
  }
  return series;
}

/**
 * Bounded constant-query relational analytics for the admin dashboard (5 SQL queries total,
 * regardless of user/progress row count).
 */
export async function getAdminAnalytics(rawDays: unknown) {
  const parsed = Number(rawDays);
  const days = Math.min(365, Math.max(7, Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : 30));
  const registrations = emptySeries(days);
  const milestones = emptySeries(days);
  const windowStart = [...registrations.keys()][0]!;

  const [regRes, msRes, roleRes, statusRes, placesRes] = await Promise.all([
    pgPool().query<{ day: string; count: number }>(
      `SELECT to_char(date_trunc('day', "createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS day,
              count(*)::int AS count
       FROM users
       WHERE "createdAt" >= ($1::date AT TIME ZONE 'UTC')
       GROUP BY 1
       ORDER BY 1 ASC`,
      [windowStart],
    ),
    pgPool().query<{ day: string; count: number }>(
      `SELECT to_char(date_trunc('day', visited_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS day,
              count(*)::int AS count
       FROM visits
       WHERE waypoint_type = 'milestone'
         AND visited_at >= ($1::date AT TIME ZONE 'UTC')
       GROUP BY 1
       ORDER BY 1 ASC`,
      [windowStart],
    ),
    pgPool().query<{ role: string; count: number }>(
      `SELECT role, count(*)::int AS count FROM users GROUP BY role ORDER BY role ASC`,
    ),
    pgPool().query<{ active: number; suspended: number; verified: number; unverified: number }>(
      `SELECT
         count(*) FILTER (WHERE "isActive")::int AS active,
         count(*) FILTER (WHERE NOT "isActive")::int AS suspended,
         count(*) FILTER (WHERE "isVerified")::int AS verified,
         count(*) FILTER (WHERE NOT "isVerified")::int AS unverified
       FROM users`,
    ),
    pgPool().query<{ id: string; name: string; started: number; completed: number }>(
      `SELECT
         l.id,
         l.name,
         count(p.id)::int AS started,
         count(p.id) FILTER (
           WHERE EXISTS (SELECT 1 FROM progresssteps s WHERE s.progress = p.id)
             AND NOT EXISTS (SELECT 1 FROM progresssteps s WHERE s.progress = p.id AND NOT s.visited)
         )::int AS completed
       FROM places l
       LEFT JOIN progresses p ON p.place = l.id
       GROUP BY l.id, l.name, l."createdAt"
       ORDER BY l."createdAt" ASC, l.id ASC
       LIMIT 200`,
    ),
  ]);

  for (const r of regRes.rows) {
    if (registrations.has(r.day)) registrations.set(r.day, Number(r.count));
  }
  for (const r of msRes.rows) {
    if (milestones.has(r.day)) milestones.set(r.day, Number(r.count));
  }

  const st = statusRes.rows[0] ?? { active: 0, suspended: 0, verified: 0, unverified: 0 };

  return {
    periodDays: days,
    registrations: [...registrations.entries()].map(([date, count]) => ({ date, count })),
    milestones: [...milestones.entries()].map(([date, count]) => ({ date, count })),
    roles: roleRes.rows.map((r) => ({ role: r.role, count: Number(r.count) })),
    status: {
      active: Number(st.active),
      suspended: Number(st.suspended),
      verified: Number(st.verified),
      unverified: Number(st.unverified),
    },
    places: placesRes.rows.map((p) => ({
      id: p.id,
      name: p.name,
      started: Number(p.started),
      completed: Number(p.completed),
    })),
  };
}

/** Single-query aggregate stats for /admin/dashboard. */
export async function getAdminDashboardStats() {
  const row = (
    await pgPool().query<{ total: number; active: number; verified: number }>(
      `SELECT
         count(*)::int AS total,
         count(*) FILTER (WHERE "isActive")::int AS active,
         count(*) FILTER (WHERE "isVerified")::int AS verified
       FROM users`,
    )
  ).rows[0] ?? { total: 0, active: 0, verified: 0 };

  return {
    totalUsers: Number(row.total),
    activeUsers: Number(row.active),
    verifiedUsers: Number(row.verified),
  };
}

/** Single-query bounded personal dashboard summary for /user/dashboard. */
export async function getUserDashboard(userId: string) {
  const row = (
    await pgPool().query<{
      places_started: number;
      milestones_visited: number;
      badges_earned: number;
      points_balance: number;
      recent_activity: Array<{ id: string; kind: string; points: number; label: string; earned_at: string }>;
    }>(
      `SELECT
         (SELECT count(*)::int FROM progresses WHERE "user" = $1) AS places_started,
         (SELECT count(*)::int FROM visits WHERE "user" = $1 AND waypoint_type = 'milestone') AS milestones_visited,
         (SELECT count(DISTINCT place)::int FROM rewardevents WHERE "user" = $1 AND kind = 'place_complete') AS badges_earned,
         coalesce((SELECT total::int FROM wallets WHERE "user" = $1), 0) AS points_balance,
         coalesce(
           (SELECT jsonb_agg(item ORDER BY item->>'earned_at' DESC)
            FROM (
              SELECT jsonb_build_object(
                'id', id,
                'kind', kind,
                'points', points,
                'label', label,
                'earned_at', to_char(earned_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
              ) AS item
              FROM rewardevents
              WHERE "user" = $1
              ORDER BY earned_at DESC, id DESC
              LIMIT 10
            ) recent),
           '[]'::jsonb
         ) AS recent_activity`,
      [userId],
    )
  ).rows[0];

  return {
    stats: {
      placesStarted: Number(row?.places_started ?? 0),
      milestonesVisited: Number(row?.milestones_visited ?? 0),
      badgesEarned: Number(row?.badges_earned ?? 0),
      pointsBalance: Number(row?.points_balance ?? 0),
    },
    recentActivity: row?.recent_activity ?? [],
    quickActions: [],
  };
}
