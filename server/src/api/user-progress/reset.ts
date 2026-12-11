import { requireAuth } from 'express-file-cluster/auth';
import type { RouteMeta } from 'express-file-cluster';
import { resetUserProgress } from '../../lib/proximity.js';
import { assertAuthUuid, authIdentity, resolveEntityId } from '../../lib/ids.js';
import { contentRoute, objectBody } from '../../lib/content.js';

export const meta: RouteMeta = {
  POST: {
    description: "Reset the caller's route progress for a place so it can be revisited. Earned badges, milestones and AR points are permanent and survive the reset.",
    request: { body: { visiting_place_id: '64f0...' } },
    response: { status: 200, body: { message: 'Progress reset', progress: {} } },
  },
};

export const middlewares = [requireAuth('user'), assertAuthUuid];

export const POST = contentRoute(async (req, res) => {
  const { id: userId } = authIdentity(req);
  const body = objectBody(req.body);
  if (!body.visiting_place_id) return res.status(400).json({ error: 'visiting_place_id is required' });
  const placeId = await resolveEntityId('VisitingPlace', body.visiting_place_id);
  const progress = await resetUserProgress(userId, placeId);
  res.json({ message: 'Progress reset', progress });
});
