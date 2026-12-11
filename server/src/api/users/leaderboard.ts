import { requireAuth } from 'express-file-cluster/auth';
import type { RouteMeta } from 'express-file-cluster';
import { getLeaderboard, LEADERBOARD_SORTS, type LeaderboardSort } from '../../lib/reporting.js';
import { assertAuthUuid } from '../../lib/ids.js';
import { contentRoute } from '../../lib/content.js';

export const meta: RouteMeta = {
  GET: {
    description:
      'Community leaderboard sorted by milestones, visited places, or completed side quests. AR points are private and never included.',
    request: { query: { by: 'milestones' } },
    response: {
      status: 200,
      body: { by: 'milestones', entries: [{ id: '64f0...', name: 'Prashant', avatar: null, milestones: 3, places: 1, side_quests: 2 }] },
    },
  },
};

export const middlewares = [requireAuth('user', 'admin'), assertAuthUuid];

export const GET = contentRoute(async (req, res) => {
  const by: LeaderboardSort = (LEADERBOARD_SORTS as readonly string[]).includes(String(req.query.by))
    ? (req.query.by as LeaderboardSort)
    : 'milestones';
  res.json(await getLeaderboard(by, 20));
});
