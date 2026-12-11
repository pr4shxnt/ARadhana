import type { Request, Response, RequestHandler } from 'express';
import { HttpError } from 'express-file-cluster';
import { postgresCode } from './pgTx.js';
import { User, Admin } from '../model/Identity.js';

export function identityRoute(handler: (req: Request, res: Response) => Promise<unknown>): RequestHandler {
  return async (req, res, next) => {
    try { await handler(req, res); }
    catch (error) {
      const code = postgresCode(error);
      if (code === '23505') {
        // EFC may wrap native errors. Never include the conflicting private value.
        const isUsername = (value: unknown): boolean => !!value && typeof value === 'object' &&
          (('constraint' in value && value.constraint === 'users_username_key') || ('message' in value && typeof value.message === 'string' && value.message.includes('users_username_key')) || ('cause' in value && isUsername(value.cause)));
        res.status(409).json({ error: isUsername(error) ? 'Username is already taken' : 'Email already in use' }); return;
      }
      if (code === '23503') { res.status(409).json({ error: 'Account has retained history and cannot be deleted' }); return; }
      if (code === '22P02' || code === '23514' || code === '23502') { res.status(400).json({ error: 'Invalid account data' }); return; }
      next(error);
    }
  };
}
export function requiredString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new HttpError(400, `${field} is required`);
  return value;
}
export function pagination(req: Request, defaultLimit = 20) {
  const page = req.query.page === undefined ? 1 : Number(req.query.page);
  const limit = req.query.limit === undefined ? defaultLimit : Number(req.query.limit);
  if (!Number.isSafeInteger(page) || page < 1 || page > 100_000 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new HttpError(400, 'Invalid pagination');
  return { page, limit, skip: (page - 1) * limit };
}
export const accountByRole = (role: 'user' | 'admin', id: string) => role === 'admin' ? Admin.findUnique({ where: { id } }) : User.findUnique({ where: { id } });
