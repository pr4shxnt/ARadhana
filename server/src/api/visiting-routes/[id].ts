import { requireAuth } from 'express-file-cluster/auth';
import type { RouteMeta } from 'express-file-cluster';
import { Waypoint } from '../../model/Content.js';
import { authIdentity, assertAuthUuid, resolveEntityId } from '../../lib/ids.js';
import { waypointDto } from '../../lib/dto.js';
import { contentRoute, waypointInput } from '../../lib/content.js';

export const meta: RouteMeta = {
  GET: {
    description: 'Fetch a single route point by ID.',
    request: { params: { id: '64f0...' } },
    response: { status: 200, body: { route: {} } },
  },
  PUT: {
    description: 'Update a route point by ID (admin only).',
    request: { params: { id: '64f0...' }, body: { name: 'Courtyard door', description: 'Updated', type: 'start', coordinates: { lat: '27.7110', long: '85.3243' }, media: 'https://example.com/photo.png', video: 'https://example.com/story.mp4', model3d: 'https://example.com/model.glb', index: 0 } },
    response: { status: 200, body: { message: 'Route point updated', route: {} } },
  },
  DELETE: {
    description: 'Delete a route point by ID (admin only).',
    request: { params: { id: '64f0...' } },
    response: { status: 200, body: { message: 'Route point deleted' } },
  },
};

export const middlewares = [requireAuth('user', 'admin'), assertAuthUuid];
export const GET = contentRoute(async (req, res) => {
  const id = await resolveEntityId('VisitingRoutes', req.params.id);
  const route = await Waypoint.findUnique({ where: { id } });
  if (!route) return res.status(404).json({ error: 'Route point not found' });
  res.json({ route: waypointDto(route) });
});
export const PUT = contentRoute(async (req, res) => {
  if (authIdentity(req).role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
  const id = await resolveEntityId('VisitingRoutes', req.params.id);
  if (!await Waypoint.findUnique({ where: { id } })) return res.status(404).json({ error: 'Route point not found' });
  const route = await Waypoint.update({ where: { id }, data: waypointInput(req.body, true) });
  res.json({ message: 'Route point updated', route: waypointDto(route) });
});
export const DELETE = contentRoute(async (req, res) => {
  if (authIdentity(req).role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
  const id = await resolveEntityId('VisitingRoutes', req.params.id);
  if (!await Waypoint.findUnique({ where: { id } })) return res.status(404).json({ error: 'Route point not found' });
  await Waypoint.delete({ where: { id } });
  res.json({ message: 'Route point deleted' });
});
