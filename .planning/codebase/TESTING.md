---
last_mapped_commit: 2b7cd1354e79c7c10af475354fe73b8ec47e53d3
last_mapped_at: 2026-12-10
---
# Testing

**Analysis Date:** 2026-12-10

## Test Framework

- Server manifest includes Vitest and `npm test` → `efc run tests`.
- No application `*.test.*`, `*.spec.*`, test configuration or test fixtures were found outside dependencies/build output.
- Client has build and ESLint scripts, but no test script or browser test framework.
- No checked-in CI workflow was found.

## Baseline Evidence

- Earlier in this chat, after EFC upgrade: server production build passed.
- Earlier in this chat: client production build passed, with a bundle-size warning.
- Earlier in this chat: client lint failed with 9 errors and 2 warnings across PathfinderPage, ProfilePage and WaypointLoggerPage.
- EFC doctor passed with environment loaded.
- Upgraded runtime smoke checks: health 200; unauthenticated protected route 401; authenticated places/leaderboard 200; credentialed CORS verified.
- These checks do not validate real phone tracking, seeded routes, full auth lifecycle or PostgreSQL.

## Test Organization to Introduce

- Unit tests for coordinate validation, filtering, circular heading, stale fixes and arrival state transitions.
- EFC route tests using `createTestApp` from `/testing`; helper does not boot database or queues.
- Isolated PostgreSQL fixtures for foreign keys, migration replay, failed-transaction rollback and concurrent requests.
- Browser journey checks for login, route navigation, visit confirmation, quiz and redemption.
- Recorded GPS/orientation trace replay for deterministic tracking regression checks.

## Mocking Boundary

- Mock browser sensors/time and media loading in deterministic tests.
- Use real PostgreSQL transactions for concurrency/integrity tests; in-memory substitutes cannot prove them.
- Separate queue/email test fixtures from network delivery.
- Scope EFC process-global auth/database state to isolated test processes as documented.

## Required Validation

- Both builds and client lint must pass after fixes; avoid relying only on compilation.
- Replayed migrations and seeds must work on a clean database and repeat safely.
- Simultaneous visit/quiz/redemption requests must not duplicate awards or overspend.
- Field-test stationary, walking, turning, geofence edge, permission denial and network interruption.
- Record device/browser versions and frame-time/tracking measurements rather than claiming hardware validation from desktop tests.

*Testing analysis: 2026-12-10*
