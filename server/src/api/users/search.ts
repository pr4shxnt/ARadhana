import { requireAuth } from 'express-file-cluster/auth';
import type { Request, Response } from 'express';
import { User } from '../../model/Identity.js';
import { assertAuthUuid } from '../../lib/ids.js';

import { pgPool } from '../../lib/pgTx.js';
import type { RouteMeta } from 'express-file-cluster';

export const meta: RouteMeta = {
  GET: {
    description: 'Search members by name or email. Returns public profile cards (any signed-in user).',
    request: { query: { q: 'prashant' } },
    response: { status: 200, body: { users: [{ id: '64f0...', name: 'Prashant', avatar: null, milestone_count: 2, joined: '2026-07-01T00:00:00.000Z' }] } },
  },
};

export const middlewares = [requireAuth('user', 'admin'), assertAuthUuid];

const MAX_RESULTS = 20;

export const GET = async (req: Request, res: Response) => {
  if (typeof req.query.q !== 'string' || req.query.q.trim().length < 2 || req.query.q.length > 200) return res.status(400).json({ error: 'Query must be at least 2 characters.' });
  const q = req.query.q.trim();
  const all = await User.findMany({ where: { isActive: true, OR: [{ name: { contains: q, mode: 'insensitive' } }, { email: { contains: q, mode: 'insensitive' } }] }, take: MAX_RESULTS, orderBy: { id: 'asc' } });
  const counts = await pgPool().query<{ user: string; count: number }>(`SELECT "user", count(*)::int AS count FROM (
    SELECT v."user" FROM visits v JOIN waypoints w ON w.id=v.waypoint WHERE v."user"=ANY($1::uuid[]) AND w.type='milestone'
    UNION ALL SELECT "user" FROM milestoneobservations WHERE "user"=ANY($1::uuid[])
  ) m GROUP BY "user"`, [all.map(user => user.id)]);
  const byId = new Map(counts.rows.map(row => [row.user, row.count]));
  res.json({ users: all.map(user => ({ id: user.id, name: user.name, avatar: user.avatar ?? null, milestone_count: byId.get(user.id) ?? 0, joined: user.createdAt ?? null })) });
};
