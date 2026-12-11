# PostgreSQL Source Inventory, Conversion, and Rehearsal Contract

This document defines the source-preserving extraction, anomaly, privacy, and reconciliation rules for migrating legacy MongoDB data into the isolated PostgreSQL foundation schema (`DB-04`, `DB-07`).

> **Status notice:** Synthetic rehearsal evidence proves the tooling works end-to-end against owned test fixtures. It does **not** substitute for an explicitly authorized actual-source rehearsal. No application cutover, source mutation, or deployment is performed in Phase 2.

## Synthetic vs. Actual-Source Boundaries

`--probe-readonly` now fails closed without connecting or writing: safe effective-principal verification is not implemented. Use an immutable complete export for retained-source acceptance. Direct Mongo extraction without this flag only records a declared consistency window; it does not prove the principal lacks write privileges. The historical read-only-principal examples below therefore do not execute until non-mutating privilege verification is implemented; no source write is ever used as a permission probe.

On 2026-12-11 the operator explicitly confirmed: **"No data to migrate; authorize fresh PostgreSQL start"**. Checkpoint `02-06-02` is therefore resolved for a fresh start. Retained-source inventory, reconciliation and recovery are not applicable to this selected launch dataset; they were not performed or inferred from synthetic tests. The import tooling and its synthetic preservation/recovery tests remain available if retained data is selected later, at which point the actual-source authorization contract below applies again.

- **Synthetic tests:** Use an isolated loopback MongoDB test database selected explicitly via `ARADHANA_TEST_MONGO_URI` (matching `/^\/aradhana_baseline_test(?:_[a-z0-9]+)*$/`) and an isolated PostgreSQL schema selected via `ARADHANA_TEST_POSTGRES_URL`. Neither reads `.env`, `DATABASE_URL`, or `MONGO_URI`.
- **Actual retained source:** Requires explicit operator selection of either:
  1. **Immutable complete JSON snapshot export (recommended):** Verified before and after parsing with SHA-256 (`readOnlyVerification: "immutable-snapshot-hash"`), guaranteeing zero write path to any live source database.
  2. **Explicit read-only MongoDB principal (`mode: "mongo"`):** Connected with the native `mongodb` driver (`autoIndex: false`, no legacy EFC/Mongoose model imports), an explicit `consistencyMethod` (`maintenance-window` or `read-only-replica`), optional write-denial verification (`probeReadOnly: true`), and before/after full-database digest verification that aborts if any collection mutates during extraction.

## Privacy and Redaction Rules

- Import output paths must name distinct **new** files. Existing paths, including source snapshot aliases through symlinks/hardlinks, are rejected before extraction or target writes. Report and private snapshot writers use exclusive creation; choose new report filenames on reruns.

- **Private snapshot artifacts (`writePrivateSnapshot`):** Preserve sensitive source fields (`password`, `refreshToken`, `resetToken`, `verifyToken`, `token`) so target accounts retain exact historical credentials/tokens, written strictly with owner-only `0600` file permissions in `0700` parent directories.
- **Redacted reports (`buildRedactedReport`):** Never emit password hashes, refresh/reset/verify/session tokens, or credentialed database URIs. Secret field presence is summarized only as counts per collection.

## Source-to-Target Mapping Obligations

Account `createdAt`/`updatedAt` values are preserved in target account columns when present and independently reconciled. Every known source record is also preserved verbatim in a private `SourceArchive` record, including timestamps of other domain entities; those source times remain audit data rather than being silently substituted for target lifecycle timestamps.

| Source Collection | Target Table(s) | Preservation & Validation Rules |
|---|---|---|
| `users` | `users`, `legacymaps`, `milestoneobservations` | Unique email within `users`; `milestones[]` preserved as `milestoneobservations` (never arbitrarily joined by name). |
| `admins` | `admins`, `legacymaps` | Separate identity scope per approved `SEPARATE` policy; same email across `users` and `admins` is allowed. |
| `roles` | `roles`, `legacymaps` | Unique role name; permissions array preserved. |
| `sessions` | `sessions`, `legacymaps` | `userId` resolved strictly to XOR (`User` or `Admin`); matches in both (`AMBIGUOUS_SESSION_OWNER`) or neither (`DANGLING_SESSION_OWNER`) block promotion. |
| `visitingplaces` | `places`, `legacymaps` | Whole-string numeric `lat`/`long` parsing (`[-90,90]` / `[-180,180]`); `visitor_count` reconciled against durable `place_complete` awards. |
| `visitingroutes` | `waypoints`, `legacymaps` | Whole-string numeric `coordinates.{lat,long}`, nonnegative integer `index` unique per place; equal coordinates at distinct orders remain separate rows. |
| `quizzes` / `quizes` | `quizes`, `questions`, `options`, `legacymaps`, `sourcearchives` | Unique per place, exactly 5 valid questions with >=2 non-empty options and valid `correct_index`. |
| `userprogresses` | `progresses`, `progresssteps`, `visits`, `legacymaps`, `sourcearchives` | Unique `(user, place)`; every step's `route_id` must belong to that place with matching `route_index`; visited steps seed lifetime `visits`. |
| `quizattempts` | `quizattempts`, `legacymaps`, `sourcearchives` | Unique `(user, quiz)`; stored `correct_count` checked against quiz snapshot without rewriting history. |
| `arpoints` | `wallets`, `redemptions`, `rewardevents`, `visits`, `legacymaps`, `sourcearchives` | Unique wallet per user; `sum(entries.points)` must equal `total >= 0` without balancing adjustments; `redeem` `ref_id` preserved verbatim as opaque `request_key`; quiz awards require an existing `QuizAttempt`. |

## Fail-Closed Anomaly Policy

Any blocking anomaly (`promotable: false`) stops target promotion before writes:
- `UNKNOWN_COLLECTION`: Unrecognized source collection (archived with provenance; requires explicit mapping/exclusion decision).
- `INVALID_PLACE_RECORD` / `INVALID_WAYPOINT_RECORD` / `DUPLICATE_WAYPOINT_ORDER`: Malformed coordinate strings, out-of-bounds values, or invalid/duplicate waypoint orders.
- `AMBIGUOUS_SESSION_OWNER` / `DANGLING_SESSION_OWNER`: Session owner cannot be uniquely mapped under `SEPARATE` ownership.
- `QUIZ_ATTEMPT_SCORE_MISMATCH` / `ORPHAN_QUIZ_AWARD`: Stored quiz history inconsistent with quiz questions or missing attempt record.
- `WALLET_BALANCE_MISMATCH` / `WALLET_NEGATIVE_OR_INVALID_BALANCE` / `VISITOR_COUNT_MISMATCH`: Stored totals or visitor counts disagree with ledger history.

Operators resolve anomalies by inspecting the private snapshot and choosing an explicit remediation plan; the converter never silently mutates source history or invents compensating ledger entries.

## Guarded Rehearsal Command (`pg:import`)

The root script `npm --prefix server run pg:import -- ...` invokes `server/postgres/scripts/import.mjs` → `tsx src/import/run.ts` with a clean environment (never inheriting `.env`, `DATABASE_URL`, or `MONGO_URI`) and redacts URI credentials from stdout/stderr.

### Inventory-Only Mode (Zero Target Writes)

```bash
npm --prefix server run pg:import -- \
  --mode inventory \
  --source-kind retained \
  --source-snapshot /secure/path/snapshot.json \
  --report-out /path/to/inventory-report.json
```

Or from a verified read-only MongoDB principal during a declared consistency window:

```bash
npm --prefix server run pg:import -- \
  --mode inventory \
  --source-kind retained \
  --source-mongo "mongodb://readonly_user:pass@127.0.0.1:27017/<db>" \
  --source-id "<explicit-source-label>" \
  --consistency maintenance-window \
  --probe-readonly \
  --private-snapshot-out /secure/path/private-snapshot.json \
  --report-out /path/to/inventory-report.json
```

- Exits `0` only when zero blocking anomalies exist; exits `2` when blocking anomalies are reported (writing the redacted report for operator review).

### Rehearsal Mode (Owned Migrated Target + Full Reconciliation)

```bash
npm --prefix server run pg:import -- \
  --mode rehearsal \
  --source-kind retained \
  --source-snapshot /secure/path/private-snapshot.json \
  --target-pg "postgresql://127.0.0.1:55432/aradhana_pg_test?options=-c%20search_path%3Daradhana_pg_test_<32hex>" \
  --report-out /path/to/rehearsal-report.json
```

- Refuses writes if any blocking anomaly exists, if `--target-pg` fails ownership/loopback checks, if `--source-mongo` equals `--target-pg`, or if the destination contains unowned non-seeded rows.
- Uses EFC `defineTable` models and `transaction()` so every target row and its `LegacyMap` row commit atomically.
- Runs independent post-apply reconciliation (`reconcileTarget`) checking every entity count, complete `LegacyMap` coverage, ordered progress steps/questions/options/attempt snapshots, per-user and global `earned`/`redeemed`/`balance` sums, `visitor_count` vs. durable `place_complete` events, `SourceArchive`/`MilestoneObservation` counts, and post-import source digest equality.
- Sets `verified: true` only when every check passes, and sets `actualSourceAcceptance: true` only when `verified === true` AND `--source-kind retained`. Synthetic rehearsals always report `sourceKind: "synthetic"` and `actualSourceAcceptance: false`.

## Recovery, Retry, and Restore Runbook

1. **Preserve evidence by default:** Failed runs roll back the failing step transaction, leave the source database untouched, and update `importmanifests.status = 'failed'` with `provenance.failedStep`, `failureCode`, and `failureMessage`.
2. **Idempotent rerun / resume:** Re-running `pg:import --mode rehearsal` with the **identical** immutable snapshot reuses existing `LegacyMap` target UUIDs (verifying `recordHash` equality) and finishes remaining steps without duplicating rows, visits, redemptions, or reward events.
3. **Competing runs & killed workers:** An active PostgreSQL advisory lock (`pg_try_advisory_lock`) and manifest lease (`provenance.leaseExpiresAt`) reject competing workers (`CONCURRENT_IMPORT_ACTIVE` / `ACTIVE_IMPORT_LEASE`). After a worker crash, once the advisory lock disconnects and the lease expires, a recovery run resumes deterministically.
4. **Changed source snapshot:** If the source digest changes (`SOURCE_SNAPSHOT_CHANGED`), reuse of the destination is blocked. Provision a fresh owned PostgreSQL schema, run `pg:efc migrate`, and import the new immutable snapshot cleanly.
5. **Owned-row cleanup:** On a rehearsal schema, `cleanupImportOwnedRows(targetUrl, sourceId, originalConversionPlan)` requires the original immutable plan and one matching manifest. It freezes table writes, independently reconciles all source-derived projections, then deletes the unchanged import graph in reverse FK order while preserving seeded content. Missing snapshot, changed records or later activity refuses the entire transaction without deleting rows. Failed/partial imports require inspection and resume before this cleanup is available. No database is dropped.

## Phase 3 Cutover Handoff

Before Phase 3 migrates runtime application endpoints onto PostgreSQL:
- Complete the Plan `02-06` retained-source rehearsal (or record explicit operator authorization/blockers in `docs/postgresql-rehearsal-report.md`).
- Retain `legacymaps` for Phase 3 opaque-ID compatibility adapters where legacy 24-hex identifiers may appear in client bookmarks or tokens.
- Keep `sourcearchives` and `milestoneobservations` read-only for audit traceability; never synthesize wallet credits from profile milestone observations.
