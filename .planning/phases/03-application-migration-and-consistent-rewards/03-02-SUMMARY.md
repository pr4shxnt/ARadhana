---
phase: 03-application-migration-and-consistent-rewards
plan: "02"
subsystem: content-progress-ws
tags: [postgresql, efc, content, progress, websocket, transactions, vitest]
status: complete
requires:
  - phase: 03-application-migration-and-consistent-rewards
    provides: Native PostgreSQL runtime, identity/auth guards, opaque-ID resolution, DTOs, and pgTx from Plan 03-01
provides:
  - PostgreSQL-backed visiting-places and visiting-routes CRUD and atomic bulk waypoint creation with string-coordinate DTO compatibility
  - Concurrency-safe user-progress start/read and atomic reset preserving permanent visits, attempts, wallets, and reward events
  - PostgreSQL-backed WebSocket /ws/pathfinder upgrade authentication (UUID + active account + LegacyMap place resolution) and proximity/confirmation loop
affects: [03-03, 03-04, 03-05, 03-06]
tech-stack:
  added: []
  patterns: [single-PoolClient progress/visit transaction, strict decimal coordinate validation, 409 restricted-delete mapping, buffered WS frame testing]
key-files:
  created: [server/src/lib/content.ts, server/tests/pg-content.test.ts]
  modified: [server/src/api/visiting-places/index.ts, server/src/api/visiting-places/[id].ts, server/src/api/visiting-routes/index.ts, server/src/api/visiting-routes/[id].ts, server/src/api/visiting-routes/bulk.ts, server/src/api/user-progress/index.ts, server/src/api/user-progress/reset.ts, server/src/lib/proximity.ts, server/src/ws/pathfinder.ts, server/src/api/auth/refresh.ts, server/tests/helpers/pg-runtime.mjs, server/tests/helpers/pgHttp.ts]
key-decisions:
  - "Fixed a TypeScript combinatorial type-instantiation explosion in server/src/api/auth/refresh.ts caused by calling .updateMany() on a TableModel<User> | TableModel<Admin> union by branching explicitly on user vs admin."
  - "Migrated proximity.ts directly onto single-PoolClient withPgTransaction (FOR UPDATE progress lock, permanent visits ON CONFLICT DO NOTHING, once-ever rewardevents + atomic wallet/visitor_count increments) so Plan 03-03 can immediately add rewards.ts and full concurrency/rollback proofs."
requirements-completed: []
requirements-partial: [APP-01]
duration: 18min
completed: 2026-12-11
---

# Phase 3 Plan 2: Places, Waypoints, Progress & WebSocket Migration Summary

**Migrated visiting-places, visiting-routes, bulk route creation, user-progress start/read/reset, proximity math, and WS `/ws/pathfinder` onto PostgreSQL with compatible client DTOs — 8/8 content/progress/WS tests and 11/11 auth/user tests passing.**

## Accomplishments

- **03-02-01 (`2df0dde`, `de4d527`):** Migrated places/waypoints CRUD and atomic bulk creation onto `Place` / `Waypoint` `defineTable` models with strict whole-string decimal coordinate validation, duplicate order `409`, historical restricted-delete `409`, entity-qualified legacy-ID lookup, and string-coordinate client DTO compatibility.
- **03-02-02 (`c907ff6` + GREEN commit):**
  - Migrated `server/src/lib/proximity.ts` (`seedUserProgress`, `resetUserProgress`, `getUserProgress`, `evaluateProximity`, `confirmVisit`) onto `withPgTransaction` single-`PoolClient` PostgreSQL queries (`ON CONFLICT` + `FOR UPDATE` progress row locking, permanent `visits`, once-ever `rewardevents`, atomic `wallets.total` and `places.visitor_count` increments).
  - Migrated `GET/POST /user-progress` and `POST /user-progress/reset` with strict UUID/LegacyMap validation (`400`/`404`) and verified permanent `visits`/`wallets` survival across resets.
  - Migrated `server/src/ws/pathfinder.ts` upgrade auth to enforce UUID subjects + active accounts (`401` on pre-cutover 24-hex JWTs), `400` on malformed `visiting_place_id`, `404` on missing places, non-object JSON rejection (`{ type: 'error' }`), and real `progress`/`visit_result` streaming.
  - Eliminated a TypeScript `TableModel` union OOM in `server/src/api/auth/refresh.ts` so `tsc --noEmit` and `efc build prod` complete in < 5 seconds.

## Verification

- `server/node_modules/.bin/tsc --noEmit -p server/tsconfig.json` — passed (0 errors).
- `npm --prefix server run build` — passed (`efc build prod`).
- `npm --prefix server run test:pg -- --testNamePattern "pg content|pg ws"` — **8/8 passed** (5.92s); `pg auth|pg users` — **11/11 passed**.
