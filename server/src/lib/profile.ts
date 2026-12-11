import { pgPool } from './pgTx.js';
import { accountDto } from './dto.js';
import type { User, Admin } from '../model/Identity.js';

export async function milestoneHistory(userId: string) {
  const { rows } = await pgPool().query<{ name: string; earned_at: string }>(`SELECT w.name, v.visited_at::text AS earned_at
    FROM visits v JOIN waypoints w ON w.id=v.waypoint WHERE v."user"=$1 AND v.waypoint_type='milestone'
    UNION ALL SELECT name, earned_at FROM milestoneobservations WHERE "user"=$1
    ORDER BY earned_at DESC LIMIT 200`, [userId]);
  return rows;
}
export async function accountProfileDto(account: User | Admin) {
  return { ...accountDto(account), ...('isVerified' in account ? { milestones: await milestoneHistory(account.id) } : {}) };
}
