import { requireAuth } from 'express-file-cluster/auth';
import type { Request, Response } from 'express';
import bcrypt from 'bcrypt';
import { User, Admin } from '../../model/Identity.js';
import { assertAuthUuid, authIdentity } from '../../lib/ids.js';
import { identityRoute, requiredString, accountByRole } from '../../lib/identity.js';
import { accountDto } from '../../lib/dto.js';
import { pgPool } from '../../lib/pgTx.js';
import { clearAuthCookies } from '../../lib/authCookies.js';
import type { RouteMeta } from 'express-file-cluster';

export const meta: RouteMeta = {
  GET: {
    description: 'Download a personal data export for the authenticated user.',
      response: { status: 200, body: { data: { user: { id: '1', role: 'user', email: 'user@example.com' }, exportedAt: '2026-01-01T00:00:00.000Z' } } },
  },
  DELETE: {
    description: 'Schedule the authenticated account for deletion (requires password confirmation).',
      request: { body: { password: 'current' } },
      response: { status: 200, body: { message: 'Account scheduled for deletion' } },
  },
};

export const middlewares = [requireAuth('user', 'admin'), assertAuthUuid];

export const GET = identityRoute(async (req, res) => {
  const { id, role } = authIdentity(req);
  const account = await accountByRole(role, id);
  if (!account) return res.status(404).json({ error: 'User not found' });
  const data = role === 'user' ? (await pgPool().query(`SELECT
    (SELECT coalesce(jsonb_agg(to_jsonb(p)), '[]'::jsonb) FROM progresses p WHERE p.user=$1) AS progresses,
    (SELECT coalesce(jsonb_agg(to_jsonb(v)), '[]'::jsonb) FROM visits v WHERE v.user=$1) AS visits,
    (SELECT coalesce(jsonb_agg(to_jsonb(a)), '[]'::jsonb) FROM quizattempts a WHERE a.user=$1) AS attempts,
    (SELECT coalesce(jsonb_agg(to_jsonb(w)), '[]'::jsonb) FROM wallets w WHERE w.user=$1) AS wallets,
    (SELECT coalesce(jsonb_agg(to_jsonb(e)), '[]'::jsonb) FROM rewardevents e WHERE e.user=$1) AS rewards,
    (SELECT coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) FROM redemptions r WHERE r.user=$1) AS redemptions`, [id])).rows[0] : {};
  res.json({ data: { user: accountDto(account), ...data, exportedAt: new Date().toISOString() } });
});
export const DELETE = identityRoute(async (req, res) => {
  const { id, role } = authIdentity(req);
  const password = requiredString(req.body?.password, 'password confirmation');
  const account = await accountByRole(role, id);
  if (!account || !await bcrypt.compare(password, account.password)) return res.status(401).json({ error: 'Invalid credentials' });
  if (role === 'admin') await Admin.delete({ where: { id } });
  else await User.delete({ where: { id } });
  clearAuthCookies(res);
  res.json({ message: 'Account scheduled for deletion' });
});
