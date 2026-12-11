---
phase: 02-postgresql-relational-foundation
reviewed: 2026-12-11T04:31:00Z
depth: standard
files_reviewed: 36
files_reviewed_list:
  - server/package.json
  - server/postgres/efc.config.ts
  - server/postgres/scripts/efc.mjs
  - server/postgres/scripts/import.mjs
  - server/postgres/src/index.ts
  - server/postgres/src/import/source.ts
  - server/postgres/src/import/inventory.ts
  - server/postgres/src/import/convert.ts
  - server/postgres/src/import/report.ts
  - server/postgres/src/import/run.ts
  - server/postgres/src/import/apply.ts
  - server/postgres/src/import/reconcile.ts
  - server/postgres/src/lib/catalog.ts
  - server/postgres/src/lib/seedContent.ts
  - server/postgres/src/model/FoundationProbe.ts
  - server/postgres/src/model/Identity.ts
  - server/postgres/src/model/Content.ts
  - server/postgres/src/model/Journey.ts
  - server/postgres/src/model/Rewards.ts
  - server/postgres/src/model/ImportState.ts
  - server/postgres/src/seeds/admin.ts
  - server/postgres/src/seeds/content.ts
  - server/postgres/src/migrations/20261210000100_foundation_probe.ts
  - server/postgres/src/migrations/20261210000200_identity_content.ts
  - server/postgres/src/migrations/20261210000300_journeys_rewards.ts
  - server/postgres/tests/helpers/target.ts
  - server/postgres/tests/helpers/schema.ts
  - server/postgres/tests/import.test.ts
  - server/postgres/tests/import-recovery.test.ts
  - server/postgres/tests/import-inventory.test.ts
  - server/postgres/tests/import-convert.test.ts
  - server/postgres/tests/acceptance.test.ts
  - server/postgres/tests/integrity.test.ts
  - server/postgres/tests/ledger.test.ts
  - server/postgres/tests/seeds.test.ts
  - server/postgres/tests/tracer.test.ts
findings:
  critical: 5
  warning: 0
  info: 0
  total: 5
  necessity: 0
status: issues_found
---

# Phase 2: Code Review Report

## Summary

Five concrete preservation/verification defects remain in the import tooling. The current operator explicitly selected a fresh start with no retained data, so these findings do not allege that any retained data has already been lost. They prevent treating the included import/recovery command as safe for a later retained-data rehearsal. The supplied 83/83 passing results were not rerun; the findings follow executable source paths those tests do not exercise. Generated migration SQL and supporting tests were checked for the contracts used by these paths, rather than treated as proof of complete preservation. No implementation files were modified.

## Narrative Findings (AI reviewer)

## Critical Issues

### CR-01: Read-only verification mutates a writable source

**Classification:** BLOCKER
**File:** `/home/niqqa/Documents/Codex/2026-12-10/doe/ARadhana/server/postgres/src/import/source.ts:185-195`
**Issue:** `--probe-readonly` executes `insertOne({ probe: true })` against `_import_readonly_probe` in the source database. If an operator accidentally supplies a writable principal, the record/collection is committed before extraction refuses, and nothing removes it. Inventory mode therefore changes the retained source precisely when its safety check fails. The catch also treats every error, including network/server errors, as proof that the principal denied writes.
**Fix:** Replace the write probe with non-mutating effective-privilege verification (or require an independently verified read-only principal and fail closed when it cannot be established). Never execute a source write as a safety probe. Distinguish authorization failure from transport failure. Add a regression asserting identical source collections/documents before and after a rejected writable-principal check.

### CR-02: Import silently replaces source account timestamps

**Classification:** BLOCKER
**File:** `/home/niqqa/Documents/Codex/2026-12-10/doe/ARadhana/server/postgres/src/import/apply.ts:467-481`
**Issue:** `ConvertedUser` and `ConvertedAdmin` retain `createdAt`/`updatedAt` (`convert.ts:25-58` and its account conversion), but both `User.create` and `Admin.create` omit them. EFC timestamps default to import time, so the synthetic account created on 2026-12-01 becomes an account created during the rehearsal while the report still says verified. Other domain creation paths also discard known source creation/update timestamps instead of preserving or explicitly archiving them. This changes historical account age and any chronology/reporting that uses those fields.
**Fix:** Preserve supported source timestamps explicitly using the documented EFC import/create mechanism or a transaction-bound native write, and carry source timestamps for the remaining mapped entities or explicitly archive them under a declared policy. Add target equality assertions and make reconciliation reject timestamp divergence.

### CR-03: Reconciliation accepts materially changed target records

**Classification:** BLOCKER
**File:** `/home/niqqa/Documents/Codex/2026-12-10/doe/ARadhana/server/postgres/src/import/reconcile.ts:358-393`
**Issue:** Redemption/event rows are selected but compared only by count, followed by per-user aggregate sums. Their identities, targets, labels, costs and timestamps are never matched to the planned entries. Changing a persisted redemption label/catalog ID or a reward event key/label leaves counts and financial sums unchanged and still passes reconciliation; `apply.ts:292-313` then returns `idempotent_reuse` for the changed destination. The same gate never compares user/admin/session/role contents, does not compare progress/attempt owner references, and checks archives/observations only by count (`reconcile.ts:463-484`). Editing an imported password or archive payload can therefore also pass the supposedly independent full verification.
**Fix:** Compare the complete persisted source-derived projection for every entity/reference and ordered archive entry, including per-event target identity and dates. Verify map provenance hashes as well as counts; hashes stored alongside unchanged maps do not prove current row contents. Add mutation tests that preserve counts and sums while altering one field/reference and require reconciliation and idempotent reuse to fail.

### CR-04: Import cleanup deletes later activity belonging to imported users

**Classification:** BLOCKER
**File:** `/home/niqqa/Documents/Codex/2026-12-10/doe/ARadhana/server/postgres/src/import/apply.ts:931-934`
**Issue:** `cleanupImportOwnedRows` derives imported user IDs and deletes **all** their reward events, redemptions and visits. Those child rows have no import-manifest membership filter. After importing alongside seeded tours, a new visit for an imported user at a seeded waypoint is a valid non-import row; cleanup deletes it because its user matches. A new redemption can be deleted in the same way. The checked schema marker and user LegacyMap do not establish ownership of later child activity, contradicting the function's owned-only cleanup contract.
**Fix:** Persist exact import membership for every created history row and delete only that membership, or fail closed before any deletion if history differs from the immutable manifest/snapshot. Preserve unknown/later rows and refuse deleting their parent instead of broadening deletion. Add a cleanup regression with post-import visits/redemptions/events and assert they survive or cleanup rolls back without changes.

### CR-05: Output paths can overwrite the immutable source snapshot

**Classification:** BLOCKER
**File:** `/home/niqqa/Documents/Codex/2026-12-10/doe/ARadhana/server/postgres/src/import/run.ts:136-139`
**Issue:** Neither `--report-out` nor `--private-snapshot-out` is checked against `--source-snapshot`, and both writers truncate an existing file. `pg:import --mode inventory --source-snapshot /private/source.json --report-out /private/source.json` reads the snapshot, overwrites it with a redacted report and returns success without a post-write source check. Aliased symlinks/hardlinks have the same effect. `writePrivateSnapshot` can also rewrite the input before a later hash check notices. An allegedly read-only inventory command can thus destroy its selected source artifact.
**Fix:** Validate source and output identities before any output write, including existing-file inode aliases; use exclusive no-follow output creation or another write strategy that cannot replace existing source artifacts. Reject duplicate output destinations. Add same-path and symlink/hardlink alias regressions that prove the source bytes and permissions remain unchanged after refusal.

---

Reviewer: GSD code reviewer. No source changes or tests executed during this review.
