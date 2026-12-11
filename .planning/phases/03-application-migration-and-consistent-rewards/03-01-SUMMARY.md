---
phase: 03-application-migration-and-consistent-rewards
plan: "01"
subsystem: auth
tags: [postgresql, efc, identity, auth, http, vitest]
status: complete
requires:
  - phase: 02-postgresql-relational-foundation
    provides: Verified relational schema, migrations, owned fixtures and approved fresh-start scope
provides:
  - Native PostgreSQL runtime identity/auth/profile/user administration
  - UUID and entity-qualified legacy-ID validation, stale JWT rejection and safe DTO allowlists
  - Dedicated connection transaction helper and real HTTP PostgreSQL test harness
affects: [03-02, 03-03, 03-04, 03-05, 03-06]
tech-stack:
  added: []
  patterns: [native defineTable identity, conditional refresh claim, explicit credential allowlists, bounded relational profile reads]
key-files:
  created: [server/src/model/Identity.ts, server/src/model/Content.ts, server/src/model/Journey.ts, server/src/model/Rewards.ts, server/src/model/ImportState.ts, server/src/lib/ids.ts, server/src/lib/dto.ts, server/src/lib/pgTx.ts, server/src/lib/identity.ts, server/src/lib/profile.ts, server/tests/pg-auth.test.ts, server/tests/helpers/pgHttp.ts, server/tests/helpers/pg-runtime.mjs, server/vitest.pg.config.ts]
  modified: [server/efc.config.ts, server/package.json, server/src/lib/tripSummaries.ts, server/src/api/auth, server/src/api/user, server/src/api/admin/users, server/src/api/users, server/src/api/ws/ticket.ts]
key-decisions:
  - Native User/Admin accounts remain separate; an optional login role disambiguates equal credentials, while existing clients can authenticate against either matching password with admin precedence.
  - Reject all non-UUID JWT identities before database access; legacy resource IDs resolve through an unambiguous entity-qualified LegacyMap only.
  - Password/reset/account placeholder operations in the selected plan now enforce real credentials; historical account deletion returns 409 rather than deleting history.
  - Port the directly required trip-summary helper early so public profile reads never query absent legacy progress/ledger tables.
requirements-completed: []
requirements-partial: [APP-01]
coverage:
  - id: D1
    description: PostgreSQL HTTP auth, separate same-email accounts, registration, token privacy and concurrent refresh replay rejection
    requirement: APP-01
    verification:
      - kind: integration
        ref: server/tests/pg-auth.test.ts#pg auth
        status: pass
    human_judgment: false
  - id: D2
    description: Native profile, avatar, public cards/trips, password/reset/verification and bounded admin lifecycle with retained-history deletion conflicts
    requirement: APP-01
    verification:
      - kind: integration
        ref: server/tests/pg-auth.test.ts#pg users
        status: pass
    human_judgment: false
actuals:
  tokens: 48003
  tasks: 2
  commits: 4
commits: 4
plan_head_before: 6e35f9be5b4e7d37de77ad6b2dec7eee35e218e1
plan_head_after: 9da9f4669c289d23d5a89e8ca80290a417a0d991
duration: 15min
completed: 2026-12-11
---

# Phase 3 Plan 1: PostgreSQL Runtime and Identity Summary

**EFC 0.12.1 now boots the application runtime on migrated PostgreSQL, with separate account tables, safe identity DTOs and eleven passing real HTTP identity contracts.**

## Accomplishments

- Promoted all five canonical relational model modules and all three migrations byte-for-byte from the verified foundation; schema constraints remain intact. Runtime configuration explicitly chooses PostgreSQL, disables auto-sync and bounds the pool (2 connections, 5s idle, 3s connect, 20 prepared statements), preserving existing Redis/BullMQ wiring.
- Added UUID validation and unambiguous entity-qualified LegacyMap lookup. Signed pre-cutover 24-hex IDs and malformed JWT subjects return 401 and clear stale cookies before a UUID query. Authenticated identity routes also reject missing/suspended accounts.
- Migrated registration, User/Admin login, refresh, current identity and ticket generation. Conditional refresh updates produce one winner under concurrent replay. Scalar validation blocks object-shaped credential/token injection.
- Migrated remaining password/email, self-service/profile/avatar, public user and admin-user endpoints onto native tables. Allowlisted DTOs omit passwords and verification/reset/refresh credentials. Admin list/search queries are bounded and CSV exports use bounded keyset pages with formula/quote escaping.
- Implemented actual password validation and hashing for the selected password-change/account operations. Reset and verification token consumption is conditional and single-use. Historical account deletion fails with explicit 409 on PostgreSQL FK restriction.
- Public profiles read actual relational progress, visits, milestones and reward history. Lifetime milestone visits preserve badges after reset without joining unrelated records by their names.
- Added a real runtime subprocess + HTTP + migrated owned-schema fixture harness. The external email queue is a captured test boundary only; runtime production task configuration is unchanged.

## Task Commits and TDD Evidence

1. `19c18bc` — Task 03-01-01 RED: four semantic HTTP failures reproduced same-email admin shadowing and acceptance of old signed subjects.
2. `b2217f5` — Task 03-01-01 GREEN: native schema/runtime, guards, DTOs and core auth; expanded tracer passed 6/6.
3. `599557e` — Task 03-01-02 RED: five semantic HTTP failures reproduced missing native user routes and wrong-password acceptance by placeholders.
4. `9da9f46` — Task 03-01-02 GREEN: remaining identity/user routes and direct relational profile dependency; full suite passed 11/11.

## Verification

- `npm --prefix server run build` — passed.
- `server/node_modules/.bin/tsc --noEmit -p server/tsconfig.json` — passed.
- With the protected isolated test environment loaded: `npm --prefix server run test:pg -- --testNamePattern 'pg auth|pg users'` — **11/11 passed, 0 skipped**, test time 5.88s, total 6.62s.
- Core tracer included registration, cookie attributes, private email enqueue capture, same-email User/Admin isolation, refresh replay/expiry/suspension, concurrent refresh, signed malformed/legacy IDs, ticket and logout.
- User cases included real populated public trip/milestone data, profile/avatar edits, safe CSV, bounded pagination/search, admin controls, role escalation rejection, unique conflicts, historical delete conflicts and single-use reset/verify.
- Integration commands needed reviewed escalation because the sandbox blocks loopback database and HTTP sockets. The first restricted run failed before any connector write; its skip count is not represented as passing evidence. Final required run had no skipped tests.

## Deviations from Plan

1. **[Rule 3 — dependency ordering]** `GET /users/:id` requires `buildTripSummaries`, but its legacy progress/ledger table names do not exist in the relational schema. Ported that helper to a bounded single-query PostgreSQL implementation now. Plan 03-05 still owns broader reporting migration and measured query-count validation.
2. **[Rule 2 — credential correctness]** Existing password-change/account-deletion routes returned success without checking passwords. Their required plan scope now validates credentials rather than carrying the unsafe placeholders forward. The legacy account-deletion response message remains compatible; clean accounts are deleted and historical accounts are refused.
3. **[Rule 2 — race prevention]** Refresh/reset/verify claims use conditional native updates so concurrent requests cannot both consume one credential.
4. **[Preserved setup work]** Required runtime config incorporates its existing explicit EFC environment wiring. Only the new `test:pg` script was staged from the dirty package manifest; other pending dependency/setup/model edits remain uncommitted and intact.

## Remaining Phase Work

- APP-01 remains partial until the other Phase 3 journeys and final cutover gate complete; this summary does not mark the whole requirement fulfilled.
- Unmigrated content/progress/reward/reporting routes and operational scripts retain their legacy modules for subsequent plans. Installed EFC documentation explicitly permits defineModel/defineTable coexistence during a staged port, with auto-sync disabled.
- The original Mongo HTTP baseline is a historical baseline, not a current PostgreSQL acceptance suite. Plan 03-06 must finish adapting final runtime/baseline discovery and proving zero runtime mongoose usage.
- No retained-source migration, deployment or physical-device acceptance is claimed.

## Self-Check: PASSED

All listed created artifacts exist, canonical models/migrations remain byte-identical to their foundation sources, all four task commits are reachable, required task commands passed and the full identity suite has no skipped cases.
