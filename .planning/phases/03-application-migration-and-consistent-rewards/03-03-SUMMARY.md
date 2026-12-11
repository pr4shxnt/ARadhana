---
phase: 03-application-migration-and-consistent-rewards
plan: "03"
subsystem: transactional-visits-rewards
tags: [postgresql, transactions, concurrency, rollback, visits, rewards, vitest]
status: complete
requires:
  - phase: 03-application-migration-and-consistent-rewards
    provides: Migrated PostgreSQL content, progress, proximity, and WebSocket runtime from Plan 03-02
provides:
  - Relational wallet, ledger history, conditional redemption, and wallet-to-ledger reconciliation module (`server/src/lib/rewards.ts`)
  - PostgreSQL-backed `GET /user/points` endpoint with compatible client DTO and safe admin response
  - Real PostgreSQL concurrency (10x parallel confirmVisit), injected mid-tx rollback (`after_visit`, `after_milestone_award`, `after_place_award`), and reset-replay once-ever proof
affects: [03-04, 03-05, 03-06]
tech-stack:
  added: []
  patterns: [FOR UPDATE progress lock, ON CONFLICT DO NOTHING permanent visits and once-ever awards, single-PoolClient atomic wallet and visitor_count updates]
key-files:
  created: [server/src/lib/rewards.ts, server/tests/pg-txn-visits.test.ts]
  modified: [server/src/lib/proximity.ts, server/src/api/user/points.ts]
key-decisions:
  - "Moved reward catalog and point constants into server/src/lib/rewards.ts so proximity and points routes have zero dependency on legacy Mongoose arPoints.ts."
  - "Handled admin callers of GET /user/points cleanly without inserting a wallet row for an Admin UUID (respecting wallets_user_fkey -> users.id)."
requirements-completed: [TXN-01]
requirements-partial: [TXN-04]
duration: 7min
completed: 2026-12-11
---

# Phase 3 Plan 3: Atomic Checkpoint Visits & Relational Rewards Summary

**Proved `TXN-01` and visit-side `TXN-04` invariants against real PostgreSQL under 10x concurrent confirmations, injected mid-transaction rollbacks, and full WebSocket reset-replay walks (`3/3` passing in 3.82s).**

## Accomplishments

- Built `server/src/lib/rewards.ts` (`getWalletWithHistory`, `redeemRewardAtomic`, `reconcileAllWallets`, reward catalog & point constants) and migrated `GET /user/points` onto PostgreSQL with compatible newest-first `ArPointsEntry` DTOs.
- Decoupled `server/src/lib/proximity.ts` from legacy `arPoints.ts`.
- Proved in `server/tests/pg-txn-visits.test.ts`:
  - 10 simultaneous `confirmVisit` calls on a milestone and on the final place-completing checkpoint produce exactly 1 confirmed visit, 1 eligible award per kind, `places.visitor_count === 1`, and exact `/user/points` balance reconciliation (`wallets.total === SUM(rewardevents.points)`).
  - Injected failures at `after_visit`, `after_milestone_award`, and `after_place_award` roll back `progresssteps`, `visits`, `rewardevents`, `wallets`, and `places.visitor_count` together.
  - Resetting progress via `POST /user-progress/reset` and re-walking every checkpoint over real WebSocket preserves prior visits/events and never double-awards points or double-bumps `visitor_count`.

## Verification

- `server/node_modules/.bin/tsc --noEmit -p server/tsconfig.json` — passed.
- `npm --prefix server run build` — passed.
- `npm --prefix server run test:pg -- --testNamePattern "txn visit"` — **3/3 passed** (3.82s).
