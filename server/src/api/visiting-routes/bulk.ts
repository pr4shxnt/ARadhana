import { requireAuth } from 'express-file-cluster/auth';
import { HttpError, type RouteMeta } from 'express-file-cluster';
import { Place, type Waypoint as WaypointRecord } from '../../model/Content.js';
import { assertAuthUuid, resolveEntityId } from '../../lib/ids.js';
import { waypointDto } from '../../lib/dto.js';
import { contentRoute, waypointInput, objectBody } from '../../lib/content.js';
import { withPgTransaction } from '../../lib/pgTx.js';

export const meta: RouteMeta = {
  POST: {
    description: 'Bulk-create an ordered set of route points for a visiting place (admin only).',
    request: {
      body: {
        visiting_place_id: '64f0...',
        points: [
          { name: 'Courtyard door', description: 'Entrance', type: 'start', coordinates: { lat: '27.7110', long: '85.3243' }, media: 'https://example.com/photo.png', video: 'https://example.com/story.mp4', model3d: 'https://example.com/model.glb', index: 0 },
        ],
      },
    },
    response: { status: 201, body: { created: [], failed: [] } },
  },
};

export const middlewares = [requireAuth('admin'), assertAuthUuid];
export const POST = contentRoute(async (req, res) => {
  const body = objectBody(req.body);
  if (!Array.isArray(body.points) || body.points.length === 0 || body.points.length > 1000) throw new HttpError(400, 'A non-empty points array (maximum 1000) is required');
  const place = await resolveEntityId('VisitingPlace', body.visiting_place_id);
  if (!await Place.findUnique({ where: { id: place } })) return res.status(404).json({ error: 'Visiting place not found' });
  const points = body.points.map(point => waypointInput(point));
  const orders = new Set(points.map(point => point.index));
  if (orders.size !== points.length) throw new HttpError(409, 'Duplicate waypoint order');
  const created = await withPgTransaction(async client => {
    const rows: WaypointRecord[] = [];
    for (const point of points) {
      const row = await client.query<WaypointRecord>('INSERT INTO waypoints (place,name,description,type,lat,long,index,media,video,model3d) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *',
        [place,point.name,point.description,point.type,point.lat,point.long,point.index,point.media ?? null,point.video ?? null,point.model3d ?? null]);
      rows.push(row.rows[0]);
    }
    return rows;
  });
  res.status(201).json({ created: created.map(waypointDto), failed: [] });
});
