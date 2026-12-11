import { requireAuth } from 'express-file-cluster/auth';
import type { RouteMeta } from 'express-file-cluster';
import { Place } from '../../model/Content.js';
import { authIdentity, assertAuthUuid } from '../../lib/ids.js';
import { placeDto } from '../../lib/dto.js';
import { contentRoute, placeInput } from '../../lib/content.js';

export const meta: RouteMeta = {
  GET: {
    description: 'List all visiting places.',
    response: { status: 200, body: { places: [] } },
  },
  POST: {
    description: 'Create a new visiting place (admin only).',
    request: { body: { name: 'Krishna Mandir', description: 'A Newari temple', lat: '27.7110', long: '85.3243', badge: 'https://example.com/badges/krishna-mandir.png', visit_threshold_meters: 10 } },
    response: { status: 201, body: { message: 'Place created', place: {} } },
  },
};

export const middlewares = [requireAuth('user', 'admin'), assertAuthUuid];
export const GET = contentRoute(async (_req, res) => {
  const places = await Place.findMany({ orderBy: { createdAt: 'asc' } });
  res.json({ places: places.map(placeDto) });
});
export const POST = contentRoute(async (req, res) => {
  if (authIdentity(req).role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
  const place = await Place.create({ data: placeInput(req.body) as Parameters<typeof Place.create>[0]['data'] });
  res.status(201).json({ message: 'Place created', place: placeDto(place) });
});
