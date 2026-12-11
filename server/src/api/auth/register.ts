import type { Request, Response } from 'express';
import bcrypt from 'bcrypt';
import { accountDto } from '../../lib/dto.js';
import crypto from 'node:crypto';
import { enqueue } from 'express-file-cluster/tasks';
import { User } from '../../model/Identity.js';
import { identityRoute } from '../../lib/identity.js';
import type { RouteMeta } from 'express-file-cluster';
import { profileDetails } from '../../lib/onboarding.js';

export const meta: RouteMeta = {
  POST: {
    description: 'Register a new user account.',
    request: { body: { name: 'Jane Doe', email: 'jane@example.com', password: 'secret' } },
    response: { status: 201, body: { message: 'Account created successfully' } },
  },
};

export const POST = identityRoute(async (req: Request, res: Response) => {
  const { name, email, password } = req.body;
  if (typeof name !== 'string' || !name.trim() || typeof email !== 'string' || !email.trim() || typeof password !== 'string' || !password) {
    return res.status(400).json({ error: 'name, email and password are required' });
  }
  const details = profileDetails(req.body);
  const existing = await User.findFirst({ where: { email } });
  if (existing) return res.status(409).json({ error: 'Email already in use' });
  const hashed = await bcrypt.hash(password, 10);
  const verifyToken = crypto.randomBytes(32).toString('hex');
  const user = await User.create({ data: { name: name.trim(), email, password: hashed, verifyToken, ...details } });

  var appUrl = process.env.APP_URL || 'http://localhost:3000';
  await enqueue('SendEmail', {
    to: email,
    subject: 'Verify your email address',
    body: 'Welcome, ' + name + '! Verify your email: ' + appUrl + '/auth/verify-email?token=' + verifyToken,
  });

  const safe = accountDto(user);
  res.status(201).json({ message: 'Account created successfully', user: safe });
});
