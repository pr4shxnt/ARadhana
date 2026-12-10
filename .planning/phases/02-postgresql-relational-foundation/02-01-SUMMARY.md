---
phase: 02-postgresql-relational-foundation
plan: "01"
subsystem: database
tags: [postgresql, efc, migrations, fixtures, vitest]
requires:
  - phase: 01-verified-baseline
    provides: Retained Mongo application baseline and lifecycle patterns
provides:
  - Isolated public EFC PostgreSQL bootstrap with numeric UUID round-trip
  - Checked owned-schema provisioning and idempotent cleanup
  - Guarded migration CLI and generated tightened probe migration
affects: [02-02, 02-03, 02-04, 02-05, 02-06]
tech-stack:
  added: [pg@8.23.1, drizzle-orm@0.45.4]
  patterns: [isolated model registry, explicit owned targets, migration-only normal boot]
key-files:
  created:
    - server/postgres/efc.config.ts
    - server/postgres/src/index.ts
    - server/postgres/src/model/FoundationProbe.ts
    - server/postgres/tests/tracer.test.ts
    - server/postgres/tests/helpers/target.ts
    - server/postgres/scripts/efc.mjs
    - server/postgres/src/migrations/20261210000100_foundation_probe.ts
    - docs/postgresql-foundation.md
  modified: [server/package.json, server/package-lock.json]
key-decisions:
  - Use random marked schemas in the separately authorized loopback test database; never fall back to application configuration.
  - Normal staging boot always disables auto-sync; EFC-generated SQL owns schema changes.
  - Runtime pools have max 2, 5s idle, 3s connect and 20 prepared statements; CLI defaults remain separate and externally bounded.
requirements-completed: [DB-01]
requirements-partial: [DB-02, DB-05]
coverage:
  - id: D1
    description: Real EFC PostgreSQL numeric UUID round-trip, native pool budgets and clean shutdown
    requirement: DB-01
    verification:
      - kind: integration
        ref: server/postgres/tests/tracer.test.ts#tracer runtime
        status: pass
    human_judgment: false
  - id: D2
    description: Checked ownership, competing fixtures and interrupted provisioning
    requirement: DB-01
    verification:
      - kind: integration
        ref: server/postgres/tests/tracer.test.ts#tracer runtime
        status: pass
    human_judgment: false
  - id: D3
    description: Isolated initial probe migration replay, EFC verification and drift
    requirement: DB-05
    verification:
      - kind: integration
        ref: server/postgres/tests/tracer.test.ts#tracer cli
        status: pass
    human_judgment: false
actuals:
  tokens: 11530
  tasks: 3
  commits: 5
commits: 5
plan_head_before: 7809473b39ef0b639f887f8689e8f92ef65dc951
plan_head_after: 8c0b5325f3cfdc5cfaa3c166cc836bc991c378c6
duration: 11min
completed: 2026-12-10
status: complete
---

# Phase 2 Plan 1: Isolated PostgreSQL Bootstrap Summary

**Public EFC 0.12.1 boots PostgreSQL, round-trips numeric UUID records and replays a generated migration through an owned-target CLI.**

## Performance

- Execution resumed after prerequisite provisioning; implementation approximately 17:25–17:36 UTC.
- Three tasks completed; five task/TDD commits; fourteen committed files before this summary.
- Actual token scale: ceiling of realized committed diff characters / 4, including RED evidence, not harness consumption. Commit count measured from the persisted plan-base ledger before the metadata commit.

## Accomplishments

- Explicit finite staging build/test runner, isolated cwd and sanitized child environments prevent legacy model discovery. EFC remains installed at 0.12.1; the reviewed exact pg/Drizzle pins and lock integrity match registry metadata.
- Normal boot uses `autoSync:false`. Runtime native pool options confirm max 2, 5000ms idle and 3000ms connect; tasks/cache/clustering/dashboard/WebSockets are disabled. Prepared-statement lifetime policy is 20.
- Random owned schemas have transactionally committed markers. Cleanup rechecks database/schema/role/marker under an advisory lock; repetition is safe and concurrent owners retain their sentinels. A real SIGKILL during partial setup rolls back the uncommitted schema.
- The guarded CLI uses shell-free argv, staging cwd, explicit checked `DATABASE_URL`, a 15s process-group deadline and no inherited application environment. It exposes only selected documented EFC commands, with no generic SQL interface.
- Generated `20261210000100_foundation_probe.ts` contains reviewed SQL/history, required double-precision coordinate columns and UUID identity. Replay twice, `generate --verify` and drift exit 0 pass without model sync or legacy registrations.

## Task Commits

1. Task 02-01-01 RED: `19aa3e9` — specify real PostgreSQL bootstrap round-trip.
2. Task 02-01-01 GREEN: `b56f03c` — isolated EFC PostgreSQL numeric tracer.
3. Task 02-01-02 RED: `ab4d6ac` — require idempotent owned fixture cleanup.
4. Task 02-01-02 GREEN: `97c3d0f` — checked fixture lifecycle and seven runtime cases.
5. Task 02-01-03: `8c0b532` — guarded migration CLI, generated history and runbook.

## Verification

All database commands privately sourced `/tmp/aradhana-pg-phase02/test.env`; no credentials appear in tracked files or reports.

| Command | Result |
|---|---|
| `npm --prefix server run test:postgres -- --testNamePattern tracer` after task 1 | 2/2 pass; real public ignite, HTTP, numeric UUID write/read, unsafe target exits |
| `npm --prefix server run test:postgres -- --testNamePattern "tracer runtime"` after task 2 | 7/7 pass, 14.54s |
| `npm --prefix server run build:postgres` | Strict NodeNext build passes |
| `npm --prefix server run test:postgres -- --testNamePattern tracer` final | 9/9 pass, 28.90s, no skipped tests |
| `npm --prefix server run build` | Retained Mongo application production build passes |
| Read-only post-suite catalog check | 0 owned/EFC schema leftovers; 0 parent public tables |

Final CLI cases verify migration replay twice, one history record, only `foundationprobes`/`efc_migrations` in the fixture, EFC migration verification, drift exit 0, migration-backed runtime with auto-sync false, rejected missing/unsafe targets and rejected undocumented flags/mutations. No source/import, application auth or physical-device acceptance is claimed.

## TDD Gate Compliance

- Task 1 intentionally failed the numeric assertion (`undefined` versus `27.7172`) after real fixture provisioning and successful HTTP bootstrap. Two tests were discovered; safety passed. The machine classifier returned `RED_EVIDENCE_OK`; semantic inspection confirmed the missing record was the intended behavior gap.
- Task 2 intentionally failed the second-cleanup assertion after successful first deletion (`Client was closed and is not queryable`). Three tests were discovered; the first two passed. The classifier returned `RED_EVIDENCE_OK`; semantic inspection confirmed the planned idempotency defect.
- Complete unchanged TAP output, commands, statuses and semantic assessments are committed in `02-01-task1-red.json` and `02-01-task2-red.json`. Each GREEN follows its RED commit. No separate refactor commit was necessary; phase-wide TDD mode was false.

## Decisions Made

- The user separately authorized a new database. The orchestrator provisioned a separate user-owned PostgreSQL 18 cluster on `127.0.0.1:55432`, parent database `aradhana_pg_test`; retained system storage was untouched. Tests create only checked, random schemas within this target.
- Driver/script hunks were staged independently from pre-existing dirty package/EFC setup. Those original changes remain uncommitted and preserved.
- DB-01 is demonstrated here. DB-02 domain ownership/schema and full-domain DB-05 migration/catalog/rollback evidence remain pending in subsequent plans; their shared frontmatter references are partial coverage, not completed requirements.

## Deviations from Plan

- **[Rule 2 — correctness] Requirement completion metadata records DB-01 only.** Marking DB-02/DB-05 fully complete after one synthetic probe would contradict their domain acceptance criteria. Both remain explicitly partial for the subsequent schema/migration plans.
- **[Rule 2 — correctness] Removed the temporary fixture-only auto-sync switch in task 3.** Bootstrap proof used it before the first migration existed; all final successful round-trips run after migrations with auto-sync disabled. Runtime marker checks now protect tracer writes as well as the CLI.
- **[Rule 3 — typing boundary]** Used a small structural node-postgres test-client port through `createRequire`; no extra unreviewed declaration package was installed. Application code uses public EFC APIs and inferred table records without `as any`.

## Issues Encountered

- The first dispatch stopped without writes because the explicit test URL was missing. Execution resumed only after separate target authorization/provisioning; this was a prerequisite gate, not a fabricated test pass.
- An initial create call used the legacy argument shape; the strict compiler exposed it and the implementation was corrected to documented `create({data})` before GREEN.
- npm reported 19 dependency audit findings across the existing graph. No unrelated dependency upgrades or audit fixes were attempted.

## Next Phase Readiness

Plan 02-02 can use the proven fixture, registry, CLI and migration path. Its explicit account/session ownership checkpoint remains required before domain expansion. Source inventory, seeds, import, reconciliation and actual-source rehearsal are still pending. The local `/tmp` cluster/environment are execution resources and must be re-established if removed.

## Self-Check: PASSED

All created artifacts exist, all five task commits are ancestors of HEAD, required checks pass, and no blocking stubs/skipped tests or unrun required verifications remain.
