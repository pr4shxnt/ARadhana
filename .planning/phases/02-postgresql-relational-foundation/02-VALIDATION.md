---
phase: "02"
slug: postgresql-relational-foundation
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-12-10"
---

# Phase 2 validation strategy

This is a future execution contract. No PostgreSQL schema, test, migration, seed or import result is claimed to exist or pass yet. Exact task selections below are created before their first invocation by the owning tasks.

## Test infrastructure

Reuse installed Vitest in a separate PostgreSQL staging process/root (`server/postgres/`, proposed). Task 02-01-01 creates server/postgres/vitest.config.ts, tsconfig.json, efc.config.ts and the `test:postgres`/`build:postgres` scripts before use. Do not mix legacy Mongo model registration with new defineTable definitions. Owned fixtures require explicit guarded targets, command timeouts, complete cleanup and fail-closed missing-service behavior. Import tests also require an owned synthetic Mongo source; retained source access must be read-only and explicit.

## Sampling rate

- After each implementation task: run its named nonempty targeted suite.
- After each plan: run all established foundation suites affected by it.
- Before phase acceptance: run the complete foundation suite, migration verification/drift/catalog checks, both legacy builds, zero-warning client lint, existing server and browser baselines.
- Target quick feedback under 60 seconds after provisioning; measure during execution. Composite full gates may take longer. No watch mode, arbitrary waits, skipped required suites or pass-with-no-tests.

## Requirement verification map

| Requirement | Required boundary/evidence | Proposed command |
|---|---|---|
| DB-01 | Safe-target guard; public EFC boot; real numeric write/read; bounded pool; shutdown and registry isolation | `npm --prefix server run test:postgres -- --testNamePattern tracer` |
| DB-02 | All domain families represented with inferred table types, real refs and explicit account ownership | `npm --prefix server run test:postgres -- --testNamePattern integrity` |
| DB-03 | Model and direct SQL negatives for FKs, NOT NULL, enums/checks and compound uniqueness; validated catalog | integrity suite |
| DB-04 | Finite numeric coordinate bounds, strict legacy parsing, nonnegative integer place-unique ordering | integrity and import suites |
| DB-05 | Clean replay twice, rollback/replay, EFC generate --verify, dry-run drift exit 0, catalog constraints | migrations suite |
| DB-06 | Seeds twice around existing activity and configured admin; IDs/hash/history/balances preserved | seeds suite |
| DB-07 | Source inventory, all references mapped, anomaly stops, source hashes unchanged, counts/history/balances reconciled, failure/retry/recovery | import suite plus separately labeled real-source rehearsal report |

## Wave 0 requirements

## Per-task command map

All commands use `npm --prefix server run test:postgres -- --testNamePattern <selection>` unless shown otherwise. Task 02-01-01 creates this finite serial runner before its first use. Explicit owned PG target is required for all PG suites; source/import tests additionally require an explicit owned safe Mongo fixture URL. `build:postgres` is also created in 02-01-01. All statuses remain pending.

| Task | Selection/command | Requirement | Threat refs | Status |
|---|---|---|---|---|
| 02-01-01 | tracer | DB-01 | T-02-01/02/03/SC | pending |
| 02-01-02 | tracer runtime | DB-01 | T-02-01/03 | pending |
| 02-01-03 | `npm --prefix server run build:postgres && npm --prefix server run test:postgres -- --testNamePattern tracer` | DB-01/05 | T-02-02 | pending |
| 02-02-01 | tracer + explicit ownership decision | DB-02 | T-02-04 | checkpoint pending |
| 02-02-02 | `npm --prefix server run build:postgres && npm --prefix server run test:postgres -- --testNamePattern integrity` | DB-02/03/04 | T-02-04/05 | pending |
| 02-02-03 | Intermediate nonempty selections: ledger journey, ledger reward, ledger importstate; final integrity\|ledger | DB-02/03 | T-02-06 | pending |
| 02-03-01 | migrations | DB-05 | T-02-07 | pending |
| 02-03-02 | seeds content | DB-06 | T-02-08 | pending |
| 02-03-03 | `npm --prefix server run build:postgres && npm --prefix server run test:postgres -- --testNamePattern "migrations\|seeds"` | DB-05/06 | T-02-08/09 | pending |
| 02-04-01 | import inventory | DB-07 | T-02-10/11 | pending |
| 02-04-02 | import convert | DB-04/07 | T-02-12 | pending |
| 02-04-03 | import inventory\|import convert | DB-07 | T-02-11 | pending |
| 02-05-01 | import roundtrip | DB-07 | T-02-13/15 | pending |
| 02-05-02 | import recovery | DB-07 | T-02-14 | pending |
| 02-05-03 | `npm --prefix server run build:postgres && npm --prefix server run test:postgres -- --testNamePattern import` | DB-07 | T-02-13/15 | pending |
| 02-06-01 | acceptance | DB-01–07 | T-02-16/17 | pending |
| 02-06-02 | acceptance + concrete source/target decision | DB-07 | T-02-16/18 | checkpoint pending |
| 02-06-03 | Full PG + legacy gate in plan; selected-source pg:import and reconciliation/recovery | DB-01–07 | T-02-16/17/18 | pending |

## Infrastructure prerequisites

- [ ] Pinned reviewed pg/drizzle drivers and scoped build/test/CLI scripts.
- [ ] Separate staging root, explicit runtime config, fixture provisioning/ownership and public bootstrap/shutdown tracer.
- [ ] Test prerequisites fail before unsafe writes; explicit safe Mongo fixture selection for synthetic import.
- [ ] CLI cwd/environment isolation and bounded command execution proven before domain expansion.

## Manual-only verification

Account/session ownership and ID/token policy must be reviewed before the full schema; proposed defaults do not constitute user approval of an irreversible data transformation. A selected retained source and separate destination are required for actual-source import rehearsal acceptance; synthetic success must not stand in for that evidence. Any anomaly remediation or cutover requires its own concrete decision. Physical-phone validation remains Phase 6 scope.

## Validation sign-off

- [ ] Per-task automated checks or explicit prerequisite/checkpoint are mapped.
- [ ] Every DB-01–07 acceptance criterion has planned evidence.
- [ ] No three consecutive tasks omit automated verification.
- [ ] All missing scripts/tests are created before first invocation.
- [ ] Source-preservation and owned-cleanup assertions cross real database boundaries.
- [ ] Future results remain pending until actually executed.

Approval: pending independent plan review and execution. All 18 tasks have automated selections or an automated prerequisite plus explicit decision checkpoint; planned tests, scripts and result counts must be verified during execution. See COVERAGE.md for the complete source/edge/prohibition audit.

Plan review revision: plan 01/02 scope budgets and task 02-02-03 intermediate graph batches bound the dense slices without removing entities. Every later plan consumes 02-PATTERNS.md and its exact source/fixture/seed/documentation analog contract. All automated command conjunctions use executable `&&`. Checkpoints 02-02-01 and 02-06-02 explicitly fail on missing decisions as well as nonzero/empty/skipped prerequisite tests; automation never substitutes for those approvals.
