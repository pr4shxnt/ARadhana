---
phase: 02-postgresql-relational-foundation
plan: "04"
subsystem: database
tags: [postgresql, mongodb, source-inventory, conversion, privacy, fail-closed]
requires:
  - phase: 02-postgresql-relational-foundation
    provides: Migrated 22-table relational schema, validated catalog constraints, and idempotent seeds from Plan 02-03
provides:
  - Explicit read-only MongoDB and immutable JSON snapshot extraction boundary with before/after SHA-256 consistency checks
  - Complete collection, document, field, unknown-field, and secret-redacted inventory reporting
  - Pure strict legacy-to-PostgreSQL conversion covering all 10 source families under SEPARATE identity ownership with fail-closed anomaly reporting
  - Operator contract documentation covering snapshot safety, privacy permissions (0600), entity mapping, and anomaly dispositions
affects: [02-05, 02-06, phase-3-application-migration]
tech-stack:
  added: []
  patterns:
    - "Read-only extraction uses native mongodb driver without EFC legacy models, auto-index, or sync; before/after SHA-256 digests block on any mid-extraction mutation"
    - "Strict whole-string decimal coordinate parsing rejects null, empty, trailing junk, non-finite, and out-of-range coordinates; equal coordinates never merge distinct IDs"
    - "Secret-bearing fields remain preserved only in 0600 private snapshots and never appear in redacted reports or stdout"
    - "Fail-closed conversion emits machine-readable anomalies and refuses to produce a promotable plan whenever ambiguity, orphan references, malformed coordinates, duplicate histories, or unreconciled wallet/visitor counts occur"
key-files:
  created:
    - server/postgres/src/import/source.ts
    - server/postgres/src/import/inventory.ts
    - server/postgres/src/import/convert.ts
    - server/postgres/src/import/report.ts
    - server/postgres/tests/helpers/mongoSource.ts
    - server/postgres/tests/import-inventory.test.ts
    - server/postgres/tests/import-convert.test.ts
    - docs/postgresql-import.md
  modified: []
key-decisions:
  - "Reused the already-installed native mongodb driver from server/node_modules without introducing new dependencies or importing legacy Mongoose/EFC models."
  - "Treated all unknown collections and unknown document fields as explicit blocking anomalies (with full archive provenance records) rather than silently discarding data."
  - "Kept User.milestones as MilestoneObservation records and redemption ref strings as opaque preserved source references rather than guessing entity joins or parsing ObjectIds."
patterns-established:
  - "All source records carry entity-qualified source keys (source + entityType + sourceId) plus canonical record SHA-256 hashes for durable mapping in Plan 02-05."
  - "Reconciliation checks in pure conversion verify stored quiz attempt scores against question snapshots, wallet totals against entry sums, and place visitor_count against distinct place completion awards before any PG write is permitted."
requirements-completed: [DB-04]
duration: 18min
completed: 2026-12-10
---

# Phase 2 Plan 04: Read-Only Source Inventory & Strict Legacy Conversion Summary

**Built the source-preserving read-only Mongo/snapshot extraction boundary, redacted inventory reporting, strict pure conversion across all 10 legacy collections, and operator privacy/anomaly documentation — verified with 5/5 real-Mongo and conversion tests.**

## Performance

- **Duration:** ~18 min
- **Completed:** 2026-12-10
- **Tasks:** 3/3 (`02-04-01`, `02-04-02`, `02-04-03`)
- **Files created:** 8

## Accomplishments

- **02-04-01 (`source.ts`, `inventory.ts`, `mongoSource.ts`, `import-inventory.test.ts`):**
  - Implemented `extractFromMongo` (native `mongodb` driver, `readOnly` probe support, declared snapshot consistency window, before/after SHA-256 snapshot digest verification) and `extractFromSnapshotFile` (immutable JSON export reader with SHA-256 integrity validation).
  - Implemented `writePrivateSnapshot` enforcing `0o600` file permissions and `redactUri` stripping credentials from any logged or reported URI.
  - Implemented `inventorySnapshot` detecting every collection (known and unknown), exact document counts, known vs. unknown fields, per-collection canonical digests, and redacted counts of secret-bearing fields (`password`, `token`, `resetPasswordToken`, `refreshToken`, etc.).
  - Verified against a real owned UUID-suffixed MongoDB database (`aradhana_baseline_test_<uuid>`) selected solely via `ARADHANA_TEST_MONGO_URI`: absent/unsafe URI rejected, mid-extraction mutation detected and rejected, unknown collections/fields surfaced, original bytes unchanged.
- **02-04-02 (`convert.ts`, `report.ts`, `import-convert.test.ts`):**
  - Implemented `parseCoordinate` (whole-string decimal validation, finite bounds `lat ∈ [-90, 90]`, `lng ∈ [-180, 180]`, rejecting empty/null/trailing junk/NaN/Infinity/out-of-range).
  - Mapped all 10 legacy families (`users`, `admins`, `sessions`, `roles`, `places`, `waypoints`, `quizes`, `progresses`, `quizattempts`, `arpoints`) under the approved `SEPARATE` ownership policy while preserving exact timestamps, ordinals, password hashes, embedded histories, equal-coordinate distinct places/waypoints, opaque redemption references, `MilestoneObservation` records, and `SourceArchive` provenance.
  - Enforced fail-closed anomaly detection for malformed coordinates, fractional/negative/duplicate waypoint order, mismatched `route_index`/place references, ambiguous/orphan session owners, duplicate progress/attempt/award/wallet identities, quiz score mismatches against stored question snapshots, wallet balance discrepancies, `visitor_count` discrepancies, and unknown collections/fields.
- **02-04-03 (`docs/postgresql-import.md`, `import-inventory.test.ts`):**
  - Documented synthetic vs. retained-source contracts, read-only vs. immutable-export snapshot modes, `0600` private storage rules, redacted report schema, entity-qualified mapping table, and fail-closed manual remediation policy.
  - Verified privacy regression proving passwords, JWTs, reset tokens, and Mongo credentials never appear in redacted reports while remaining intact in `0o600` private snapshots.

## Verification

- `npm --prefix server run build:postgres` — passed (0 TypeScript errors).
- `npm --prefix server run test:postgres -- --testNamePattern "import inventory|import convert"` against isolated ephemeral MongoDB (`ARADHANA_TEST_MONGO_URI=mongodb://127.0.0.1:27018/aradhana_baseline_test`) — **5/5 passed** (`tests/import-convert.test.ts` 2/2, `tests/import-inventory.test.ts` 3/3; duration 4.65s).

## Commits

- `7c5f972` — `feat(02-04): implement read-only source inventory, strict conversion, and privacy contract`

## Remaining Prerequisites for DB-07

- Durable transactional apply, reconciliation, retry/recovery, and guarded `pg:import` CLI will be built and proven against synthetic sources in Plan `02-05`.
- Actual retained-source selection and rehearsal remain pending the human authorization checkpoint in Plan `02-06`; `DB-07` stays Pending until that real-source rehearsal succeeds.
