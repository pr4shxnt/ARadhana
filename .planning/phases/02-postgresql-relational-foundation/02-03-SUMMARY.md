---
phase: 02-postgresql-relational-foundation
plan: "03"
subsystem: database
tags: [postgresql, efc, migrations, catalog, seeds, bcrypt]
requires:
  - phase: 02-02
    provides: Full 22-table relational domain schema and tightened migrations
provides:
  - Reusable PostgreSQL catalog constraint/index/nullability verifier
  - Clean migration replay, rollback/replay, drift, and failed-migration recovery regressions
  - Repeatable non-destructive sample content/quiz seeds and create-only configured admin seed
affects: [02-04, 02-05, 02-06]
tech-stack:
  added: []
  patterns: [pg-catalog-verification, advisory-locked-idempotent-seeds, create-preserving-admin-seed]
key-files:
  created:
    - server/postgres/src/lib/catalog.ts
    - server/postgres/tests/migrations.test.ts
    - server/postgres/src/lib/seedContent.ts
    - server/postgres/src/seeds/content.ts
    - server/postgres/src/seeds/admin.ts
    - server/postgres/tests/seeds.test.ts
  modified:
    - server/postgres/scripts/efc.mjs
    - server/postgres/tests/helpers/schema.ts
    - docs/postgresql-foundation.md
key-decisions:
  - Verify custom SQL checks, composite FKs, unique indexes, and NOT NULL columns directly via PostgreSQL catalogs (`catalog.ts`) because EFC drift alone does not validate custom SQL checks.
  - Serialize content and admin seeds with PostgreSQL `pg_advisory_xact_lock`, upsert by immutable `seed_key`, and refuse incompatible quiz replacements when historical `quizattempts` exist.
  - Require explicit `SEED_ADMIN_EMAIL`/`SEED_ADMIN_NAME`/`SEED_ADMIN_PASSWORD` only on initial admin creation; repeat runs preserve existing credentials and never print secrets.
requirements-completed: [DB-05, DB-06]
coverage:
  - id: D1
    description: Two-target migration replay, second-migrate no-op, verify, drift exit 0, rollback/replay, and failure/retry
    requirement: DB-05
    verification:
      - kind: integration
        ref: server/postgres/tests/migrations.test.ts
        status: pass
    human_judgment: false
  - id: D2
    description: Repeatable and concurrent sample tour/quiz seeds preserving IDs, activity, and historical quiz attempts
    requirement: DB-06
    verification:
      - kind: integration
        ref: server/postgres/tests/seeds.test.ts#seeds content
        status: pass
    human_judgment: false
  - id: D3
    description: Configurable admin seed preserving credentials on repeat/concurrency without printing secrets
    requirement: DB-06
    verification:
      - kind: integration
        ref: server/postgres/tests/seeds.test.ts#seeds admin
        status: pass
    human_judgment: false
actuals:
  tokens: 14161
  tasks: 3
  commits: 2
commits: 2
plan_head_before: 6d3223794e2c2e162e55250f95958a5865d68a16
plan_head_after: 3a7d71c4c509849557242e05b6e015961ea37d20
duration: approximately 6min
completed: 2026-12-10
status: complete
---

# Phase 2 Plan 3: Reproducible Migrations and Non-Destructive Seeds Summary

**Two-target migration replay, rollback/replay, failure retry, PostgreSQL catalog verification, and serialized non-destructive sample content and admin seeds all pass against real owned PostgreSQL schemas.**

## Accomplishments

- Built `server/postgres/src/lib/catalog.ts` and `server/postgres/tests/migrations.test.ts` (`3425d93`) proving identical catalog snapshots across two fresh targets, second-migrate no-op, `generate --verify`, `sync --dry-run --exit-code` exit 0, `rollback --steps 1` + replay restoring all validated custom constraints/FKs/unique indexes, and unrecorded failure + clean batch-2 retry in an isolated staging copy.
- Extracted pure sample tour/quiz constants for Orchid College (8 waypoints + 5-question quiz) and Pashupatinath Temple (7 waypoints + 5-question quiz) into `server/postgres/src/lib/seedContent.ts` with `seeds/content.ts` and `seeds/admin.ts` (`3a7d71c`), allowlisted `seed content` / `seed admin` with password redaction in `scripts/efc.mjs`, and documented provisioning in `docs/postgresql-foundation.md`.
- Verified sequential and concurrent content/admin seed runs preserve all IDs, `visitor_count`, `progresses`, `progresssteps`, `visits`, `quizattempts`, `wallets`, `rewardevents`, and existing admin credentials without leaking secrets, and verified explicit refusal when an incompatible quiz update conflicts with existing `quizattempts`.

## Task Commits

1. Task `02-03-01`: `3425d93` — `catalog.ts` and `migrations.test.ts` (3/3 pass, 28.41s).
2. Tasks `02-03-02` & `02-03-03`: `3a7d71c` — `seedContent.ts`, `seeds/content.ts`, `seeds/admin.ts`, `seeds.test.ts`, guarded `efc.mjs` seed allowlist, and updated `docs/postgresql-foundation.md`.

## Verification

| Command | Result |
|---|---|
| `npm --prefix server run build:postgres` | Pass |
| `npm --prefix server run test:postgres -- --testNamePattern "migrations\|seeds"` | Pass: `6/6` (`3` migrations + `3` seeds), `0` failed, `68.94s` |

## Deviations from Plan

- **[Rule 2 — Guarded CLI allowlist]** Added explicit allowlist support for `seed content` and `seed admin` (plus `SEED_ADMIN_PASSWORD` output redaction) to `server/postgres/scripts/efc.mjs` so real EFC seed commands execute through the same guarded wrapper as migrations.

## Next Plan Readiness

Ready for Plan `02-04` (read-only legacy source inventory, strict whole-string coordinate/reference conversion, anomaly stopping, and privacy contracts).

## Self-Check: PASSED

All Plan `02-03` artifacts exist (`verify.artifacts` valid), commits are on `HEAD`, and all 6 migration and seed integration tests pass against real PostgreSQL.
