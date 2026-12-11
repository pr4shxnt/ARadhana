import type { Request, Response } from 'express';
import crypto from 'node:crypto';
import { issueAccessCookie, setRefreshCookie } from '../../lib/authCookies.js';
import { User } from '../../model/Identity.js';
import { Admin } from '../../model/Identity.js';
import type { RouteMeta } from 'express-file-cluster';

export const meta: RouteMeta = {
  POST: {
    description: 'Refresh the JWT using the refresh-token cookie and issue a new access token.',
      response: { status: 200, body: { message: 'Token refreshed' } },
  },
};

const REFRESH_TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days

export const POST = async (req: Request, res: Response) => {
  const token = req.cookies?.['efc_refresh_token'] || req.body?.refreshToken;
  if (typeof token !== 'string' || !token) return res.status(401).json({ error: 'Refresh token required' });

  const user = await User.findFirst({ where: { refreshToken: token } });
  const admin = user ? null : await Admin.findFirst({ where: { refreshToken: token } });
  const account = user || admin;

  if (!account || !account.isActive || !account.refreshTokenExpiry || new Date(account.refreshTokenExpiry) <= new Date()) {
    return res.status(401).json({ error: 'Invalid or expired refresh token' });
  }

  const newRefreshToken = crypto.randomBytes(40).toString('hex');
  const refreshTokenExpiry = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);
  const claimArgs = { where: { id: account.id, refreshToken: token, isActive: true, refreshTokenExpiry: { gt: new Date() } }, data: { refreshToken: newRefreshToken, refreshTokenExpiry } };
  const claimed = user ? await User.updateMany(claimArgs) : await Admin.updateMany(claimArgs);
  if (claimed.count !== 1) return res.status(401).json({ error: 'Invalid or expired refresh token' });

  setRefreshCookie(res, newRefreshToken, REFRESH_TOKEN_TTL_MS);

  await issueAccessCookie(res, { id: account.id, role: user ? 'user' : 'admin', email: account.email });
  res.json({ message: 'Token refreshed' });
};
