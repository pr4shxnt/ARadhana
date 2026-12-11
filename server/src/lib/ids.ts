import { HttpError } from 'express-file-cluster';
import type { Request, Response, NextFunction } from 'express';
import { User, Admin } from '../model/Identity.js';
import { LegacyMap } from '../model/ImportState.js';
import { clearAuthCookies } from './authCookies.js';

export const isUuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export const isLegacyObjectId = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{24}$/i.test(value);
const targets = { User: 'user', Admin: 'admin', Session: 'session', Role: 'role', VisitingPlace: 'place', VisitingRoutes: 'waypoint', Quiz: 'quiz', UserProgress: 'progress', QuizAttempt: 'attempt', ArPoints: 'wallet' } as const;
export async function resolveEntityId(entity: keyof typeof targets, rawId: unknown): Promise<string> {
  if (isUuid(rawId)) return rawId;
  if (!isLegacyObjectId(rawId)) throw new HttpError(400, 'Invalid identifier');
  const mappings = await LegacyMap.findMany({ where: { entity, legacy_id: rawId }, take: 2 });
  if (mappings.length !== 1) throw new HttpError(404, 'Record not found');
  const id = mappings[0][targets[entity]];
  if (!isUuid(id)) throw new HttpError(404, 'Record not found');
  return id;
}
export interface AuthIdentity { id: string; role: 'user' | 'admin'; email: string }
export function authIdentity(req: Request): AuthIdentity {
  return (req as Request & { user: AuthIdentity }).user;
}
/** Reject old subjects before binding UUIDs, including signed pre-cutover JWTs. */
export async function assertAuthUuid(req: Request, res: Response, next: NextFunction) {
  const identity = authIdentity(req);
  if (!identity || !isUuid(identity.id) || !['user', 'admin'].includes(identity.role)) {
    clearAuthCookies(res);
    return res.status(401).json({ error: 'Please sign in again' });
  }
  try {
    const account = identity.role === 'admin'
      ? await Admin.findUnique({ where: { id: identity.id } })
      : await User.findUnique({ where: { id: identity.id } });
    if (!account || !account.isActive) {
      clearAuthCookies(res);
      return res.status(401).json({ error: 'Please sign in again' });
    }
    next();
  } catch (error) { next(error); }
}
