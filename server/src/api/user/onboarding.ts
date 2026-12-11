import type { Request, Response } from 'express';
import { requireAuth } from 'express-file-cluster/auth';
import type { RouteMeta } from 'express-file-cluster';
import { assertAuthUuid, authIdentity } from '../../lib/ids.js';
import { identityRoute, requiredString } from '../../lib/identity.js';
import { profileDetails } from '../../lib/onboarding.js';
import { pgPool } from '../../lib/pgTx.js';
import { accountDto } from '../../lib/dto.js';
import type { User } from '../../model/Identity.js';

export const meta: RouteMeta = { POST: { description: 'Complete the signed-in user profile with a unique username and private international phone number.' } };
export const middlewares = [requireAuth('user'), assertAuthUuid];
export const POST = identityRoute(async (req: Request, res: Response) => {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => !['name', 'username', 'phone'].includes(key))) {
    return res.status(400).json({ error: 'Only name, username and phone may be submitted' });
  }
  const name = requiredString(body.name, 'name').trim();
  const details = profileDetails(body, true);
  const { rows } = await pgPool().query<User>(`UPDATE users SET name=$1, username=$2, phone=$3,
    "onboardingCompletedAt"=COALESCE("onboardingCompletedAt", CURRENT_TIMESTAMP), "updatedAt"=CURRENT_TIMESTAMP
    WHERE id=$4 AND "isActive"=true RETURNING *`, [name, details.username, details.phone, authIdentity(req).id]);
  if (!rows[0]) return res.status(401).json({ error: 'Please sign in again' });
  res.json({ message: 'Profile complete', user: accountDto(rows[0]) });
});
