# Phase 3 Implementation Patterns

## Established Local Analogs

- **EFC PostgreSQL models & migrations:** `server/postgres/src/model/{Identity,Content,Journey,Rewards,ImportState}.ts` and `server/postgres/src/migrations/20261210000{100,200,300}_*.ts` are the canonical PostgreSQL schema definitions. Do not duplicate or diverge from their columns, enums, or constraints.
- **Bounded pool & explicit config:** `server/postgres/efc.config.ts` (`autoSync: false`, bounded `databasePool`). Runtime `server/efc.config.ts` must keep explicit env wiring, bounded pool (`max`, `idleTimeoutMs`, `connectionTimeoutMs`, `preparedStatements`), and Redis/BullMQ untouched.
- **Guarded test fixtures:** `server/postgres/tests/helpers/target.ts` (`ownedFixture` random marked schemas in `ARADHANA_TEST_POSTGRES_URL`, no `.env` fallback, `finally` cleanup) + `server/tests/baseline.test.ts` (real HTTP/WS server boot on ephemeral port `0`).
- **Repeatable non-destructive seeds:** `server/postgres/src/lib/seedContent.ts` (`upsertSeedContent` with `pg_advisory_xact_lock`) and `server/postgres/src/seeds/admin.ts` (`seedAdminAccount`).
- **Centralized auth cookies & validation:** `server/src/lib/authCookies.ts` and `server/postgres/src/import/convert.ts` (`parseCoordinate` whole-string decimal validation).

## New Phase 3 Module Boundaries

| Module | Responsibility | Transaction / Locking Rule |
|---|---|---|
| `server/src/lib/ids.ts` | `isUuid`, `isLegacyObjectId`, `resolveEntityId(entity, rawId)` via `legacymaps`, `assertAuthUuid(req)` | Never pass unvalidated strings to UUID columns; reject non-UUID JWT subjects with `401`. |
| `server/src/lib/dto.ts` | Pure mappers from EFC `defineTable` records to legacy-compatible REST/WS JSON DTOs | Preserves string coordinates on Place/Route DTOs and `route_progress` array shape. |
| `server/src/lib/pgTx.ts` | Helper executing parameterized SQL inside a single `pg` PoolClient transaction (or EFC `transaction()`) with explicit rollback & optional test failure-injection hook | **Critical:** Never mix `db.query()` (separate pool connection) with EFC `transaction()` — either use pure `defineTable` inside `transaction()`, or pass the SAME `PoolClient` across every SQL statement of an atomic business operation! |
| `server/src/lib/rewards.ts` | `getOrCreateWallet`, `getWalletWithHistory`, `redeemRewardAtomic`, `reconcileUserWallet`, `reconcileAllWallets` | Conditional `UPDATE wallets SET total = total - $cost WHERE "user" = $1 AND total >= $cost RETURNING total` + unique `(user, request_key)` idempotency in one `PoolClient` transaction. |
| `server/src/lib/proximity.ts` | `seedUserProgress`, `evaluateProximity`, `confirmVisit` | Single `PoolClient` transaction locking `progresses` `FOR UPDATE`, conditional `progresssteps` update, `ON CONFLICT DO NOTHING` on `visits` & `rewardevents`, atomic wallet/visitor_count increments. |
| `server/src/lib/quiz.ts` | `getPlaceQuiz`, `savePlaceQuiz`, `submitQuizAttemptAtomic` | Single `PoolClient` transaction: validate 5 in-bounds integer answers → `INSERT INTO quizattempts` (with immutable `snapshot`) → `INSERT INTO rewardevents` → `UPDATE wallets SET total = total + $pts`. |
| `server/src/lib/reporting.ts` | `getLeaderboard`, `getAdminAnalytics`, `buildTripSummaries` | Bounded SQL aggregates (`GROUP BY`, `FILTER`, `LIMIT`); zero full-table scans or N+1 loops. |

## Explicit Anti-Patterns to Prevent

1. **Do NOT mix `db.query(...)` with EFC `transaction(...)`:** EFC's `db` proxy routes to the `pg.Pool`, which checks out a separate connection outside Drizzle's `AsyncLocalStorage` transaction! Any atomic operation requiring `FOR UPDATE`, `ON CONFLICT ... RETURNING`, or conditional `UPDATE ... WHERE total >= $cost` MUST run all of its statements on a single dedicated `PoolClient` (`BEGIN` ... `COMMIT` / `ROLLBACK`)!
2. **Do NOT use `as any` or `WithId<T>` hacks:** Use inferred `InferRecord<typeof Model>` types from `defineTable`.
3. **Do NOT swallow PostgreSQL error codes (`22P02`, `23505`, `23503`, `23514`):** Map constraint violations explicitly to `400` / `404` / `409` JSON responses.
4. **Do NOT fabricate compensating points in operational scripts:** `fixPoints` becomes a read-only/auditable ledger reconciliation verifier (`reconcileLedger`), never mutating balances without durable event proof.
