import { requireAuth } from 'express-file-cluster/auth';
import type { Request, Response } from 'express';
import { User, Admin } from '../../model/Identity.js';
import { assertAuthUuid, authIdentity } from '../../lib/ids.js';
import { accountProfileDto } from '../../lib/profile.js';
import { identityRoute } from '../../lib/identity.js';
import type { RouteMeta } from 'express-file-cluster';
import { profileDetails } from '../../lib/onboarding.js';

export const meta: RouteMeta = {
  GET: {
    description: "Fetch the authenticated user's profile.",
    response: { status: 200, body: { user: { id: '1', role: 'user', email: 'user@example.com' } } },
  },
  PUT: {
    description: "Update the authenticated user's profile, username, private international phone and avatar image URL (pass avatar: null to remove it).",
    request: { body: { name: 'Jane Doe', email: 'jane@example.com', avatar: 'https://raw.githubusercontent.com/Ashwinvalento/cartoon-avatar/master/lib/images/female/12.png' } },
    response: { status: 200, body: { message: 'Profile updated', user: { id: '1', role: 'user', email: 'jane@example.com' } } },
  },
};

export const middlewares = [requireAuth('user', 'admin'), assertAuthUuid];

export const GET = identityRoute(async (req: Request, res: Response) => {
  const { id, role } = authIdentity(req);
  const user = role === 'admin' ? await Admin.findUnique({ where: { id } }) : await User.findUnique({ where: { id } });
  if (!user) return res.status(404).json({ error: 'User not found' });
  const safe = await accountProfileDto(user);
  res.json({ user: safe });
});

export const PUT = identityRoute(async (req: Request, res: Response) => {
  const { id, role } = authIdentity(req);
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body) || Object.keys(req.body).some(key => !['name', 'email', 'avatar', 'username', 'phone'].includes(key))) {
    return res.status(400).json({ error: 'Only editable profile fields may be submitted' });
  }
  const { name, email, avatar } = req.body;
  if (avatar !== undefined && avatar !== null && typeof avatar !== 'string') {
    return res.status(400).json({ error: 'avatar must be a URL string or null' });
  }
  // null clears the avatar; undefined leaves it untouched.
  if ((name !== undefined && (typeof name !== 'string' || !name.trim())) || (email !== undefined && (typeof email !== 'string' || !email.trim()))) return res.status(400).json({ error: 'name and email must be nonempty strings' });
  const details = role === 'user' ? profileDetails(req.body) : {};
  const data = { ...(name !== undefined ? { name: name.trim() } : {}), ...(email !== undefined ? { email } : {}), ...(avatar !== undefined && role === 'user' ? { avatar: avatar === null ? '' : avatar } : {}), ...details };
  const updated = role === 'admin' ? await Admin.update({ where: { id }, data }) : await User.update({ where: { id }, data });
  if (!updated) return res.status(404).json({ error: 'User not found' });
  const safe = await accountProfileDto(updated);
  res.json({ message: 'Profile updated', user: safe });
});
