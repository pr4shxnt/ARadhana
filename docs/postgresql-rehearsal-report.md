# PostgreSQL Foundation Acceptance & Rehearsal Report

**Date:** 2026-12-11
**Phase:** `02-postgresql-relational-foundation` (Plan `02-06`)
**Actual-Source Rehearsal (`DB-07`):** **NOT APPLICABLE — operator authorized fresh PostgreSQL start (`02-06-02` resolved)**

> **Scope decision:** On 2026-12-11 the user explicitly answered **"No data to migrate; authorize fresh PostgreSQL start"**. No retained-source records, credentials or snapshots were read. DB-07's retained-data rehearsal is not applicable to this authorized fresh start; synthetic tests remain evidence of import tooling only and never become actual-source acceptance. No application cutover, source mutation or deployment occurred in Phase 2.

## 1. Automated Composite Regression Gate (10/10 Passed)

### Fresh-start revalidation — 2026-12-11

After the user passed UAT, required source review identified five preservation defects in dormant import tooling. All five were repaired and verified: non-mutating permission checks, exclusive source-safe outputs, account timestamps/full archives, complete persisted projections, and cleanup refusal after later activity. See `02-REVIEW-FIX.md` for commits and regressions. Full affected foundation rerun passed **44/44 tests across 12 files in 236.58s**, with staging build passing; retained server/browser source was unchanged and its earlier **17/17 + 25/25** results remain valid (**86 total cases**). No retained dataset was touched.

All ten commands below were rerun successfully after recreating the isolated PostgreSQL cluster and synthetic MongoDB service (`127.0.0.1:55433`). Foundation: **41/41** tests in **190.08s**, server baseline: **17/17** in **4.43s**, browser baseline: **25/25** in **59.9s**; no skipped tests. Both server builds, inventory verification, client lint (zero warnings), test lint, test typecheck and client production build passed. The client build emitted the existing >500 kB chunk-size advisory; browser error-path tests deliberately logged vendor-load failures. These are not a zero-warning build claim. Raw local logs are under `/tmp/aradhana-pg-phase02/`; no private retained data is present.

The table below preserves the earlier run's individual command timings; they are historical, not timings measured by this revalidation. The remaining UAT step is human review of this report and the fresh-start scope decision, not another retained-source selection.

Executed against local PostgreSQL 18 (`127.0.0.1:55432`, parent database `aradhana_pg_test` via `ARADHANA_TEST_POSTGRES_URL`) and an isolated ephemeral loopback MongoDB (`127.0.0.1:27018`, `ARADHANA_TEST_MONGO_URI=mongodb://127.0.0.1:27018/aradhana_baseline_test`, cleaned up on exit):

| Step | Command | Result | Details | Duration |
|---|---|---|---|---|
| 1 | `npm --prefix server run test:postgres` | PASS | 10/10 files, 41/41 tests passed (0 skipped) | 157s |
| 2 | `npm --prefix server run build:postgres` | PASS | `tsc -p postgres/tsconfig.json` (0 errors) | 3s |
| 3 | `npm --prefix server run build` | PASS | Legacy EFC prod build (0 errors) | 4s |
| 4 | `node scripts/verify-baseline-inventory.mjs` | PASS | 76 endpoints / 21 UI actions verified | <1s |
| 5 | `npm --prefix client run lint -- --max-warnings 0` | PASS | 0 errors, 0 warnings | 10s |
| 6 | `npm --prefix client run test:lint` | PASS | 0 lint errors in test suites | 1s |
| 7 | `npm --prefix client run test:typecheck` | PASS | TypeScript strict check passed | 3s |
| 8 | `npm --prefix client run build` | PASS | Vite production bundle built | 9s |
| 9 | `npm --prefix server run test:baseline` | PASS | 1/1 file, 17/17 server baseline tests | 6s |
| 10 | `npm --prefix client run test:baseline` | PASS | 25/25 Playwright browser & sensor tests | 41s |

## 2. Synthetic Whole-Foundation Acceptance Tracer (`tests/acceptance.test.ts`)

Proved end-to-end on a fresh owned PostgreSQL schema (`aradhana_pg_test_<32hex>`) and a fresh owned synthetic MongoDB database (`aradhana_baseline_test_<32hex>`):

- **Migration:** `pg:efc migrate` applied all 3 migrations (`foundation_probe`, `identity_content`, `journeys_rewards`) creating 22 tables and 100% validated constraints.
- **Idempotent Seeds:** `pg:efc seed content` ran twice (`2` places, `15` waypoints, `2` quizzes preserved); `pg:efc seed admin` ran twice (`1` admin preserved, password redacted from stdout/stderr).
- **Guarded Import (`pg:import --mode rehearsal --source-kind synthetic`):**
  - Mapped all 10 legacy collections (`12` `LegacyMap` rows: `1` User, `1` Admin, `1` Session, `1` Role, `1` Place, `3` Waypoints including equal-coordinate distinct orders, `1` Quiz + `5` Questions + `15` Options, `1` Progress + `3` ProgressSteps, `3` Visits, `1` QuizAttempt, `1` Wallet, `1` Redemption, `5` RewardEvents, `1` MilestoneObservation, `SourceArchive` rows).
  - Reconciled global financials (`earned = 90`, `redeemed = 30`, `balance = 60` matching `wallets.total`) and `visitor_count = 1` matching durable `place_complete` events.
  - Emitted `sourceKind: "synthetic"`, `actualSourceAcceptance: false`, `verified: true`, wrote `0600` private snapshot, and omitted all password hashes and tokens from stdout/stderr/report.
- **Rerun Idempotency:** Second `pg:import` run returned `applyMode: "idempotent_reuse"` reusing the same manifest ID with zero duplicate rows/events/maps.
- **Catalog & Drift:** `assertValidCatalog` verified 22 tables and 0 unvalidated constraints; `pg:efc generate --verify` and `pg:efc sync --dry-run --exit-code` exited `0` (zero drift).
- **Source Preservation:** Independent post-import MongoDB SHA-256 digest matched pre-import digest identically.
- **Recovery & Failure Proof (`tests/import-recovery.test.ts`):** Verified competing-run lock/lease rejection, expired-lease killed-worker resume, injected mid-transaction rollback (`roles:mid`, `places:after`, `ledger:mid`) with deterministic resume, changed-snapshot refusal, and owned-only cleanup preserving seeded content.

## 3. Resolved Data Decision (`02-06-02` / `DB-07`)

The operator confirmed there is no data to migrate and authorized a fresh PostgreSQL start. The following retained-source procedures remain reference instructions for a future retained-data selection; neither was executed against an actual source. Such a selection requires renewed source/target authorization and reconciliation before promotion.

### Option A (Recommended): Immutable Complete Export Snapshot

1. Export the retained MongoDB database to an owner-only (`0600`) JSON snapshot file following the `SnapshotFilePayload` schema (`{ sourceId, capturedAt, consistencyMethod: "immutable-export", collections: { ... } }`).
2. Run inventory-only first (zero PostgreSQL writes):
   ```bash
   npm --prefix server run pg:import -- \
     --mode inventory \
     --source-kind retained \
     --source-snapshot /secure/path/retained-snapshot.json \
     --report-out /tmp/retained-inventory-report.json
   ```
3. Review blocking anomalies (must be `0` or resolved through an explicit approved decision).
4. Provision a fresh owned rehearsal schema in PostgreSQL, run `pg:efc migrate`, and execute the rehearsal:
   ```bash
   npm --prefix server run pg:import -- \
     --mode rehearsal \
     --source-kind retained \
     --source-snapshot /secure/path/retained-snapshot.json \
     --target-pg "<explicit-owned-rehearsal-schema-url>" \
     --report-out /tmp/retained-rehearsal-report.json
   ```

### Option B: Read-Only MongoDB Principal + Declared Consistency Window

1. Ensure the retained MongoDB instance is reachable with a verified read-only principal and an agreed consistency window (`maintenance-window` or `read-only-replica`).
2. Run inventory-only with `--probe-readonly` and `--private-snapshot-out` (`0600`):
   ```bash
   npm --prefix server run pg:import -- \
     --mode inventory \
     --source-kind retained \
     --source-mongo "<explicit-readonly-mongo-uri>" \
     --source-id "<retained-source-label>" \
     --consistency maintenance-window \
     --probe-readonly \
     --private-snapshot-out /secure/path/retained-private-snapshot.json \
     --report-out /tmp/retained-inventory-report.json
   ```
3. Rehearse into a separately owned migrated PostgreSQL rehearsal schema using the immutable private snapshot captured in step 2, update this report with the redacted actual-source reconciliation counts and recovery proof, and mark `DB-07` Complete.
