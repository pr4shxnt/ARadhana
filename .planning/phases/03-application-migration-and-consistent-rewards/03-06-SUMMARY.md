---
phase: 03-application-migration-and-consistent-rewards
plan: "06"
subsystem: operational-scripts-and-cutover
tags: [postgresql, scripts, zero-mongoose, cutover, end-to-end, regression-gate]
requires:
  - phase: 03-05
    provides: Bounded relational reporting endpoints and O(1) query-count verification
provides:
  - PostgreSQL-native operational scripts (`seedAdmin`, `seedOrchid`, `seedPashupati`, `seedQuiz`, `seedBadge`, `fixPoints`) backed by advisory-locked non-destructive upserts and read-only wallet reconciliation
  - Complete removal of all 10 legacy Mongoose `defineModel` files and `server/src/lib/arPoints.ts` with static proof of zero `mongoose` imports in `server/src/`
  - End-to-end PostgreSQL cutover suite (`server/tests/pg-cutover.test.ts`) running the compiled server with zero MongoDB dependency
  - Cutover documentation and full regression evidence (`docs/postgresql-application-cutover.md`)
affects: [04-01, 06-01, 06-03]
tech-stack:
  added: []
  patterns:
    - Explicit PostgreSQL-only `DATABASE_URL` validation (`postgres://`/`postgresql://`) in all operational scripts
    - Non-destructive advisory-locked content/admin upserts preserving user activity and credentials across repeated executions
    - Read-only ledger reconciliation audit (`fixPoints.ts`) exiting non-zero on drift without fabricating reward events
key-files:
  created:
    - server/src/lib/seedRuntime.ts
    - server/tests/pg-scripts.test.ts
    - server/tests/pg-cutover.test.ts
    - docs/postgresql-application-cutover.md
  modified:
    - server/src/scripts/seedAdmin.ts
    - server/src/scripts/seedOrchid.ts
    - server/src/scripts/seedPashupati.ts
    - server/src/scripts/seedQuiz.ts
    - server/src/scripts/seedBadge.ts
    - server/src/scripts/fixPoints.ts
    - server/tests/helpers/pgHttp.ts
  deleted:
    - server/src/lib/arPoints.ts
    - server/src/model/Admin.ts
    - server/src/model/ArPoints.ts
    - server/src/model/Quiz.ts
    - server/src/model/QuizAttempt.ts
    - server/src/model/Role.ts
    - server/src/model/Session.ts
    - server/src/model/User.ts
    - server/src/model/UserProgress.ts
    - server/src/model/VisitingPlace.ts
    - server/src/model/VisitingRoutes.ts
key-decisions:
  - "Promoted non-destructive PostgreSQL seed runtime into `server/src/lib/seedRuntime.ts` so `efc build prod` remains self-contained without cross-importing `server/postgres/`."
  - "Converted `fixPoints.ts` from a mutating Mongoose backfill into a strictly read-only PostgreSQL ledger audit calling `reconcileAllWallets()` and returning exit code 1 on any mismatch."
  - "Kept `server/src/tasks/SendEmail.ts` (Redis/BullMQ) intact per milestone constraints."
patterns-established:
  - "Static zero-mongoose check + Mongo-free end-to-end runtime cutover test (`pg-scripts.test.ts` + `pg-cutover.test.ts`)."
requirements-completed: [APP-01, APP-02, APP-03, TXN-01, TXN-02, TXN-03, TXN-04]
duration: ~15m
completed: 2026-12-11
---

# Phase 03 Plan 06: Operational Scripts Port, Zero-Mongoose Proof & Cutover Gate Summary

**Ported all 6 operational scripts to non-destructive PostgreSQL APIs, removed all legacy Mongoose models, proved zero `mongoose` imports across `server/src/`, and passed the complete Phase 3 server + Playwright browser cutover gate.**

## Performance

- **Tasks:** 2/2 (`03-06-01`, `03-06-02`)
- **Files created/modified/deleted:** 4 created, 7 modified, 11 deleted

## Accomplishments

- Implemented [server/src/lib/seedRuntime.ts](server/src/lib/seedRuntime.ts) and ported all 6 scripts under `server/src/scripts/` (`seedAdmin`, `seedOrchid`, `seedPashupati`, `seedQuiz`, `seedBadge`, `fixPoints`) to explicit PostgreSQL `DATABASE_URL` with bounded pools (`max: 2`), advisory locks, non-destructive upserts, and zero credential/URL logging.
- Rewrote [server/src/scripts/fixPoints.ts](server/src/scripts/fixPoints.ts) as a non-destructive reconciliation audit calling `reconcileAllWallets()` and exiting `1` on mismatch without fabricating reward entries.
- Removed all 10 legacy Mongoose `defineModel` files and `server/src/lib/arPoints.ts`.
- Added [server/tests/pg-scripts.test.ts](server/tests/pg-scripts.test.ts) (2/2 passed: static zero-mongoose scan across `server/src/`, repeatable seed preservation, tampered-ledger CLI exit-1 audit proof) and [server/tests/pg-cutover.test.ts](server/tests/pg-cutover.test.ts) (1/1 passed: full register → content → WS pathfinder → quiz → idempotent redeem + retry → reset + re-walk once-ever → leaderboard/analytics/summary → logout revocation on compiled server with zero MongoDB).
- Documented the complete cutover contract and regression evidence in [docs/postgresql-application-cutover.md](docs/postgresql-application-cutover.md).

## Full Regression Gate Verification

- `server/node_modules/.bin/tsc --noEmit -p server/tsconfig.json`: **PASS**
- `npm --prefix server run build` (`efc build prod`): **PASS**
- `npm --prefix server run test:pg`: **7/7 files, 30/30 tests PASS**
- `npm --prefix server run test:postgres`: **12/12 files, 44/44 tests PASS**
- `node scripts/verify-baseline-inventory.mjs`: **PASS (`status: OK`, 75 tracked API methods)**
- `npm --prefix client run lint -- --max-warnings 0`, `test:lint`, `test:typecheck`, `build`: **ALL PASS**
- `npm --prefix client run test:baseline` (Playwright): **25/25 tests PASS (25.6s)**

## Task Commits

- `eea3a43` — `feat(03-06): port operational scripts to PostgreSQL, remove Mongoose models, and prove cutover`

## Next Phase Readiness

- Phase 3 is **100% complete** (`6/6` plans, `APP-01..03` & `TXN-01..04` verified on real PostgreSQL 18).
- Ready to execute **Phase 4 (`04-shared-gps-pipeline-and-stable-arrival`)**, starting with `04-01-PLAN.md`.
