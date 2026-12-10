---
phase: 02-postgresql-relational-foundation
plan: "02"
subsystem: database
tags: [postgresql, efc, schema, constraints, integrity, migrations]
requires:
  - phase: 02-01
    provides: Isolated EFC PostgreSQL bootstrap, owned-schema fixtures, and guarded migration CLI
provides:
  - Approved separate User/Admin identity schema with XOR-owned Session and Role tables
  - Ordered numeric Place, Waypoint, Quiz, Question, and Option schema with validated SQL checks
  - Normalized resettable Progress/ProgressStep separated from lifetime Visit, QuizAttempt, Wallet, Redemption, RewardEvent, and ImportState tables
affects: [02-03, 02-04, 02-05, 02-06]
tech-stack:
  added: []
  patterns: [separate-account-xor-session, deferred-quiz-answer-fk, composite-owner-kind-fks, entity-qualified-legacy-map]
key-files:
  created:
    - server/postgres/src/model/Identity.ts
    - server/postgres/src/model/Content.ts
    - server/postgres/src/model/Journey.ts
    - server/postgres/src/model/Rewards.ts
    - server/postgres/src/model/ImportState.ts
    - server/postgres/src/migrations/20261210000200_identity_content.ts
    - server/postgres/src/migrations/20261210000300_journeys_rewards.ts
    - server/postgres/tests/helpers/schema.ts
    - server/postgres/tests/integrity.test.ts
    - server/postgres/tests/ledger.test.ts
    - .planning/phases/02-postgresql-relational-foundation/02-02-task2-red.json
    - .planning/phases/02-postgresql-relational-foundation/02-02-task3-red.json
  modified:
    - docs/postgresql-foundation.md
    - server/postgres/tests/tracer.test.ts
key-decisions:
  - Selected SEPARATE User/Admin ownership with Session XOR owner FKs, unique email within each account scope, no email merge, UUID internal IDs, and entity-qualified legacy mappings.
  - Separated resettable Progress/ProgressStep from lifetime Visit, QuizAttempt (with preserved ordered question snapshot), Wallet, Redemption, and RewardEvent tables.
  - Used explicit 63-byte-safe index name `sourcearchives_record_ordinal_key` so PostgreSQL identifier truncation cannot cause EFC `generate --verify` drift.
requirements-completed: [DB-02, DB-03]
requirements-partial: [DB-04]
coverage:
  - id: D1
    description: Approved account/session ownership and identity/content SQL and model integrity
    requirement: DB-02
    verification:
      - kind: integration
        ref: server/postgres/tests/integrity.test.ts
        status: pass
    human_judgment: false
  - id: D2
    description: Database-enforced FKs, NOT NULL, checks, and compound uniqueness across journey, reward, and import-state tables
    requirement: DB-03
    verification:
      - kind: integration
        ref: server/postgres/tests/ledger.test.ts
        status: pass
    human_judgment: false
  - id: D3
    description: Finite bounded numeric coordinates and per-place unique nonnegative waypoint ordering
    requirement: DB-04
    verification:
      - kind: integration
        ref: server/postgres/tests/integrity.test.ts#coordinates
        status: pass
    human_judgment: false
actuals:
  tokens: 38946
  tasks: 3
  commits: 6
commits: 6
plan_head_before: 10ad0cf30fa7a3fb57996dc83c715532c2037709
plan_head_after: c20c87364d01306722a1939f57c4d22887c42328
duration: approximately 24min
completed: 2026-12-10
status: complete
---

# Phase 2 Plan 2: Relational Domain Schema and Database Integrity Summary

**All 20 domain and import-state tables, composite ownership/kind foreign keys, bounded numeric coordinate/order checks, and permanent reward/history identities pass real PostgreSQL raw-SQL and native EFC model regressions with zero migration drift.**

## Accomplishments

- Recorded the explicitly selected **SEPARATE** account ownership policy in `docs/postgresql-foundation.md` (`50fe614`): `User` and `Admin` remain distinct tables with per-table email uniqueness, `Session` enforces exactly-one-owner XOR via nullable restrictive FKs and SQL check, internal IDs are UUIDs, and legacy IDs map through entity-qualified typed FKs.
- Implemented `Identity.ts` and `Content.ts` plus tightened migration `20261210000200_identity_content.ts` (`d1e43a9`): finite bounded numeric coordinates (`lat ∈ [-90, 90]`, `long ∈ [-180, 180]`), per-place unique nonnegative waypoint `index` allowing equal coordinates at distinct orders, and ordered 5-question quizzes with deferred option/answer foreign key checks.
- Implemented `Journey.ts`, `Rewards.ts`, and `ImportState.ts` plus tightened migration `20261210000300_journeys_rewards.ts` (`d42ec4b`, `c20c873`): resettable `Progress`/`ProgressStep` tied to exact `(place, waypoint, index)` without owning lifetime `Visit` or `QuizAttempt` (with SQL-verified 5-question ordered snapshot scoring), `Wallet`/`Redemption`/`RewardEvent` with mutually exclusive typed target FKs and sign/once-ever unique indexes allowing repeated catalog redemptions under distinct `request_key`, and `ImportManifest`/`LegacyMap`/`SourceArchive`/`MilestoneObservation` with entity-qualified typed FKs and provenance.

## Task Commits

1. Task `02-02-01`: `50fe614` — record approved separate account ownership in `docs/postgresql-foundation.md`.
2. Task `02-02-02` RED: `4aecd2a` — specify relational account/content graph (`02-02-task2-red.json`).
3. Task `02-02-02` GREEN: `d1e43a9` — enforce relational identity and ordered content integrity.
4. Task `02-02-03` RED: `29e6b16` — specify permanent journey, reward, and import identities (`02-02-task3-red.json`).
5. Task `02-02-03` GREEN: `d42ec4b` — enforce normalized journey, reward, and import-state integrity.
6. Task `02-02-03` drift fix: `c20c873` — give `SourceArchive` unique index an explicit 63-byte-safe name (`sourcearchives_record_ordinal_key`) and update `tracer.test.ts` expected table/migration counts.

## Verification

| Command | Result |
|---|---|
| `npm --prefix server run build:postgres` | Pass (strict NodeNext TypeScript) |
| `npm --prefix server run test:postgres -- --testNamePattern "integrity\|ledger"` | Pass: `14/14` (`5` integrity + `9` ledger), `0` skipped, `43.59s` |
| `npm --prefix server run test:postgres -- --testNamePattern "tracer cli"` | Pass: `2/2` selected (`migrate` twice, `generate --verify`, `sync --dry-run --exit-code`, `22` tables, `3` migrations, normal boot with `autoSync: false`), `10.07s` |

## Deviations from Plan

- **[Rule 1 — PostgreSQL 63-byte identifier limit]** EFC's auto-generated index name `sourcearchives_manifest_entity_source_record_section_ordinal_key` was 64 bytes, causing PostgreSQL to truncate it to 63 bytes and making `efc db generate --verify` report drift. Fixed by specifying explicit index name `sourcearchives_record_ordinal_key` in `ImportState.ts` and `20261210000300_journeys_rewards.ts` (`c20c873`).
- **[Rule 2 — Partial requirement accounting]** `DB-04` remains partial until Plan `02-04` completes whole-string coordinate parsing and malformed-source rejection on import.

## Next Plan Readiness

Ready for Plan `02-03` (`migrations.test.ts`, reusable `catalog.ts`, and repeatable non-destructive sample content & admin seeds).

## Self-Check: PASSED

All schema models, tightened migrations, and tests exist and pass against real owned PostgreSQL schemas with `generate --verify` and `sync --dry-run --exit-code` green.
