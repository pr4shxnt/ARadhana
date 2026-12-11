---
phase: "02"
slug: postgresql-relational-foundation
status: validated
nyquist_compliant: true
wave_0_complete: true
created: "2026-12-10"
---

# Phase 2 validation strategy

Audited against completed plans, summaries, test files and the fresh 2026-12-11 regression results: 41/41 foundation, 17/17 retained server and 25/25 browser tests passed. The command map below is now verified coverage rather than a proposed execution contract. No tests or implementation needed changes.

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
| 02-01-01 | tracer | DB-01 | T-02-01/02/03/SC | passed |
| 02-01-02 | tracer runtime | DB-01 | T-02-01/03 | passed |
| 02-01-03 | `npm --prefix server run build:postgres && npm --prefix server run test:postgres -- --testNamePattern tracer` | DB-01/05 | T-02-02 | passed |
| 02-02-01 | tracer + explicit ownership decision | DB-02 | T-02-04 | passed — explicit fresh-start decision |
| 02-02-02 | `npm --prefix server run build:postgres && npm --prefix server run test:postgres -- --testNamePattern integrity` | DB-02/03/04 | T-02-04/05 | passed |
| 02-02-03 | Intermediate nonempty selections: ledger journey, ledger reward, ledger importstate; final integrity\|ledger | DB-02/03 | T-02-06 | passed |
| 02-03-01 | migrations | DB-05 | T-02-07 | passed |
| 02-03-02 | seeds content | DB-06 | T-02-08 | passed |
| 02-03-03 | `npm --prefix server run build:postgres && npm --prefix server run test:postgres -- --testNamePattern "migrations\|seeds"` | DB-05/06 | T-02-08/09 | passed |
| 02-04-01 | import inventory | DB-07 | T-02-10/11 | passed |
| 02-04-02 | import convert | DB-04/07 | T-02-12 | passed |
| 02-04-03 | import inventory\|import convert | DB-07 | T-02-11 | passed |
| 02-05-01 | import roundtrip | DB-07 | T-02-13/15 | passed |
| 02-05-02 | import recovery | DB-07 | T-02-14 | passed |
| 02-05-03 | `npm --prefix server run build:postgres && npm --prefix server run test:postgres -- --testNamePattern import` | DB-07 | T-02-13/15 | passed |
| 02-06-01 | acceptance | DB-01–07 | T-02-16/17 | passed |
| 02-06-02 | acceptance + concrete source/target decision | DB-07 | T-02-16/18 | checkpoint pending |
| 02-06-03 | Full PG + legacy gate in plan; selected-source pg:import and reconciliation/recovery | DB-01–07 | T-02-16/17/18 | passed |

## Infrastructure prerequisites

- [x] Pinned reviewed pg/drizzle drivers and scoped build/test/CLI scripts.
- [x] Separate staging root, explicit runtime config, fixture provisioning/ownership and public bootstrap/shutdown tracer.
- [x] Test prerequisites fail before unsafe writes; explicit safe Mongo fixture selection for synthetic import.
- [x] CLI cwd/environment isolation and bounded command execution proven before domain expansion.

## Manual-only verification

Account/session ownership and ID/token policy must be reviewed before the full schema; proposed defaults do not constitute user approval of an irreversible data transformation. The user explicitly confirmed no retained data to migrate and authorized a fresh start; actual-source rehearsal is not applicable and synthetic results are not represented as actual-source acceptance. Any anomaly remediation or cutover requires its own concrete decision. Physical-phone validation remains Phase 6 scope.

## Validation sign-off

- [x] Per-task automated checks or explicit prerequisite/checkpoint are mapped.
- [x] Every DB-01–07 acceptance criterion has planned evidence.
- [x] No three consecutive tasks omit automated verification.
- [x] All missing scripts/tests are created before first invocation.
- [x] Source-preservation and owned-cleanup assertions cross real database boundaries.
- [x] Results recorded only after execution; fresh 44/44 foundation tests passed.

Approval: verified 2026-12-11 against actual test files and successful execution. All 18 tasks have automated selections or an automated prerequisite plus explicit decision checkpoint; planned tests, scripts and result counts must be verified during execution. See COVERAGE.md for the complete source/edge/prohibition audit.

Plan review revision: plan 01/02 scope budgets and task 02-02-03 intermediate graph batches bound the dense slices without removing entities. Every later plan consumes 02-PATTERNS.md and its exact source/fixture/seed/documentation analog contract. All automated command conjunctions use executable `&&`. Checkpoints 02-02-01 and 02-06-02 explicitly fail on missing decisions as well as nonzero/empty/skipped prerequisite tests; automation never substitutes for those approvals.

## Validation Audit

2026-12-11: No coverage gaps remain in selected fresh-start scope. Original 18 task mappings are verified; ownership and fresh-start decisions are explicit user responses. After review fixes, 44/44 foundation cases across 12 files passed (236.58s), including new non-mutating probe, timestamp, projection-mutation, later-activity cleanup and output-alias regressions. Earlier retained server/browser baselines passed 17/17 and 25/25. No new implementation changes were made by this coverage audit.
