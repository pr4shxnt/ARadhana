import { requireAuth } from 'express-file-cluster/auth';
import type { Request, Response } from 'express';
import { once } from 'node:events';
import { User } from '../../../model/Identity.js';
import { assertAuthUuid } from '../../../lib/ids.js';
import type { RouteMeta } from 'express-file-cluster';

export const meta: RouteMeta = {
  GET: {
    description: 'Export all users as a CSV download (admin only).',
      response: { status: 200, body: 'id,name,email,role,createdAt\n' },
  },
};

export const middlewares = [requireAuth('admin'), assertAuthUuid];

function csv(value: unknown) {
  let text = String(value ?? '');
  if (/^[=+@-]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}
export const GET = async (_req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="users.csv"');
  res.write('id,name,email,role,createdAt\n');
  let cursor: string | undefined;
  while (!res.destroyed) {
    const users = await User.findMany({ where: cursor ? { id: { gt: cursor } } : {}, orderBy: { id: 'asc' }, take: 100 });
    for (const user of users) {
      if (!res.write([user.id, user.name, user.email, user.role, user.createdAt].map(csv).join(',') + '\n')) await once(res, 'drain');
    }
    if (users.length < 100) break;
    cursor = users.at(-1)!.id;
  }
  res.end();
};
