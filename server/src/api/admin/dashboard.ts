import { requireAuth } from 'express-file-cluster/auth';
import type { RouteMeta } from 'express-file-cluster';
import { getAdminDashboardStats } from '../../lib/reporting.js';
import { assertAuthUuid } from '../../lib/ids.js';
import { contentRoute } from '../../lib/content.js';

export const meta: RouteMeta = {
  GET: {
    description: 'Admin dashboard stats. Requires admin role.',
    response: { status: 200, body: { stats: { totalUsers: 120, activeUsers: 98, verifiedUsers: 84 } } },
  },
};

export const middlewares = [requireAuth('admin'), assertAuthUuid];

export const GET = contentRoute(async (_req, res) => {
  res.json({ stats: await getAdminDashboardStats() });
});
