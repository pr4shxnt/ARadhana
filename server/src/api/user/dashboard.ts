import { requireAuth } from 'express-file-cluster/auth';
import type { RouteMeta } from 'express-file-cluster';
import { assertAuthUuid, authIdentity } from '../../lib/ids.js';
import { contentRoute } from '../../lib/content.js';
import { getUserDashboard } from '../../lib/reporting.js';

export const meta: RouteMeta = {
  GET: {
    description: 'Personal dashboard: stats, recent activity, and quick actions.',
    response: { status: 200, body: { stats: {}, recentActivity: [], quickActions: [] } },
  },
};

export const middlewares = [requireAuth('user', 'admin'), assertAuthUuid];

export const GET = contentRoute(async (req, res) => {
  const { id, role } = authIdentity(req);
  if (role === 'admin') {
    return res.json({
      stats: { placesStarted: 0, milestonesVisited: 0, badgesEarned: 0, pointsBalance: 0 },
      recentActivity: [],
      quickActions: [],
    });
  }
  res.json(await getUserDashboard(id));
});
