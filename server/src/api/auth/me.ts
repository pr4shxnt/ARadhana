import { requireAuth } from 'express-file-cluster/auth';
import type { Request, Response } from 'express';
import type { RouteMeta } from 'express-file-cluster';
import { assertAuthUuid, authIdentity } from '../../lib/ids.js';
import { accountByRole, identityRoute } from '../../lib/identity.js';
import { accountDto } from '../../lib/dto.js';

export const meta: RouteMeta = {
  GET: {
    description: 'Return the currently authenticated user.',
    response: { status: 200, body: { user: { id: '1', role: 'user', email: 'user@example.com' } } },
  },
};

export const middlewares = [requireAuth('user', 'admin'), assertAuthUuid];

export const GET = identityRoute(async (req: Request, res: Response) => {
  const { role, id } = authIdentity(req);
  const user = await accountByRole(role, id);
  if (!user || !user.isActive) return res.status(401).json({ error: 'Please sign in again' });
  res.json({ user: accountDto(user) });
});
