import { requireAuth } from 'express-file-cluster/auth';
import type { Request, Response } from 'express';
import bcrypt from 'bcrypt';
import { User, Admin } from '../../model/Identity.js';
import { authIdentity, assertAuthUuid } from '../../lib/ids.js';
import { identityRoute, requiredString, accountByRole } from '../../lib/identity.js';
import type { RouteMeta } from 'express-file-cluster';

export const meta: RouteMeta = {
  POST: {
    description: 'Change password for the authenticated user.',
      request: { body: { oldPassword: 'current', newPassword: 'newpassword' } },
      response: { status: 200, body: { message: 'Password changed successfully' } },
  },
};

export const middlewares = [requireAuth('user', 'admin'), assertAuthUuid];

export const POST = identityRoute(async (req, res) => {
  const { id, role } = authIdentity(req);
  const oldPassword = requiredString(req.body?.oldPassword, 'oldPassword');
  const newPassword = requiredString(req.body?.newPassword, 'newPassword');
  const account = await accountByRole(role, id);
  if (!account || !await bcrypt.compare(oldPassword, account.password)) return res.status(401).json({ error: 'Invalid credentials' });
  const data = { password: await bcrypt.hash(newPassword, 10), refreshToken: null, refreshTokenExpiry: null };
  if (role === 'admin') await Admin.update({ where: { id }, data });
  else await User.update({ where: { id }, data });
  res.json({ message: 'Password changed successfully' });
});
