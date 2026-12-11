---
phase: 02-postgresql-relational-foundation
fixed_at: 2026-12-11
review_path: .planning/phases/02-postgresql-relational-foundation/02-REVIEW.md
iteration: 1
findings_in_scope: 5
fixed: 5
skipped: 0
status: all_fixed
---

# Phase 2: Code Review Fix Report

All five confirmed preservation findings were fixed in isolated worktree `rf-02-preservation`, tested there, then fast-forwarded into the main checkout. No retained source was read or modified; regressions used owned synthetic MongoDB and PostgreSQL fixtures. Existing unrelated setup edits were preserved. The temporary worktree and branch were removed after the merge.

## Fixed Issues

### CR-01: Read-only verification mutates a writable source

**Commit:** `b3e766c`
**Files:** `server/postgres/src/import/source.ts`, `server/postgres/tests/import-inventory.test.ts`, `docs/postgresql-import.md`
**Applied fix:** Removed all source write probes. Requested principal verification now fails before connecting and directs the operator to an immutable export, because non-mutating effective-privilege verification is not implemented. Direct Mongo reads without the flag only report a declared consistency window. Real-Mongo regression reproduced the former digest mutation and now proves unchanged collections and digest on refusal.
**Status:** fixed: requires human verification (logic change; targeted regression green and independent verifier pending).

### CR-02: Import silently replaces source account timestamps

**Commit:** `6af6a18`
**Files:** `server/postgres/src/import/{apply,convert,reconcile}.ts`, `server/postgres/tests/import.test.ts`, `docs/postgresql-import.md`
**Applied fix:** Account clocks are updated with documented EFC `defineTable` existing-table views using explicit date fields and `timestamps:false`, inside the same EFC transaction as row/map creation. Normal lifecycle models continue managing their own clocks. Account dates are independently reconciled. All known source records are also archived verbatim, explicitly preserving other entities' historical timestamps as audit data. The source account clock regression failed before this fix and passed afterward.
**Status:** fixed: requires human verification (logic change; real PostgreSQL regression green and independent verifier pending).

### CR-03: Reconciliation accepts materially changed target records

**Commit:** `d8791e2`
**Files:** `server/postgres/src/import/reconcile.ts`, new `server/postgres/tests/import-projection.test.ts`
**Applied fix:** Reconciliation now compares actual persisted source-derived fields and references for every mapped entity, ordered questions/options/steps, visits, redemptions, typed award targets, archives and observations. Map manifest and source provenance are checked separately. Private field values are omitted from discrepancies. Eleven count/sum-preserving mutations across account credentials, permissions, roles, sessions, places, waypoints, redemptions, events, archives, observations and maps must fail both reconciliation and idempotent reuse. They reproduced the old false-positive and pass under the fix.
**Status:** fixed: requires human verification (logic change; semantic mutation regression green and independent verifier pending).

### CR-04: Import cleanup deletes later activity belonging to imported users

**Commit:** `d8308a3`
**Files:** `server/postgres/src/import/{apply,run}.ts`, `server/postgres/tests/import-recovery.test.ts`, `docs/postgresql-import.md`
**Applied fix:** Cleanup now requires the original immutable conversion plan and one matching manifest. It locks all domain/import tables against writes, reconciles the full target projection, and refuses all deletions on changed/later activity. The transaction rolls back on any subsequent FK restriction. Failed/partial imports require resume/inspection before cleanup. Regression added a later visit at a seeded waypoint: old code deleted it; fixed cleanup refuses and preserves it and the manifest. After removal of the test-owned later visit, unchanged import cleanup still succeeds and preserves seeded content.
**Status:** fixed: requires human verification (logic change; later-activity preservation regression green and independent verifier pending).

### CR-05: Output paths can overwrite the immutable source snapshot

**Commit:** `a977f12`
**Files:** `server/postgres/src/import/{source,run}.ts`, new `server/postgres/tests/import-output-safety.test.ts`, `docs/postgresql-import.md`
**Applied fix:** Every output is preflighted as a distinct new path before extraction/target mutation; existing paths and aliases are refused. Private snapshot writers use exclusive no-follow creation and fd-based permissions; reports use exclusive creation too. Same-path, symlink, hardlink and duplicate-output tests demonstrate refusal with original source bytes and mode unchanged. Reruns must select new output filenames.
**Status:** fixed: requires human verification (logic change; alias-preservation regression green and independent verifier pending).

## Verification

Verification ran inside the isolated worktree using a symlink to the existing installed server dependencies. The merged main checkout has the identical source tree for these changes.

- Each defect regression was run against the old implementation and failed for the expected preservation defect, then passed after its fix.
- `npm --prefix server run build:postgres` passed after each fix.
- `source /tmp/aradhana-pg-phase02/test.env; npm --prefix server run test:postgres` after all fixes: **12/12 files, 44/44 tests passed, no skips**, **236.58s**. Raw local log: `/tmp/aradhana-pg-phase02/preservation-foundation-tests.log`.
- `git diff --check` passed.
- Server/browser baselines were not rerun by this fixer because application runtime/frontend code was unchanged; the parent has fresh earlier 17/17 and 25/25 results.

## Skipped Issues

None. No finding was accepted as risk or deferred to hide an unresolved preservation flaw. Final independent verification/security classification belongs to the orchestrator.
