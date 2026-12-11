import { requireAuth } from 'express-file-cluster/auth';
import { HttpError, type RouteMeta } from 'express-file-cluster';
import { Place } from '../../model/Content.js';
import { assertAuthUuid, resolveEntityId } from '../../lib/ids.js';
import { placeDto } from '../../lib/dto.js';
import { contentRoute, placeInput } from '../../lib/content.js';
import { withPgTransaction } from '../../lib/pgTx.js';

export const meta: RouteMeta = {
  GET: {
    description: 'Fetch a single visiting place by ID (admin only).',
    request: { params: { id: '64f0...' } },
    response: { status: 200, body: { place: {} } },
  },
  PUT: {
    description: 'Update a visiting place by ID (admin only).',
    request: { params: { id: '64f0...' }, body: { name: 'Krishna Mandir', description: 'Updated', lat: '27.7110', long: '85.3243', visit_threshold_meters: 10 } },
    response: { status: 200, body: { message: 'Place updated', place: {} } },
  },
  DELETE: {
    description: 'Delete a visiting place and all its route points and progress (admin only).',
    request: { params: { id: '64f0...' } },
    response: { status: 200, body: { message: 'Place deleted' } },
  },
};

export const middlewares = [requireAuth('admin'), assertAuthUuid];
export const GET = contentRoute(async (req, res) => {
  const id = await resolveEntityId('VisitingPlace', req.params.id);
  const place = await Place.findUnique({ where: { id } });
  if (!place) return res.status(404).json({ error: 'Place not found' });
  res.json({ place: placeDto(place) });
});
export const PUT = contentRoute(async (req, res) => {
  const id = await resolveEntityId('VisitingPlace', req.params.id);
  if (!await Place.findUnique({ where: { id } })) return res.status(404).json({ error: 'Place not found' });
  const place = await Place.update({ where: { id }, data: placeInput(req.body, true) });
  res.json({ message: 'Place updated', place: placeDto(place) });
});
export const DELETE = contentRoute(async (req, res) => {
  const id = await resolveEntityId('VisitingPlace', req.params.id);
  await withPgTransaction(async client => {
    const found = await client.query('SELECT id FROM places WHERE id=$1 FOR UPDATE', [id]);
    if (!found.rows.length) throw new HttpError(404, 'Place not found');
    // Every removal rolls back if any permanent history or import mapping restricts it.
    await client.query('DELETE FROM progresssteps WHERE place=$1', [id]);
    await client.query('DELETE FROM progresses WHERE place=$1', [id]);
    await client.query('DELETE FROM waypoints WHERE place=$1', [id]);
    await client.query('DELETE FROM options WHERE question IN (SELECT q.id FROM questions q JOIN quizes z ON z.id=q.quiz WHERE z.place=$1)', [id]);
    await client.query('DELETE FROM questions WHERE quiz IN (SELECT id FROM quizes WHERE place=$1)', [id]);
    await client.query('DELETE FROM quizes WHERE place=$1', [id]);
    await client.query('DELETE FROM places WHERE id=$1', [id]);
  });
  res.json({ message: 'Place deleted' });
});
