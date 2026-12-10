---
phase: 02-postgresql-relational-foundation
plan: "06"
subsystem: database
tags: [postgresql, acceptance, regression-gate, rehearsal, human-checkpoint]
requires:
  - phase: 02-postgresql-relational-foundation
    provides: Durable EFC import, reconciliation, recovery, and pg:import CLI from Plan 02-05
provides:
  - Whole-foundation synthetic acceptance tracer (migrate -> repeated seeds -> pg:import -> rerun idempotency -> catalog/drift -> source preservation)
  - Passing 10-step composite regression gate (41/41 PG tests, 17/17 server baseline, 25/25 browser baseline, 0 lint errors/warnings, all builds)
  - Honest rehearsal report documenting synthetic acceptance and the pending 02-06-02 retained-source authorization checkpoint
affects: [phase-2-verification, phase-3-application-migration]
tech-stack:
  added: []
  patterns:
    - "Whole-foundation acceptance joins migrate, seed content x2, seed admin x2, pg:import rehearsal, pg:import rerun idempotency, assertValidCatalog, generate --verify, sync --dry-run --exit-code, and post-import Mongo digest equality"
    - "Blocking human checkpoint 02-06-02 and DB-07 remain explicitly pending until an operator authorizes a concrete retained source (or explicitly confirms none exists)"
key-files:
  created:
    - server/postgres/tests/acceptance.test.ts
    - docs/postgresql-rehearsal-report.md
  modified: []
key-decisions:
  - "Refused to read server/.env credentials or fabricate an actual-source rehearsal from synthetic fixtures; local MongoDB port 27017 is closed (ECONNREFUSED) and no retained source was selected."
  - "Completed all automated acceptance and 10-step composite regression verification honestly while retaining DB-07 and Phase 2 closure as pending checkpoint 02-06-02."
patterns-established:
  - "All 83 automated tests across PostgreSQL foundation (41), legacy server baseline (17), and Playwright browser baseline (25) run cleanly with zero skips."
requirements-completed: []
duration: 15min
completed: 2026-12-11
status: checkpoint_pending
---

# Phase 2 Plan 06: Foundation Acceptance & Retained-Source Rehearsal Summary

**Completed the whole-foundation synthetic acceptance tracer (`02-06-01`) and the full 10-step composite regression gate (83/83 tests passing, 0 skipped, 0 warnings). Retained-source selection and actual-source rehearsal (`02-06-02`, `DB-07`) remain honestly PENDING human authorization.**

## Accomplishments

- **02-06-01 (`server/postgres/tests/acceptance.test.ts` — Complete):**
  - Traced fresh owned PostgreSQL schema through `migrate` → `seed content` (x2) → `seed admin` (x2) → `pg:import` rehearsal from owned synthetic MongoDB → `pg:import` rerun (`idempotent_reuse`) → `assertValidCatalog` (22 tables, 0 unvalidated constraints) → `generate --verify` → `sync --dry-run --exit-code` → unchanged MongoDB SHA-256 digest → 0 leaked credentials/secrets.
- **02-06-03 Automated Composite Regression Gate (10/10 Passed):**
  1. `npm --prefix server run test:postgres`: **10/10 files, 41/41 tests passed** (157s)
  2. `npm --prefix server run build:postgres`: **passed** (3s)
  3. `npm --prefix server run build`: **passed** (4s)
  4. `node scripts/verify-baseline-inventory.mjs`: **passed** (<1s)
  5. `npm --prefix client run lint -- --max-warnings 0`: **passed** (10s)
  6. `npm --prefix client run test:lint`: **passed** (1s)
  7. `npm --prefix client run test:typecheck`: **passed** (3s)
  8. `npm --prefix client run build`: **passed** (9s)
  9. `npm --prefix server run test:baseline`: **17/17 tests passed** (6s)
  10. `npm --prefix client run test:baseline`: **25/25 tests passed** (41s)
- **Published `docs/postgresql-rehearsal-report.md`:** Records all automated timings/counts and exact operator commands for Option A (immutable snapshot export) and Option B (read-only MongoDB principal).

## Pending Blocking Checkpoint (`02-06-02` / `DB-07`)

- Local MongoDB (`127.0.0.1:27017`) is stopped (`ECONNREFUSED`), and no retained source dataset or read-only principal has been selected/authorized by the user.
- Per `02-06-PLAN.md` and `AGENTS.md`, `DB-07` and Phase 2 closure remain **Pending** until the user either:
  1. Provides an authorized retained-source snapshot / read-only MongoDB principal and runs the `pg:import` inventory + rehearsal into an owned rehearsal schema, **or**
  2. Explicitly confirms there is no retained MongoDB dataset to preserve/migrate and authorizes closing `DB-07` on the verified synthetic rehearsal evidence.

## Commits

- `175873e` — `feat(02-06): add whole-foundation acceptance tracer`
