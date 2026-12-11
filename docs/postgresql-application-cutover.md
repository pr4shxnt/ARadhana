# PostgreSQL Application Cutover & Verification Report

**Phase:** 03 — Application migration and consistent rewards (`APP-01`, `APP-02`, `APP-03`, `TXN-01`, `TXN-02`, `TXN-03`, `TXN-04`)  
**Date:** 2026-12-11  
**Framework:** `express-file-cluster` 0.12.1 (`defineTable` + `pg` + `drizzle-orm`, `autoSync: false`)  
**Queue Preserved:** Redis / BullMQ (`server/src/tasks/SendEmail.ts`) remains intact and unchanged.

---

## 1. Runtime Cutover & Zero-Mongoose Proof (`APP-01`, `APP-02`)

- `server/efc.config.ts` binds the production/test runtime exclusively to PostgreSQL (`DATABASE_URL`, `autoSync: false`, bounded connection pool: `max: 2`, `idleTimeoutMillis: 5000`, `connectionTimeoutMillis: 3000`).
- All 5 canonical `defineTable` schema modules live in `server/src/model/`:
  - `Identity.ts` (`User`, `Admin`, `Session`, `Role`)
  - `Content.ts` (`Place`, `Waypoint`, `Quiz`, `Question`, `Option`)
  - `Journey.ts` (`Progress`, `ProgressStep`, `Visit`, `QuizAttempt`)
  - `Rewards.ts` (`Wallet`, `Redemption`, `RewardEvent`)
  - `ImportState.ts` (`ImportManifest`, `LegacyMap`, `SourceArchive`, `MilestoneObservation`)
- All 10 legacy Mongoose `defineModel` files and `server/src/lib/arPoints.ts` have been removed.
- Static verification (`server/tests/pg-scripts.test.ts`) recursively scans every source file under `server/src/` and asserts **zero `mongoose` imports** and **zero `defineModel` calls**.
- End-to-end cutover verification (`server/tests/pg-cutover.test.ts`) boots the compiled `server/dist/` runtime with ONLY `DATABASE_URL` pointing to PostgreSQL (zero MongoDB URI or connection) and completes the full visitor + admin lifecycle over HTTP and WebSocket.

---

## 2. Opaque ID, Legacy-ID, Token & Input Validation Policy (`APP-01`)

| Boundary | Policy | Implementation |
|---|---|---|
| Public entity IDs | PostgreSQL UUIDs returned as opaque strings (`id`) in all REST/WS DTOs | `server/src/lib/dto.ts` |
| Legacy Mongo ObjectId inputs | Resolved via `legacymaps` table if an import mapping exists; otherwise rejected cleanly with `400` / `404` (never causing a `22P02` PostgreSQL syntax error) | `resolveEntityId()` in `server/src/lib/ids.ts` |
| Pre-cutover / malformed JWT subjects | Rejected with `401` by `assertAuthUuid` middleware on REST routes and during WS upgrade before DB queries run | `assertAuthUuid` in `server/src/lib/ids.ts`, `server/src/ws/pathfinder.ts` |
| Session & refresh revocation | `POST /auth/logout` revokes the `sessions` row; refresh tokens use conditional single-use rotation (`sessions` + `users`/`admins`), so logged-out or replayed refresh tokens return `401` | `server/src/api/auth/{login,refresh,logout}.ts` |
| Admin vs. user FK separation | `users` and `admins` are separate tables (`SEPARATE` ownership). User-FK tables (`progresses`, `visits`, `wallets`, `rewardevents`, `quizattempts`, `redemptions`) reference `users(id)` only; shared routes (`GET /user/points`, `GET /user-progress/summary`, `GET /user/dashboard`, `GET /visiting-places/:id/quiz`) return safe empty/admin views when `role === 'admin'` | `server/src/api/user/*`, `server/src/api/user-progress/*`, `server/src/lib/quiz.ts` |
| Coordinate & input bounds | Finite numeric bounds (`lat ∈ [-90, 90]`, `long ∈ [-180, 180]`, non-negative threshold/index) enforced in route parsers and PostgreSQL `CHECK` constraints | `server/src/lib/content.ts`, migrations `000200` & `000300` |

---

## 3. Client DTO Compatibility (`APP-01`, `TXN-03`)

- `placeDto`, `waypointDto`, `progressDto`, and `quizDto` preserve exact field names expected by the React/RTK Query client (`coordinates: { lat: string, long: string }`, `visiting_place_id`, `route_id`, `points_awarded`, `correct_count`, `locked`, `badge_earned`, `entries`).
- `POST /user/points/redeem` accepts `Idempotency-Key` HTTP header or `request_key` in the JSON body (generating a deterministic fallback if omitted by legacy callers). `client/src/store/api/arApi.ts` attaches a unique `Idempotency-Key` header and `request_key` body per redemption action while remaining backward-compatible with string `rewardId` arguments.

---

## 4. Atomic Business Operations & Ledger Integrity (`TXN-01`..`TXN-04`)

All multi-statement mutations execute inside a single checked-out `pg.PoolClient` transaction (`withPgTransaction` in `server/src/lib/pgTx.ts`) because `db.query()` in EFC 0.12.1 does not join `AsyncLocalStorage` transactions:

- **Checkpoint Visits (`TXN-01`, `server/src/lib/proximity.ts`):** Locks progress (`FOR UPDATE`), marks the next sequential `progresssteps` row visited, records a permanent `visits` row (`UNIQUE (user, waypoint)`), awards eligible `milestone` (`+10`), `side_quest` (`+25`), and `place_complete` (`+20`) `rewardevents` with unique `event_key`s, and atomically increments `wallets.total` and `places.visitor_count`. Verified under 10x concurrent requests, injected mid-transaction rollbacks (`after_visit`, `after_milestone_award`, `after_place_award`), and reset + WS re-walk once-ever preservation (`server/tests/pg-txn-visits.test.ts`).
- **Quiz Submissions (`TXN-02`, `server/src/lib/quiz.ts`):** Verifies place completion eligibility, inserts permanent `quizattempts` (`UNIQUE (user, quiz)`) with a frozen question/option snapshot, inserts one `rewardevents` row (`quiz:<quizId>`), and atomically credits `wallets.total`. Verified under 10x concurrent submits (1×`200`, 9×`409`) and injected rollback (`server/tests/pg-txn-quiz-redeem.test.ts`).
- **Idempotent Redemptions (`TXN-03`, `server/src/lib/rewards.ts`):** Locks wallet row (`FOR UPDATE`), inserts `redemptions` (`UNIQUE (user, request_key)`), performs a conditional balance debit (`UPDATE wallets SET total = total - $2 WHERE "user" = $1 AND total >= $2`), and records negative `rewardevents` (`redeem:<redemptionId>`). Retrying with the same key returns the existing result (`replayed: true`) with zero extra debit; reusing a key for a different reward returns `409`; concurrent distinct-key overspend races leave `total >= 0` with zero overdrafts (`server/tests/pg-txn-quiz-redeem.test.ts`).
- **Ledger Reconciliation (`TXN-04`, `reconcileAllWallets()`):** Verifies `wallets.total === COALESCE(SUM(rewardevents.points), 0)` across every user after concurrency, retries, resets, and rollbacks.

---

## 5. Bounded Relational Reporting & O(1) Query-Count Evidence (`APP-03`)

Measured via `pgPool().query` instrumentation in `server/tests/pg-reporting.test.ts` on real PostgreSQL 18:

| Endpoint / Helper | Small Fixture (2 users / 2 places / 1 trip) | Scaled Fixture (26 users / 10 places / 10 trips) | Enforced Bound |
|---|---:|---:|---|
| `GET /users/leaderboard` (`getLeaderboard`) | **1** SQL query | **1** SQL query (`entries.length === 20`) | `<= 1` query, `LIMIT 20`, never joins `wallets`/`rewardevents` |
| `GET /user-progress/summary` (`buildTripSummaries`) | **1** SQL query | **1** SQL query (`trips.length === 10`) | `<= 4` queries, `LIMIT 200`, permanent badges survive reset |
| `GET /admin/analytics?days=...` (`getAdminAnalytics`) | **5** SQL queries | **5** SQL queries | `<= 5` queries, `days` clamped to `[7, 365]`, places `LIMIT 200` |
| `GET /admin/dashboard` (`getAdminDashboardStats`) | **1** SQL query | **1** SQL query | `<= 1` query (`FILTER` single-pass) |
| `GET /user/dashboard` (`getUserDashboard`) | **1** SQL query | **1** SQL query | `<= 1` query, recent activity `LIMIT 10` |

---

## 6. Operational Scripts (`APP-02`)

All 6 scripts in `server/src/scripts/` now use `server/src/lib/seedRuntime.ts` (explicit `DATABASE_URL` requiring `postgres://` or `postgresql://`; bounded pool `max: 2`; zero `mongoose`):

| Script | Behavior |
|---|---|
| `seedAdmin.ts` (`npm --prefix server run seed:admin`) | Advisory-locked upsert; creates admin with `SEED_ADMIN_EMAIL`/`SEED_ADMIN_NAME`/`SEED_ADMIN_PASSWORD` (`>= 8` chars) if absent, preserves existing credentials unconditionally, never logs passwords or URLs |
| `seedOrchid.ts` (`npm --prefix server run seed:orchid`) | Non-destructive advisory-locked upsert of Orchid College tour (8 waypoints + 5-question quiz); preserves UUIDs, `visitor_count`, user progress, visits, attempts, and wallets |
| `seedPashupati.ts` (`npm --prefix server run seed:pashupati`) | Non-destructive advisory-locked upsert of Pashupatinath Temple tour (7 waypoints + 5-question quiz) |
| `seedQuiz.ts` (`npm --prefix server run seed:quiz`) | Non-destructive upsert of both sample tours and quizzes; refuses incompatible edits if historical `quizattempts` exist |
| `seedBadge.ts` (`npm --prefix server run seed:badge`) | Non-destructive badge URL update by `SEED_BADGE_PLACE_KEY` or earliest place |
| `fixPoints.ts` (`tsx src/scripts/fixPoints.ts`) | Read-only PostgreSQL reconciliation audit calling `reconcileAllWallets()`; prints JSON report and exits with code `1` on mismatch without fabricating reward rows or mutating balances |

---

## 7. Full Cutover Regression Verification (2026-12-11)

| Verification Command | Result | Scope |
|---|---|---|
| `server/node_modules/.bin/tsc --noEmit -p server/tsconfig.json` | **PASS** | Server strict TypeScript check |
| `npm --prefix server run build` (`efc build prod`) | **PASS** | Compiled `server/dist/` with zero Mongoose models |
| `npm --prefix server run test:pg` | **PASS (7 files, 30/30 tests)** | Real PostgreSQL 18 (`auth`, `content/WS`, `txn-visits`, `txn-quiz-redeem`, `reporting`, `scripts`, `cutover`) |
| `npm --prefix server run test:postgres` | **PASS (12 files, 44/44 tests)** | Phase 2 schema, constraints, migrations, seeds, synthetic import/reconcile/recovery |
| `node scripts/verify-baseline-inventory.mjs` | **PASS (`status: OK`)** | 75 tracked API methods, exhaustive inventory verification |
| `npm --prefix client run lint -- --max-warnings 0` | **PASS (0 errors, 0 warnings)** | Client ESLint |
| `npm --prefix client run test:lint` | **PASS** | Client test ESLint |
| `npm --prefix client run test:typecheck` | **PASS** | Client TypeScript project references |
| `npm --prefix client run build` | **PASS** | Client Vite production bundle |
| `npm --prefix client run test:baseline` | **PASS (25/25 tests, 25.6s)** | Playwright browser auth, profile, logger, and sensor lifecycle suite |
