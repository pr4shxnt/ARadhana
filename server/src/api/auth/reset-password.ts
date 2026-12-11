import type { Request, Response } from 'express';
import bcrypt from 'bcrypt';
import { User } from '../../model/Identity.js';
import { Admin } from '../../model/Identity.js';
import type { RouteMeta } from 'express-file-cluster';

export const meta: RouteMeta = {
  POST: {
    description: 'Reset password using a valid reset token.',
      request: { body: { token: 'reset-token', password: 'newpassword' } },
      response: { status: 200, body: { message: 'Password reset successfully' } },
  },
};

export const POST = async (req: Request, res: Response) => {
  const { token, password } = req.body;
  if (typeof token !== 'string' || !token || typeof password !== 'string' || !password) return res.status(400).json({ error: 'token and password are required' });

  const user = await User.findFirst({ where: { resetToken: token } });
  const admin = user ? null : await Admin.findFirst({ where: { resetToken: token } });
  const account = user || admin;

  if (!account || !account.resetTokenExpiry || new Date(account.resetTokenExpiry) < new Date()) {
    return res.status(400).json({ error: 'Invalid or expired reset token' });
  }

  const hashed = await bcrypt.hash(password, 10);
  const where = { id: account.id, resetToken: token, resetTokenExpiry: { gt: new Date() } };
  const data = { password: hashed, resetToken: null, resetTokenExpiry: null, refreshToken: null, refreshTokenExpiry: null };
  const claimed = user ? await User.updateMany({ where, data }) : await Admin.updateMany({ where, data });
  if (claimed.count !== 1) return res.status(400).json({ error: 'Invalid or expired reset token' });

  res.json({ message: 'Password reset successfully' });
};
