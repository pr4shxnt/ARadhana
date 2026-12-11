---
phase: 03-application-migration-and-consistent-rewards
plan: "05"
subsystem: reporting-and-analytics
tags: [postgresql, sql-aggregates, bounded-queries, leaderboard, analytics, o1-scaling]
requires:
  - phase: 03-04
    provides: Atomic quiz attempts, idempotent redemptions, and durable rewardevents/visits ledger
provides:
  - Bounded single-query community leaderboard (`getLeaderboard`) with strict `LIMIT 20`, active-user filtering, exact tie-breakers, and zero wallet/AR-point exposure
  - Bounded 5-query admin analytics (`getAdminAnalytics`) with UTC `date_trunc` window clamping `[7, 365]`, role/status `FILTER` counts, and per-place started/completed aggregates
  - Single-query `/admin/dashboard` and `/user/dashboard` summaries plus single-query `buildTripSummaries` preserving permanent badges across resets
  - Real PostgreSQL behavioral parity and quantitative O(1) query-count scaling proof across small (2 users / 2 places / 1 trip) vs scaled (26 users / 10 places / 10 trips) fixtures
affects: [03-06, 06-01]
tech-stack:
  added: []
  patterns:
    - Single-statement SQL `GROUP BY` + `COUNT(DISTINCT CASE ...)` + `LIMIT 20` for leaderboards without joining private wallet tables
    - Windowed `date_trunc('day', ... AT TIME ZONE 'UTC')` + `FILTER (WHERE ...)` aggregates clamped to `[7, 365]` days
    - Instrumented `pgPool().query` statement-count verification across 2-user and 26-user fixtures
key-files:
  created:
    - server/src/lib/reporting.ts
    - server/tests/pg-reporting.test.ts
  modified:
    - server/src/api/users/leaderboard.ts
    - server/src/api/admin/analytics/index.ts
    - server/src/api/admin/dashboard.ts
    - server/src/api/user-progress/summary.ts
    - server/src/api/user/dashboard.ts
key-decisions:
  - "Leaderboard SQL query intentionally never joins `wallets` or `rewardevents` so private AR point balances cannot leak even under sort parameter tampering."
  - "All reporting endpoints enforce explicit result bounds (`LIMIT 20` leaderboard, `[7, 365]` analytics day window, `LIMIT 200` places/trips, `LIMIT 10` recent activity)."
  - "Admin callers hitting shared user routes (`/user-progress/summary`, `/user/dashboard`) return safe empty/zero responses without querying `users`-FK tables."
patterns-established:
  - "Constant O(1) query-count proof via `countPoolQueries` across small vs scaled fixtures."
requirements-completed: [APP-03]
duration: ~15m
completed: 2026-12-11
---

# Phase 03 Plan 05: Bounded Relational Reporting & Query-Count Evidence Summary

**Replaced full-collection scans and N+1 loops across trip summaries, community leaderboards, and admin/user dashboards with constant-query bounded PostgreSQL aggregates verified across 2-user and 26-user fixtures.**

## Performance

- **Tasks:** 2/2 (`03-05-01`, `03-05-02`)
- **Files created/modified:** 7

## Accomplishments

- Implemented [server/src/lib/reporting.ts](server/src/lib/reporting.ts):
  - `getLeaderboard(by, limit = 20)`: 1 SQL query over active `'user'` accounts (`users` LEFT JOIN `progresses` / `progresssteps` / `waypoints`) with allowlisted `ORDER BY` tie-breakers, strict `LIMIT 20`, and zero references to `wallets` or `rewardevents` (mitigating T-03-11).
  - `getAdminAnalytics(rawDays)`: 5 parallel bounded SQL queries clamping `days` to `[7, 365]` with UTC `date_trunc` window filters, single-pass `FILTER` status counts, role breakdown, and per-place `started`/`completed` counts bounded by `LIMIT 200` (mitigating T-03-12).
  - `getAdminDashboardStats()` & `getUserDashboard(userId)`: 1 SQL query each returning exact user totals and bounded personal stats + top-10 recent reward events.
- Migrated [server/src/api/users/leaderboard.ts](server/src/api/users/leaderboard.ts), [server/src/api/admin/analytics/index.ts](server/src/api/admin/analytics/index.ts), [server/src/api/admin/dashboard.ts](server/src/api/admin/dashboard.ts), [server/src/api/user-progress/summary.ts](server/src/api/user-progress/summary.ts), and [server/src/api/user/dashboard.ts](server/src/api/user/dashboard.ts) to PostgreSQL with `assertAuthUuid` and safe admin-role handling.
- Proved behavioral parity and constant O(1) statement counts in [server/tests/pg-reporting.test.ts](server/tests/pg-reporting.test.ts):

| Operation | Small Fixture (2 users / 2 places / 1 trip) | Scaled Fixture (26 users / 10 places / 10 trips) | Bound |
|---|---:|---:|---:|
| `getLeaderboard` | 1 SQL query | 1 SQL query (`entries.length === 20`) | `<= 1`, `LIMIT 20` |
| `buildTripSummaries` | 1 SQL query | 1 SQL query (10 trips) | `<= 4`, `LIMIT 200` |
| `getAdminAnalytics(30)` | 5 SQL queries | 5 SQL queries | `<= 5`, `[7, 365]` days |
| `getAdminDashboardStats` | 1 SQL query | 1 SQL query | `<= 1` |
| `getUserDashboard` | 1 SQL query | 1 SQL query | `<= 1`, `LIMIT 10` |

## Verification

- `server/node_modules/.bin/tsc --noEmit -p server/tsconfig.json`: passed cleanly.
- `npm --prefix server run build`: `efc build prod` succeeded in 52ms.
- `npm --prefix server run test:pg -- --testNamePattern "pg reporting"`: **2/2 passed** against real PostgreSQL 18 (`127.0.0.1:55432`).

## Task Commits

- `1bc1e66` — `feat(03-05): port reporting endpoints to bounded O(1) relational SQL queries`

## Next Phase Readiness

- Ready for Plan `03-06` (`APP-02` + `APP-01` closure): port all 6 operational scripts under `server/src/scripts/` to PostgreSQL, remove obsolete legacy Mongoose models/`arPoints.ts`, prove zero `mongoose` imports in `server/src/`, and run the full Phase 3 cutover & regression gate.
