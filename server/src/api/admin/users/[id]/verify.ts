import { requireAuth } from 'express-file-cluster/auth';
import type { Request, Response } from 'express';
import { User } from '../../../../model/Identity.js';
import { assertAuthUuid, resolveEntityId } from '../../../../lib/ids.js';

import type { RouteMeta } from 'express-file-cluster';

export const meta: RouteMeta = {
  POST: {
    description: 'Mark a user\'s email as verified (admin only).',
      request: { params: { id: 'usr_01HXZ' } },
      response: { status: 200, body: { message: 'User usr_01HXZ verified' } },
  },
};

export const middlewares = [requireAuth('admin'), assertAuthUuid];

export const POST = async (req: Request, res: Response) => {
  const id = await resolveEntityId('User', req.params.id);
  const updated = await User.update({ where: { id: id }, data: { isVerified: true } });
  if (!updated) return res.status(404).json({ error: 'User not found' });
  res.json({ message: `User ${id} verified` });
};
