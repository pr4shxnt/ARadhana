# PostgreSQL Source Inventory, Conversion, and Rehearsal Contract

This document defines the source-preserving extraction, anomaly, privacy, and reconciliation rules for migrating legacy MongoDB data into the isolated PostgreSQL foundation schema (`DB-04`, `DB-07`).

> **Status notice:** Synthetic rehearsal evidence proves the tooling works end-to-end against owned test fixtures. It does **not** substitute for an explicitly authorized actual-source rehearsal. No application cutover, source mutation, or deployment is performed in Phase 2.

## Synthetic vs. Actual-Source Boundaries

- **Synthetic tests:** Use an isolated loopback MongoDB test database selected explicitly via `ARADHANA_TEST_MONGO_URI` (matching `/^\/aradhana_baseline_test(?:_[a-z0-9]+)*$/`) and an isolated PostgreSQL schema selected via `ARADHANA_TEST_POSTGRES_URL`. Neither reads `.env`, `DATABASE_URL`, or `MONGO_URI`.
- **Actual retained source:** Requires explicit operator selection of either:
  1. **Immutable complete JSON snapshot export (recommended):** Verified before and after parsing with SHA-256 (`readOnlyVerification: "immutable-snapshot-hash"`), guaranteeing zero write path to any live source database.
  2. **Explicit read-only MongoDB principal (`mode: "mongo"`):** Connected with the native `mongodb` driver (`autoIndex: false`, no legacy EFC/Mongoose model imports), an explicit `consistencyMethod` (`maintenance-window` or `read-only-replica`), optional write-denial verification (`probeReadOnly: true`), and before/after full-database digest verification that aborts if any collection mutates during extraction.

## Privacy and Redaction Rules

- **Private snapshot artifacts (`writePrivateSnapshot`):** Preserve sensitive source fields (`password`, `refreshToken`, `resetToken`, `verifyToken`, `token`) so target accounts retain exact historical credentials/tokens, written strictly with owner-only `0600` file permissions in `0700` parent directories.
- **Redacted reports (`buildRedactedReport`):** Never emit password hashes, refresh/reset/verify/session tokens, or credentialed database URIs. Secret field presence is summarized only as counts per collection.

## Source-to-Target Mapping Obligations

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
