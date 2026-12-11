import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withScriptPool } from '../lib/seedRuntime.js';
import { reconcileAllWallets, type WalletReconciliationRow } from '../lib/rewards.js';

export interface WalletAuditReport {
  ok: boolean;
  checkedWallets: number;
  mismatches: WalletReconciliationRow[];
}

/**
 * Non-destructive PostgreSQL wallet-to-ledger reconciliation audit.
 * Reports every wallet whose `total` differs from `SUM(rewardevents.points)` and never
 * fabricates reward events or mutates balances.
 */
export async function runAuditPoints(
  env: Record<string, string | undefined> = process.env,
): Promise<WalletAuditReport> {
  return withScriptPool(async () => {
    const result = await reconcileAllWallets();
    return {
      ok: result.ok,
      checkedWallets: result.checked,
      mismatches: result.mismatches,
    };
  }, env);
}

const isEntrypoint =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]!) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  if (!process.env.DATABASE_URL && process.env.NODE_ENV !== 'test' && !process.env.VITEST) {
    process.loadEnvFile?.();
  }
  runAuditPoints(process.env)
    .then((report) => {
      console.log(JSON.stringify(report, null, 2));
      if (!report.ok) {
        process.exitCode = 1;
      }
    })
    .catch((err) => {
      console.error('[audit:points] Failed:', err instanceof Error ? err.message : err);
      process.exitCode = 1;
    });
}
