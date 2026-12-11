import { requireAuth } from 'express-file-cluster/auth';
import type { RouteMeta } from 'express-file-cluster';
import { User, Admin } from '../../model/Identity.js';
import { buildTripSummaries } from '../../lib/tripSummaries.js';
import { assertAuthUuid, authIdentity } from '../../lib/ids.js';
import { contentRoute } from '../../lib/content.js';

export const meta: RouteMeta = {
  GET: {
    description: "Summarise the authenticated user's trips: progress, milestones and earned badges per visiting place.",
    response: { status: 200, body: { user: { name: 'Prashant', avatar: null }, trips: [] } },
  },
};

export const middlewares = [requireAuth('user', 'admin'), assertAuthUuid];

export const GET = contentRoute(async (req, res) => {
  const { id: userId, role } = authIdentity(req);
  if (role === 'admin') {
    const admin = await Admin.findUnique({ where: { id: userId } });
    return res.json({ user: admin ? { name: admin.name, avatar: null } : null, trips: [] });
  }
  const [user, trips] = await Promise.all([
    User.findUnique({ where: { id: userId } }),
    buildTripSummaries(userId),
  ]);
  res.json({
    user: user ? { name: user.name, avatar: user.avatar ?? null } : null,
    trips,
  });
});
