import { requireAuth } from 'express-file-cluster/auth';
import type { RouteMeta } from 'express-file-cluster';
import { getWalletWithHistory, REWARDS } from '../../lib/rewards.js';
import { assertAuthUuid, authIdentity } from '../../lib/ids.js';
import { contentRoute } from '../../lib/content.js';

export const meta: RouteMeta = {
  GET: {
    description: "The caller's private AR points balance, ledger, and the redeemable rewards catalog. AR points are never exposed to other users.",
    response: { status: 200, body: { total: 45, entries: [{ source: 'milestone', ref_id: '64f0...', label: 'Visit Orchid Parking Area', points: 10, earned_at: '2026-07-11T00:00:00.000Z' }], rewards: [] } },
  },
};

export const middlewares = [requireAuth('user', 'admin'), assertAuthUuid];

export const GET = contentRoute(async (req, res) => {
  const { id: userId, role } = authIdentity(req);
  if (role === 'admin') {
    return res.json({ total: 0, entries: [], rewards: REWARDS });
  }
  const data = await getWalletWithHistory(userId);
  res.json(data);
});
