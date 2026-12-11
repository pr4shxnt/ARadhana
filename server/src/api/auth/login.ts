import type { Request, Response } from 'express';
import bcrypt from 'bcrypt';
import crypto from 'node:crypto';
import { issueAccessCookie, setRefreshCookie } from '../../lib/authCookies.js';
import { User } from '../../model/Identity.js';
import { Admin } from '../../model/Identity.js';
import type { RouteMeta } from 'express-file-cluster';

export const meta: RouteMeta = {
  POST: {
    description: 'Authenticate a user or admin and issue a JWT.',
    request: { body: { email: 'user@example.com', password: 'user' } },
    response: { status: 200, body: { message: 'Logged in as user' } },
  },
};

const REFRESH_TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days

async function issueRefreshToken(
  res: Response,
  role: 'user' | 'admin',
  id: string,
): Promise<void> {
  const refreshToken = crypto.randomBytes(40).toString('hex');
  const data = { refreshToken, refreshTokenExpiry: new Date(Date.now() + REFRESH_TOKEN_TTL_MS) };
  if (role === 'admin') await Admin.update({ where: { id }, data });
  else await User.update({ where: { id }, data });
  setRefreshCookie(res, refreshToken, REFRESH_TOKEN_TTL_MS);
}

export const POST = async (req: Request, res: Response) => {
  const { email, password, role } = req.body ?? {};
  if (typeof email !== 'string' || !email || typeof password !== 'string' || !password) return res.status(400).json({ error: 'email and password are required' });
  if (role !== undefined && role !== 'admin' && role !== 'user') return res.status(400).json({ error: 'Invalid account role' });

  const admin = role === 'user' ? null : await Admin.findFirst({ where: { email } });
  if (admin) {
    const match = await bcrypt.compare(password, admin.password);
    if (match) {
      if (!admin.isActive) return res.status(403).json({ error: 'Account suspended' });
      await issueRefreshToken(res, 'admin', admin.id);
      await issueAccessCookie(res, { id: admin.id, role: 'admin', email: admin.email });
      return res.json({ message: 'Logged in as admin' });
    }
  }

  const user = role === 'admin' ? null : await User.findFirst({ where: { email } });
  if (!user) return res.status(401).json({ error: 'Invalid credentials' });
  const match = await bcrypt.compare(password, user.password);
  if (!match) return res.status(401).json({ error: 'Invalid credentials' });
  if (!user.isActive) return res.status(403).json({ error: 'Account suspended' });
  await issueRefreshToken(res, 'user', user.id);
  await issueAccessCookie(res, { id: user.id, role: 'user', email: user.email });
  res.json({ message: 'Logged in' });
};
