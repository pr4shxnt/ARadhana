import { requireAuth } from 'express-file-cluster/auth';
import type { RouteMeta } from 'express-file-cluster';
import { redeemRewardAtomic } from '../../../lib/rewards.js';
import { assertAuthUuid, authIdentity } from '../../../lib/ids.js';
import { contentRoute, objectBody } from '../../../lib/content.js';

export const meta: RouteMeta = {
  POST: {
    description: "Redeem a reward from the catalog with the caller's AR points using an atomic balance check and request idempotency key.",
    request: { body: { reward_id: 'canteen-tea', request_key: 'optional-idempotency-key' } },
    response: { status: 200, body: { message: 'Redeemed Canteen tea voucher', total: 15, request_key: '...', replayed: false } },
  },
};

export const middlewares = [requireAuth('user'), assertAuthUuid];

export const POST = contentRoute(async (req, res) => {
  const { id: userId } = authIdentity(req);
  const body = objectBody(req.body);
  const rewardId = typeof body.reward_id === 'string' ? body.reward_id : '';
  const headerKey = req.get('idempotency-key');
  const bodyKey = typeof body.request_key === 'string' ? body.request_key : undefined;
  const requestKey = headerKey && headerKey.trim() ? headerKey.trim() : bodyKey;

  const result = await redeemRewardAtomic({ userId, rewardId, requestKey });
  if (!result.ok) return res.status(result.status).json({ error: result.error });

  res.json({
    message: result.message,
    total: result.total,
    request_key: result.request_key,
    replayed: result.replayed,
  });
});
