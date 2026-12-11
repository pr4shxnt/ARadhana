import { requireAuth } from 'express-file-cluster/auth';
import type { RouteMeta } from 'express-file-cluster';
import { getAdminAnalytics } from '../../../lib/reporting.js';
import { assertAuthUuid } from '../../../lib/ids.js';
import { contentRoute } from '../../../lib/content.js';

export const meta: RouteMeta = {
  GET: {
    description: 'Analytics overview for the admin dashboard: registrations & milestones per day, role/status breakdowns, trip completion per place (admin only).',
    request: { query: { days: '30' } },
    response: {
      status: 200,
      body: {
        periodDays: 30,
        registrations: [{ date: '2026-07-01', count: 2 }],
        milestones: [{ date: '2026-07-01', count: 1 }],
        roles: [{ role: 'user', count: 12 }],
        status: { active: 10, suspended: 2, verified: 8, unverified: 4 },
        places: [{ id: '64f0...', name: 'Orchid College', started: 6, completed: 2 }],
      },
    },
  },
};

export const middlewares = [requireAuth('admin'), assertAuthUuid];

export const GET = contentRoute(async (req, res) => {
  res.json(await getAdminAnalytics(req.query.days));
});
