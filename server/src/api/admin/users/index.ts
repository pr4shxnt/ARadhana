import { requireAuth } from 'express-file-cluster/auth';
import type { Request, Response } from 'express';
import bcrypt from 'bcrypt';
import { User } from '../../../model/Identity.js';
import { assertAuthUuid } from '../../../lib/ids.js';
import { accountDto } from '../../../lib/dto.js';
import { identityRoute, requiredString, pagination } from '../../../lib/identity.js';
import type { RouteMeta } from 'express-file-cluster';

export const meta: RouteMeta = {
  GET: {
    description: 'List all users, paginated (admin only).',
    request: { query: { page: '1', limit: '20' } },
    response: { status: 200, body: { users: [], total: 0, page: 1, limit: 20 } },
  },
  POST: {
    description: 'Create a new user account (admin only).',
    request: { body: { name: 'Jane Doe', email: 'jane@example.com', password: 'secret', role: 'user' } },
    response: { status: 201, body: { message: 'User created', user: { id: 'new-id', name: 'Jane Doe', email: 'jane@example.com', role: 'user' } } },
  },
};

export const middlewares = [requireAuth('admin'), assertAuthUuid];

export const GET = identityRoute(async (req, res) => {
  const { page, limit, skip } = pagination(req);
  const [all, total] = await Promise.all([User.findMany({ skip, take: limit, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }] }), User.count()]);
  res.json({ users: all.map(accountDto), total, page, limit });
});
export const POST = identityRoute(async (req, res) => {
  const name = requiredString(req.body?.name, 'name');
  const email = requiredString(req.body?.email, 'email');
  const password = requiredString(req.body?.password, 'password');
  if (req.body?.role !== undefined && req.body.role !== 'user') return res.status(400).json({ error: 'User accounts must have role user' });
  const user = await User.create({ data: { name, email, password: await bcrypt.hash(password, 10), role: 'user' } });
  res.status(201).json({ message: 'User created', user: accountDto(user) });
});
