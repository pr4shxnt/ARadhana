import crypto from 'node:crypto';
import { pgPool, withPgTransaction } from './pgTx.js';

export const QUIZ_POINTS_BY_CORRECT = [0, 10, 20, 25, 30, 35] as const;
export const SIDE_QUEST_POINTS = 25;
export const MILESTONE_POINTS = 10;
export const PLACE_COMPLETE_POINTS = 20;

export interface Reward {
  id: string;
  name: string;
  description: string;
  cost: number;
}

export const REWARDS: Reward[] = [
  { id: 'canteen-tea', name: 'Canteen tea voucher', description: 'A free cup of tea at the campus canteen.', cost: 30 },
  { id: 'sticker-pack', name: 'Orchid sticker pack', description: 'Limited-edition Orchid campus stickers.', cost: 60 },
  { id: 'table-tennis', name: 'Table tennis session', description: '30 minutes at the table tennis table.', cost: 90 },
  { id: 'orchid-tee', name: 'Orchid T-shirt', description: 'An official Orchid College tee.', cost: 250 },
];

export interface PointsEntryDto {
  source: 'quiz' | 'side_quest' | 'milestone' | 'place_complete' | 'redeem';
  ref_id: string;
  label: string;
  points: number;
  earned_at: string;
}

export async function getWalletWithHistory(userId: string): Promise<{
  total: number;
  entries: PointsEntryDto[];
  rewards: Reward[];
}> {
  await pgPool().query(
    `INSERT INTO wallets ("user", total, "createdAt", "updatedAt")
     VALUES ($1, 0, now(), now())
     ON CONFLICT ("user") DO NOTHING`,
    [userId],
  );

  const [walletRes, eventsRes] = await Promise.all([
    pgPool().query<{ total: number }>(`SELECT total FROM wallets WHERE "user" = $1`, [userId]),
    pgPool().query<{
      kind: PointsEntryDto['source'];
      label: string;
      points: number;
      earned_at: Date | string;
      event_key: string;
      visit_waypoint: string | null;
      attempt_quiz: string | null;
      place: string | null;
      redemption_key: string | null;
    }>(
      `SELECT e.kind, e.label, e.points, e.earned_at, e.event_key,
              v.waypoint AS visit_waypoint,
              a.quiz AS attempt_quiz,
              e.place,
              r.request_key AS redemption_key
       FROM rewardevents e
       LEFT JOIN visits v ON v.id = e.visit
       LEFT JOIN quizattempts a ON a.id = e.attempt
       LEFT JOIN redemptions r ON r.id = e.redemption
       WHERE e."user" = $1
       ORDER BY e.earned_at DESC, e."createdAt" DESC, e.id DESC
       LIMIT 500`,
      [userId],
    ),
  ]);

  const entries: PointsEntryDto[] = eventsRes.rows.map((row) => {
    const refId =
      row.kind === 'milestone' || row.kind === 'side_quest'
        ? row.visit_waypoint ?? row.event_key
        : row.kind === 'quiz'
          ? row.attempt_quiz ?? row.event_key
          : row.kind === 'place_complete'
            ? row.place ?? row.event_key
            : row.redemption_key ?? row.event_key;
    return {
      source: row.kind,
      ref_id: refId,
      label: row.label,
      points: Number(row.points),
      earned_at: row.earned_at instanceof Date ? row.earned_at.toISOString() : new Date(row.earned_at).toISOString(),
    };
  });

  return {
    total: Number(walletRes.rows[0]?.total ?? 0),
    entries,
    rewards: REWARDS,
  };
}

export type RedeemResult =
  | { ok: true; message: string; total: number; request_key: string; replayed: boolean }
  | { ok: false; status: 400 | 404 | 409; error: string };

export async function redeemRewardAtomic(
  params: {
    userId: string;
    rewardId: string;
    requestKey?: string;
  },
  options: { failAt?: string } = {},
): Promise<RedeemResult> {
  const reward = REWARDS.find((r) => r.id === params.rewardId);
  if (!reward) return { ok: false, status: 404, error: 'Unknown reward.' };

  const requestKey =
    typeof params.requestKey === 'string' && params.requestKey.trim().length > 0
      ? params.requestKey.trim().slice(0, 128)
      : crypto.randomUUID();

  return withPgTransaction<RedeemResult>(async (client, checkpoint) => {
    await client.query(
      `INSERT INTO wallets ("user", total, "createdAt", "updatedAt")
       VALUES ($1, 0, now(), now())
       ON CONFLICT ("user") DO NOTHING`,
      [params.userId],
    );

    // Serialize competing same-user redemptions & retries on the wallet row so
    // an idempotent retry always sees the committed redemption and concurrent
    // distinct-key requests cannot overspend.
    const walletRow = (
      await client.query<{ total: number }>(
        `SELECT total FROM wallets WHERE "user" = $1 FOR UPDATE`,
        [params.userId],
      )
    ).rows[0]!;

    const inserted = (
      await client.query<{ id: string }>(
        `INSERT INTO redemptions ("user", request_key, catalog_id, label, cost, redeemed_at, "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, now(), now(), now())
         ON CONFLICT ("user", request_key) DO NOTHING
         RETURNING id`,
        [params.userId, requestKey, reward.id, `Redeemed ${reward.name}`, reward.cost],
      )
    ).rows[0];

    if (!inserted) {
      const existing = (
        await client.query<{ catalog_id: string; label: string }>(
          `SELECT catalog_id, label FROM redemptions WHERE "user" = $1 AND request_key = $2`,
          [params.userId, requestKey],
        )
      ).rows[0]!;
      if (existing.catalog_id !== reward.id) {
        return {
          ok: false,
          status: 409,
          error: 'Idempotency key was already used for a different reward.',
        };
      }
      return {
        ok: true,
        message: existing.label,
        total: Number(walletRow.total),
        request_key: requestKey,
        replayed: true,
      };
    }
    checkpoint('after_redemption');

    // Conditional balance deduction — PostgreSQL enforces total >= cost atomically.
    const debited = await client.query<{ total: number }>(
      `UPDATE wallets SET total = total - $2, "updatedAt" = now()
       WHERE "user" = $1 AND total >= $2
       RETURNING total`,
      [params.userId, reward.cost],
    );

    if (debited.rowCount !== 1) {
      // Remove the provisional redemption row (or roll back cleanly) so failed
      // insufficient-funds attempts never burn the idempotency key or leave an orphan row.
      await client.query(`DELETE FROM redemptions WHERE id = $1`, [inserted.id]);
      return {
        ok: false,
        status: 400,
        error: `Not enough AR points — you need ${reward.cost} but have ${Number(walletRow.total)}.`,
      };
    }
    checkpoint('after_debit');

    await client.query(
      `INSERT INTO rewardevents ("user", event_key, kind, redemption, label, points, earned_at, "createdAt", "updatedAt")
       VALUES ($1, $2, 'redeem', $3, $4, $5, now(), now(), now())`,
      [params.userId, `redeem:${requestKey}`, inserted.id, `Redeemed ${reward.name}`, -reward.cost],
    );
    checkpoint('after_event');

    return {
      ok: true,
      message: `Redeemed ${reward.name}`,
      total: Number(debited.rows[0]!.total),
      request_key: requestKey,
      replayed: false,
    };
  }, options);
}

export interface WalletReconciliationRow {
  userId: string;
  walletTotal: number;
  ledgerSum: number;
  consistent: boolean;
}

export async function reconcileAllWallets(): Promise<{
  ok: boolean;
  checked: number;
  mismatches: WalletReconciliationRow[];
}> {
  const { rows } = await pgPool().query<{
    user_id: string;
    wallet_total: number;
    ledger_sum: number;
  }>(
    `SELECT w."user" AS user_id,
            w.total::int AS wallet_total,
            COALESCE(SUM(e.points), 0)::int AS ledger_sum
     FROM wallets w
     LEFT JOIN rewardevents e ON e."user" = w."user"
     GROUP BY w."user", w.total
     ORDER BY w."user" ASC`,
  );

  const mismatches: WalletReconciliationRow[] = [];
  for (const r of rows) {
    const walletTotal = Number(r.wallet_total);
    const ledgerSum = Number(r.ledger_sum);
    if (walletTotal !== ledgerSum) {
      mismatches.push({ userId: r.user_id, walletTotal, ledgerSum, consistent: false });
    }
  }
  return { ok: mismatches.length === 0, checked: rows.length, mismatches };
}
