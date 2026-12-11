import { HttpError } from 'express-file-cluster';
import type { Request, Response, RequestHandler } from 'express';
import { postgresCode } from './pgTx.js';
import { requiredString } from './identity.js';
import type { Place, Waypoint } from '../model/Content.js';

// Same strict decimal/range contract as the foundation import parser. Kept in
// runtime so the application does not depend on the isolated import root.
export function coordinate(value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(value.trim()))) throw new HttpError(400, 'Invalid coordinate');
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) throw new HttpError(400, 'Coordinate out of range');
  return number;
}
export function objectBody(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, 'Expected an object');
  return value as Record<string, unknown>;
}
export function placeInput(raw: unknown, partial = false): Partial<Place> {
  const body = objectBody(raw); const data: Partial<Place> = {};
  for (const field of ['name', 'description'] as const) if (!partial || body[field] !== undefined) data[field] = requiredString(body[field], field);
  if (!partial || body.lat !== undefined) data.lat = coordinate(body.lat, -90, 90);
  if (!partial || body.long !== undefined) data.long = coordinate(body.long, -180, 180);
  if (body.badge !== undefined) data.badge = optionalText(body.badge, 'badge');
  if (body.visit_threshold_meters !== undefined) {
    if (typeof body.visit_threshold_meters !== 'number' || !Number.isFinite(body.visit_threshold_meters) || body.visit_threshold_meters <= 0) throw new HttpError(400, 'visit_threshold_meters must be a positive number');
    data.visit_threshold_meters = body.visit_threshold_meters;
  }
  return data;
}
function optionalText(value: unknown, field: string) {
  if (typeof value !== 'string') throw new HttpError(400, `${field} must be a string`);
  return value;
}
export function waypointInput(raw: unknown, partial = false): Partial<Waypoint> {
  const body = objectBody(raw); const data: Partial<Waypoint> = {};
  for (const field of ['name', 'description'] as const) if (!partial || body[field] !== undefined) data[field] = requiredString(body[field], field);
  if (!partial || body.type !== undefined) {
    if (!['node', 'start', 'end', 'milestone', 'side_quest'].includes(String(body.type)) || typeof body.type !== 'string') throw new HttpError(400, 'Invalid waypoint type');
    data.type = body.type as Waypoint['type'];
  }
  if (!partial || body.index !== undefined) {
    if (typeof body.index !== 'number' || !Number.isSafeInteger(body.index) || body.index < 0 || body.index > 2147483647) throw new HttpError(400, 'index must be a nonnegative integer');
    data.index = body.index;
  }
  if (!partial || body.coordinates !== undefined) {
    const coords = objectBody(body.coordinates);
    data.lat = coordinate(coords.lat, -90, 90); data.long = coordinate(coords.long, -180, 180);
  }
  for (const field of ['media', 'video', 'model3d'] as const) if (body[field] !== undefined) data[field] = optionalText(body[field], field);
  return data;
}
export function contentRoute(handler: (req: Request, res: Response) => Promise<unknown>): RequestHandler {
  return async (req, res, next) => {
    try { await handler(req, res); }
    catch (error) {
      const code = postgresCode(error);
      if (code === '23505') { res.status(409).json({ error: 'Duplicate record or waypoint order' }); return; }
      if (code === '23503' || code === '23001') { res.status(409).json({ error: 'Record has related or retained history' }); return; }
      if (['22P02', '23514', '23502', '22003'].includes(code ?? '')) { res.status(400).json({ error: 'Invalid content data' }); return; }
      next(error);
    }
  };
}
