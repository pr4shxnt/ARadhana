import { requireAuth } from 'express-file-cluster/auth';
import type { Request, Response } from 'express';
import { User } from '../../../model/Identity.js';
import { assertAuthUuid, resolveEntityId } from '../../../lib/ids.js';
import { accountDto } from '../../../lib/dto.js';
import { identityRoute, requiredString } from '../../../lib/identity.js';
import type { RouteMeta } from 'express-file-cluster';

export const meta: RouteMeta = {
  GET: {
    description: 'Fetch a single user by ID (admin only).',
    request: { params: { id: 'usr_01HXZ' } },
    response: { status: 200, body: { user: { id: 'usr_01HXZ', name: 'Jane Doe', email: 'jane@example.com', role: 'user' } } },
  },
  PUT: {
    description: 'Update a user by ID (admin only).',
    request: { params: { id: 'usr_01HXZ' }, body: { name: 'Jane Doe', email: 'jane@example.com', role: 'user', isActive: true } },
    response: { status: 200, body: { message: 'User updated', user: { id: 'usr_01HXZ', name: 'Jane Doe', email: 'jane@example.com', role: 'user' } } },
  },
  DELETE: {
    description: 'Delete a user by ID (admin only).',
    request: { params: { id: 'usr_01HXZ' } },
    response: { status: 200, body: { message: 'User usr_01HXZ deleted' } },
  },
};

export const middlewares = [requireAuth('admin'), assertAuthUuid];

export const GET = identityRoute(async (req, res) => {
  const id = await resolveEntityId('User', req.params.id);
  const user = await User.findUnique({ where: { id } });
  if (!user) return res.status(404).json({ error: 'User not found' });
  res.json({ user: accountDto(user) });
});
export const PUT = identityRoute(async (req, res) => {
  const id = await resolveEntityId('User', req.params.id);
  const { name, email, role, isActive } = req.body ?? {};
  if (role !== undefined && role !== 'user') return res.status(400).json({ error: 'User accounts must have role user' });
  if (isActive !== undefined && typeof isActive !== 'boolean') return res.status(400).json({ error: 'isActive must be boolean' });
  const data = { ...(name !== undefined ? { name: requiredString(name, 'name') } : {}), ...(email !== undefined ? { email: requiredString(email, 'email') } : {}), ...(isActive !== undefined ? { isActive } : {}) };
  const updated = await User.update({ where: { id }, data });
  res.json({ message: 'User updated', user: accountDto(updated) });
});
export const DELETE = identityRoute(async (req, res) => {
  const id = await resolveEntityId('User', req.params.id);
  await User.delete({ where: { id } });
  res.json({ message: `User ${id} deleted` });
});
