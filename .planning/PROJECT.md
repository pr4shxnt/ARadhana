# ARadhana — Reliable Navigation and PostgreSQL

## What This Is

ARadhana is a mobile-browser heritage tour application for visitors at campuses and landmarks such as Orchid College and Pashupatinath. Visitors follow ordered GPS checkpoints, reveal camera-based media and models, complete quizzes, and earn/redeem points; administrators manage content and users.

This milestone improves the existing application: migrate persistence to PostgreSQL using EFC 0.12.1, make progress and rewards consistent, and make GPS/AR guidance steadier and more responsive.

## Core Value

A visitor can reliably reach and confirm the correct checkpoint, see its content, and receive the correct reward once.

## Requirements

### Validated

- ✓ Phase 2 PostgreSQL/EFC foundation: 22-table schema, bounded runtime, versioned migrations, integrity/catalog/drift checks and repeatable seeds.
- ✓ Synthetic import/reconciliation/recovery with five preservation fixes and 44/44 foundation cases. User approved fresh start (no data to migrate), passed UAT; canonical verification fresh/passed. No actual-source rehearsal claimed.

- ✓ Phase 1 baseline: zero-warning lint, both builds, 17 real HTTP/Mongo tests, 25 controlled-browser tests and exhaustive feature inventory; human editorial review approved — Phase 1.

- ✓ Existing React routing, RTK Query data layer and EFC file-based backend are present — code inspection.
- ✓ EFC 0.12.1 boots with explicit configuration; server/client production builds passed in this chat.
- ✓ Health, cookie-auth rejection, authenticated database reads and credentialed CORS passed local smoke checks.

These are implementation/baseline observations, not evidence that every existing product flow has been field-validated. Phone tracking, complete auth journeys and reward consistency still require verification.

### Active

- [ ] Port auth, admin, reporting and seed/repair code without breaking client contracts.
- [ ] Make checkpoint, quiz, award and redemption operations atomic and retry-safe under concurrent requests.
- [ ] Share accepted location state across AR, navigation and server telemetry.
- [ ] Improve heading handling, rendering, arrival stability, tracking-quality feedback and connection recovery.
- [ ] Evaluate visual anchoring at a landmark and retain a useful fallback on unsupported devices.
- [ ] Verify complete tours and tracking on real Android and iPhone browsers.

### Out of Scope

- Native mobile rewrite or guaranteed centimeter-level GPS positioning — browser/sensor constraints remain.
- New billing, OAuth, social, or reward-fulfilment integrations — not part of the requested reliability work.
- Completing every scaffolded admin/account feature — record placeholders and expose honest availability instead of expanding this milestone without need.
- Replacing Redis/BullMQ with pg-boss — supported by EFC, but unrelated to the required database migration.
- Installing PostGIS merely to compare against one known checkpoint — numeric coordinates and Haversine are sufficient for current navigation; revisit for indexed discovery/complex spatial work.
- Deployment or deletion of a source database during initialization — this request establishes planning artifacts.

## Context

- User asked for local setup, AR/GPS smoothness research, assessment of relational storage, an EFC update, then GSD initialization covering the findings.
- The user approved mapping and recommended settings: standard granularity, sequential execution, automatic decisions within authorized work, research, plan checks, verification and version-controlled planning.
- Current backend: EFC 0.12.1, MongoDB/Mongoose, BullMQ/Redis, cookie JWT auth and a custom ticket-authenticated WebSocket pathfinder.
- Current frontend: React 19, Vite 8, RTK Query, Tailwind 4 and vendored A-Frame/AR.js.
- Prior session changes remain uncommitted in setup/config/model files. Keep them intact and separate from GSD planning commits.
- Initial lint baseline was 9 errors and 2 warnings, with no application tests. Phase 1 resolved lint and added passing server/browser regression suites; no physical-device validation is implied.
- Server model arrays/enums and config were corrected during the EFC update; both builds passed afterwards.
- App and AR.js each watch location. Raw fixes travel to the server; distance/bearing depend on model queries and network responses.
- Server ignores reported GPS accuracy and has no fix-age policy; current arrival has one threshold.
- Reward/progress operations use separate read/modify/write updates; quiz award and attempt persistence are separate operations.
- Seed/repair scripts connect directly via mongoose. Re-seeding some routes deletes associated progress.
- Scaffolded endpoints include 2FA, session management, settings and password-change placeholders; README claims must not override code evidence.
- `.planning/codebase/` records the inspected baseline; `.planning/research/` records proposed changes and sources.

## Constraints

- **Framework:** Keep EFC 0.12.1 and use its installed `dist/docs/` as the API authority. `server/docs/` is a historical snapshot.
- **Storage:** PostgreSQL is the selected target. Prefer EFC `defineTable` for real relationships; a URL-only switch is not the complete migration.
- **Compatibility:** Preserve REST/WS behavior through adapters or explicitly tested client changes; keep identifier strings opaque to clients.
- **Data:** Never assume an existing source database is disposable. Inventory first; remap every reference and reconcile balances/counts before cutover.
- **Concurrency:** Transactions alone do not fix read/modify/write races. Require conditional writes, unique event keys and rollback tests.
- **Tracking:** Filtering can reduce jitter but cannot manufacture absolute accuracy or visual ground tracking from GPS.
- **Validation:** Desktop traces can test algorithms; real camera/compass performance requires physical phones and recorded evidence.
- **Workflow:** Initialization finishes ready to plan Phase 1; phase execution requires its own GSD command. No deployment is implied.

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| PostgreSQL with EFC `defineTable` | Domain relationships, constraints and transactional workflows fit relational storage | Foundation verified; runtime migration starts Phase 3 |
| Keep Redis/BullMQ | Existing email queue is independent of persistence migration | Selected |
| Explicit EFC runtime configuration | EFC 0.12.1 does not read application environment variables automatically | Implemented; smoke checks passed |
| Local guidance, server-authoritative rewards | Keep navigation responsive while preserving business validation | Planned |
| One accepted location pipeline | Avoid camera/navigation disagreement and duplicated filtering | Planned |
| Visual-anchor experiment with fallback | GPS-only objects cannot promise stable close-range placement | Planned experiment; no SDK selected |
| Standard, sequential GSD workflow | User selected option 1 with recommended settings | Approved 2026-12-10 |
| Inherit current model | Host-compatible Codex setting; no unsupported model aliases | Configured |

## Evolution

After each phase, update validated/active requirements, decisions, risks and the current product description. Mark a capability validated only with evidence. At milestone close, review the core value, deferred items, data-conversion status and device results; preserve the audit trail in requirements and verification documents.

---
*Last updated: 2026-12-11 after Phase 2 verification and human approval*
