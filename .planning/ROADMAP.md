# Roadmap: ARadhana Reliability and PostgreSQL

## Overview

Improve the existing heritage-tour application through six sequential phases: establish a verified baseline; build the PostgreSQL relational foundation; migrate application journeys and transactional rewards; unify GPS and arrival behavior; stabilize compass/AR presentation; and validate complete tours on real phones. Preserve existing data and client contracts throughout. Initialization creates this roadmap; detailed executable plans are produced phase by phase.

## Phases

- [x] **Phase 1: Verified baseline** — Establish reproducible checks for existing application behavior and browser sensor inputs before migration and tracking changes. (completed 2026-12-10)
- [x] **Phase 2: PostgreSQL relational foundation** — Provide a reproducible relational schema, migrations, safe sample seeds and a verified source-data conversion rehearsal. (completed 2026-12-11)
- [x] **Phase 3: Application migration and consistent rewards** — Run retained application journeys on PostgreSQL and make progress, quiz and redemption effects atomic and retry-safe. (completed 2026-12-11)
- [x] **Phase 4: Shared GPS pipeline and stable arrival** — Provide responsive local guidance from one quality-aware location source and reliable server-validated checkpoint arrival. (completed 2026-12-11)
- [x] **Phase 5: Compass and AR stability** — Improve held-phone orientation and media presentation, and establish a viable visual-anchor strategy with fallback. (completed 2026-12-11)
- [ ] **Phase 6: Integrated tour and device validation** — Establish evidence that PostgreSQL-backed tours and tracking improvements work together and can be released and recovered safely. *(2/3 plans complete; paused at blocking human checkpoint 06-02-02 for physical Android & iPhone field trials)*

## Phase Details

### Phase 1: Verified baseline
**Goal:** Establish reproducible checks for existing application behavior and browser sensor inputs before migration and tracking changes.
**Depends on:** Nothing (first phase)
**Requirements:** BASE-01, BASE-02, BASE-03
**Design changes:** None.
**Success Criteria:**
1. Both builds and client lint pass with the existing violations addressed.
2. The retained auth/content/access-control baseline has automated checks, and placeholder endpoints are clearly inventoried.
3. Recorded sensor inputs and controlled error/cleanup scenarios run repeatably without a physical phone.
**Plans:** 4/4 plans complete; verification and human review passed.

Plans:
**Wave 1**
- [x] 01-01-PLAN.md — Real server contracts and safe database fixtures

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 01-02-PLAN.md — Browser test infrastructure and auth tracer

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 01-03-PLAN.md — Narrow lint repairs with behavioral regression checks

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 01-04-PLAN.md — Sensor replay, lifecycle checks and final baseline evidence
**Planning notes:** Contract tests, lint fixes and trace fixtures; no database migration in this phase.

### Phase 2: PostgreSQL relational foundation
**Goal:** Provide a reproducible relational schema, migrations, safe sample seeds and a verified source-data conversion rehearsal.
**Depends on:** Phase 1
**Requirements:** DB-01, DB-02, DB-03, DB-04, DB-05, DB-06, DB-07
**Presentation scope:** Database tooling only; no browser changes.
**Success Criteria:**
1. A clean PostgreSQL instance can be configured, migrated and seeded using documented EFC commands.
2. Database tests reject orphan/duplicate/invalid domain records and verify required fields and validated constraints.
3. Coordinates and waypoint ordering obey the target schema.
4. Repeating seeds preserves existing activity; import rehearsal reports ID mappings, reconciliation results and recovery steps.
**Plans:** 6/6 complete; UAT 11/11 passed, canonical verification 18/18 fresh/passed, zero open security threats. Five preservation review fixes passed 44/44 foundation cases; unchanged baselines passed 17/17 server +25/25 browser. Fresh-start scope explicitly approved; no actual-source rehearsal claimed. Completed 2026-12-11.

Plans:
- [x] 02-01-PLAN.md — Isolated PostgreSQL bootstrap, safe fixtures and guarded CLI
- [x] 02-02-PLAN.md — Ownership decision and relational integrity schema
- [x] 02-03-PLAN.md — Migration replay, catalog checks and nondestructive seeds
- [x] 02-04-PLAN.md — Read-only inventory and strict legacy conversion
- [x] 02-05-PLAN.md — Durable import, reconciliation and recovery
- [x] 02-06-PLAN.md — Full regression gate passed; fresh-start decision resolves retained-source checkpoint (no actual source applicable)
**Planning notes:** Choose account ownership, legacy-ID/UUID mapping and migration tightening before generating schema; keep source data intact.

### Phase 3: Application migration and consistent rewards
**Goal:** Run retained application journeys on PostgreSQL and make progress, quiz and redemption effects atomic and retry-safe.
**Depends on:** Phase 2
**Requirements:** APP-01, APP-02, APP-03, TXN-01, TXN-02, TXN-03, TXN-04
**UI hint:** yes
**Success Criteria:**
1. Existing client journeys and REST/WS contracts work through PostgreSQL-backed APIs and ported operational scripts.
2. Concurrent visit/quiz requests create one eligible award and a consistent corresponding event/attempt.
3. Concurrent redemptions cannot overspend; retrying a request returns its existing result without a second deduction.
4. Balances reconcile to event history and injected failures roll back related writes; reports use bounded relational queries.
**Plans:** 6/6 complete; all 7 Phase 3 requirements (APP-01..03, TXN-01..04) verified on real PostgreSQL 18 (30/30 test:pg, 44/44 test:postgres, 25/25 Playwright baseline, zero Mongoose in server/src/). Completed 2026-12-11.

Plans:
- [x] 03-01-PLAN.md — PostgreSQL runtime cutover, defineTable models, opaque IDs and auth/user flows
- [x] 03-02-PLAN.md — Places, waypoints, progress and WebSocket migration with DTO adapters
- [x] 03-03-PLAN.md — Atomic checkpoint visits, permanent visits and once-ever awards across resets
- [x] 03-04-PLAN.md — Atomic quiz submissions, conditional idempotent redemptions and rollback proof
- [x] 03-05-PLAN.md — Bounded relational reporting, leaderboard, analytics and query-count evidence
- [x] 03-06-PLAN.md — Operational scripts port, zero-mongoose verification and cutover regression gate
**Planning notes:** Final application cutover follows rehearsal; transaction tests must exercise real database concurrency.

### Phase 4: Shared GPS pipeline and stable arrival
**Goal:** Provide responsive local guidance from one quality-aware location source and reliable server-validated checkpoint arrival.
**Depends on:** Phase 3
**Requirements:** GPS-01, GPS-02, GPS-03, GPS-04, GPS-05, GPS-06
**UI hint:** yes
**Success Criteria:**
1. AR translation, local distance/bearing and telemetry consume the same accepted sample stream with one managed geolocation watch.
2. Stale/inaccurate/impossible samples are handled visibly and are not used to grant completion.
3. Network delay and reordered messages cannot regress guidance or authorize against an obsolete fix.
4. Boundary replay demonstrates dwell/hysteresis without prompt chatter, and interruption/reconnect/session teardown cases recover cleanly.
**Plans:** 4/4 complete; all 6 Phase 4 requirements (GPS-01..06) verified (5/5 unit traces, 28/28 Playwright, 32/32 server PG/WS). Completed 2026-12-11.

Plans:
- [x] 04-01-PLAN.md — Pure ENU GPS filter, local guidance and dwell/hysteresis arrival traces
- [x] 04-02-PLAN.md — Server WS location validation, fix-age/accuracy policy and coalesced ordering
- [x] 04-03-PLAN.md — Single-watch GpsSession, AR camera bridge removal of duplicate watch and recovery UI
- [x] 04-04-PLAN.md — GPS pipeline evidence report and full Phase 4 regression gate
**Planning notes:** Tune filter/arrival policy using Phase 1 traces; preserve raw metadata and separate display easing from reward validation.

### Phase 5: Compass and AR stability
**Goal:** Improve held-phone orientation and media presentation, and establish a viable visual-anchor strategy with fallback.
**Depends on:** Phase 4
**Requirements:** AR-01, AR-02, AR-03, AR-04, AR-05
**UI hint:** yes
**Success Criteria:**
1. Compass handles tilt, screen rotation, angle wrap and preferred-source/fallback selection consistently.
2. Filtering and frame scheduling demonstrate a measured jitter/response tradeoff without sensor-frequency React rerenders.
3. Repeated waypoint/media transitions release previous resources and avoid accumulating frame loops.
4. A representative visual-tracking prototype has documented stability/capability results and a working unsupported-device fallback.
**Plans:** 4/4 complete; all 5 Phase 5 requirements (AR-01..05) verified (10/10 unit traces, 33/33 Playwright, 32/32 server PG/WS). Completed 2026-12-11.

Plans:
- [x] 05-01-PLAN.md — Tilt/rotation-compensated compass math, source arbitration and time-aware smoothing traces
- [x] 05-02-PLAN.md — Ref-driven HUD, A-Frame camera/video components and zero-rerender Playwright proof
- [x] 05-03-PLAN.md — Waypoint media preparation, Three.js/video GPU disposal and unoccluded exit controls
- [x] 05-04-PLAN.md — Vendored bundle audit, representative visual-anchor prototype and fallback verification
**Planning notes:** Evaluate the existing 0.8 camera setting against lower/time-aware smoothing; prototype visual tracking before committing to an SDK or universal browser promise.

### Phase 6: Integrated tour and device validation
**Goal:** Establish evidence that PostgreSQL-backed tours and tracking improvements work together and can be released and recovered safely.
**Depends on:** Phase 5
**Requirements:** VAL-01, VAL-02, VAL-03
**UI hint:** yes
**Success Criteria:**
1. Automated integrated tours, quizzes, redemption/reset and failure/concurrency cases pass with builds and lint.
2. Android and iPhone field sessions produce documented tracking/latency/frame-time results against selected budgets and the baseline.
3. Migration/import reconciliation and recovery are rehearsed; the runbook states supported features and remaining limitations.
4. Every v1 requirement links to verification evidence; missing physical-device access remains explicitly pending.
**Plans:** 2/3 plans complete (`06-01` VAL-01 verified, `06-03` VAL-03 verified); `06-02` paused at blocking human checkpoint `06-02-02` awaiting physical Android Chrome & iOS Safari field trials (`VAL-02` explicitly pending).

Plans:
- [x] 06-01-PLAN.md — Full-stack Playwright + PostgreSQL integrated tour, quiz, redemption and recovery suite
- [ ] 06-02-PLAN.md — Device/browser matrix, budgets and physical Android/iPhone field validation checkpoint *(06-02-01 done; 06-02-02 awaiting physical phones)*
- [x] 06-03-PLAN.md — Production release/recovery runbook and 31-requirement traceability matrix
**Planning notes:** Do not mark the milestone complete on build success alone or substitute demo mode for physical-device evidence.

## Progress

**Execution order:** 1 → 2 → 3 → 4 → 5 → 6. Plan execution is sequential. Each phase must satisfy its verification criteria before completion.

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Verified baseline | 4/4 | Complete    | 2026-12-10 |
| 2. PostgreSQL relational foundation | 6/6 | Complete    | 2026-12-11 |
| 3. Application migration and consistent rewards | 6/6 | Complete    | 2026-12-11 |
| 4. Shared GPS pipeline and stable arrival | 4/4 | Complete    | 2026-12-11 |
| 5. Compass and AR stability | 4/4 | Complete    | 2026-12-11 |
| 6. Integrated tour and device validation | 2/3 | Paused (VAL-02 physical devices) | — |

## Deferred Decisions

- Account/session ownership and legacy-ID compatibility: resolve during Phase 2 planning before table design.
- Filter model, thresholds, dwell/exit policy and telemetry rate: establish from trace evidence in Phase 4.
- Visual tracking engine and landmark target: select through the Phase 5 prototype.
- Actual device/browser matrix and quantitative release budgets: establish before Phase 6 trials; capture preliminary baselines earlier.
- Production migration target, source dataset and cutover authorization: establish through rehearsal, not during initialization.

---
*Last updated: 2026-12-11 after Phase 6 automated/runbook gates passed (`30/31` requirements verified; paused at physical-device checkpoint `VAL-02`)*
