import { requireAuth } from 'express-file-cluster/auth';
import type { RouteMeta } from 'express-file-cluster';
import { getUserProgress, seedUserProgress } from '../../lib/proximity.js';
import { assertAuthUuid, authIdentity, resolveEntityId } from '../../lib/ids.js';
import { contentRoute, objectBody } from '../../lib/content.js';

export const meta: RouteMeta = {
  GET: {
    description: "Fetch the authenticated user's progress for a visiting place.",
    request: { query: { visiting_place_id: '64f0...' } },
    response: { status: 200, body: { progress: null } },
  },
  POST: {
    description: "Start (or resume) the authenticated user's progress for a visiting place.",
    request: { body: { visiting_place_id: '64f0...' } },
    response: { status: 200, body: { progress: {} } },
  },
};

export const middlewares = [requireAuth('user', 'admin'), assertAuthUuid];

export const GET = contentRoute(async (req, res) => {
  const { id: userId } = authIdentity(req);
  const rawPlaceId = req.query.visiting_place_id;
  if (!rawPlaceId || typeof rawPlaceId !== 'string') {
    return res.status(400).json({ error: 'visiting_place_id query param is required' });
  }
  const placeId = await resolveEntityId('VisitingPlace', rawPlaceId);
  const progress = await getUserProgress(userId, placeId);
  res.json({ progress: progress ?? null });
});

export const POST = contentRoute(async (req, res) => {
  const { id: userId } = authIdentity(req);
  const body = objectBody(req.body);
  if (!body.visiting_place_id) return res.status(400).json({ error: 'visiting_place_id is required' });
  const placeId = await resolveEntityId('VisitingPlace', body.visiting_place_id);
  const progress = await seedUserProgress(userId, placeId);
  res.json({ progress });
});
