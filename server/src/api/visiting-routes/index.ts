import { requireAuth } from 'express-file-cluster/auth';
import type { RouteMeta } from 'express-file-cluster';
import { Place, Waypoint } from '../../model/Content.js';
import { authIdentity, assertAuthUuid, resolveEntityId } from '../../lib/ids.js';
import { waypointDto } from '../../lib/dto.js';
import { contentRoute, waypointInput, objectBody } from '../../lib/content.js';

export const meta: RouteMeta = {
  GET: {
    description: 'List route points for a visiting place, ordered by index.',
    request: { query: { visiting_place_id: '64f0...' } },
    response: { status: 200, body: { routes: [] } },
  },
  POST: {
    description: 'Create a single route point (admin only).',
    request: {
      body: {
        visiting_place_id: '64f0...',
        name: 'Courtyard door',
        description: 'Entrance to the courtyard',
        type: 'start',
        coordinates: { lat: '27.7110', long: '85.3243' },
        media: 'https://example.com/photo.png',
        video: 'https://example.com/story.mp4',
        model3d: 'https://example.com/model.glb',
        index: 0,
      },
    },
    response: { status: 201, body: { message: 'Route point created', route: {} } },
  },
};

export const middlewares = [requireAuth('user', 'admin'), assertAuthUuid];
export const GET = contentRoute(async (req, res) => {
  const place = await resolveEntityId('VisitingPlace', req.query.visiting_place_id);
  if (!await Place.findUnique({ where: { id: place } })) return res.status(404).json({ error: 'Place not found' });
  const routes = await Waypoint.findMany({ where: { place }, orderBy: { index: 'asc' } });
  res.json({ routes: routes.map(waypointDto) });
});
export const POST = contentRoute(async (req, res) => {
  if (authIdentity(req).role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
  const body = objectBody(req.body);
  const place = await resolveEntityId('VisitingPlace', body.visiting_place_id);
  if (!await Place.findUnique({ where: { id: place } })) return res.status(404).json({ error: 'Place not found' });
  const route = await Waypoint.create({ data: { ...waypointInput(body), place } as Parameters<typeof Waypoint.create>[0]['data'] });
  res.status(201).json({ message: 'Route point created', route: waypointDto(route) });
});
