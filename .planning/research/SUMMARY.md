# Project Research Summary

**Project:** ARadhana — Reliable Navigation and PostgreSQL
**Domain:** Existing mobile-browser heritage navigation and rewards
**Researched:** 2026-12-10
**Confidence:** HIGH for PostgreSQL support and code findings; MEDIUM for tracking improvements until field validation

## Executive Summary

EFC 0.12.1 already supports the relational target through `defineTable`, PostgreSQL drivers, real foreign keys, relations, transaction-aware model calls and migration tooling. The migration needs relational design and application/data conversion, not another framework upgrade. The code currently uses cross-referenced documents and embedded progress/ledger arrays with race-prone multi-write operations.

AR/GPS reliability is a separate workstream. Share accepted sensor state, calculate guidance locally, validate timestamped telemetry on the server and stabilize arrival before tuning heading/rendering. A browser visual-anchor experiment should establish whether a landmark can support more stable close-range media; GPS smoothing alone cannot establish that capability.

## Key Findings

### Recommended Stack

Retain EFC 0.12.1, React/Vite/RTK Query and Redis/BullMQ. Introduce PostgreSQL with `pg` and `drizzle-orm`, using `defineTable` as the final relational API. Keep PostGIS optional until an indexed spatial use case exists.

### Expected Features

Must-have: compatible tours/auth/admin flows on PostgreSQL, referential integrity, one-time visit/quiz awards, conditional and retry-safe redemptions, responsive local navigation, stable arrival, visible degraded states and repeatable migration evidence.

Should-have: deterministic sensor replay, query/frame diagnostics, a representative visual-anchor experiment and fallback.

Defer: native rewrite, universal SLAM support, unrelated scaffold completion and queue replacement.

### Architecture Approach

Separate sensor acquisition, accepted estimates, local navigation, AR presentation and transport. Keep business rules server-authoritative. Model history as relational events with database uniqueness and atomic wallet changes. Use bounded session state and route-version invalidation to remove repeated reads from the hot path.

### Critical Pitfalls

1. `defineModel` refs on PostgreSQL are not foreign keys; choose `defineTable`.
2. Auto-sync is not proof of validated FKs/NOT NULL; inspect and test tightened migrations.
3. Mongo-to-UUID reference conversion must include embedded history and account ownership.
4. Transactions alone do not fix stale arithmetic; use conditional writes and idempotency.
5. GPS quality and smooth presentation are separate; preserve uncertainty and sample age.
6. Image/marker/WebXR support and real phone behavior must be tested, not assumed.

## Implications for Roadmap

1. **Verified baseline:** document existing contracts, close lint errors and add regression coverage before replacement.
2. **Relational foundation:** establish PostgreSQL, target entities, constraints, replayable migrations, safe seeds and conversion rehearsal.
3. **Application and business consistency:** port queries/scripts/DTOs, validate retained journeys, make visit/quiz/reward operations atomic and complete cutover rehearsal.
4. **Location and arrival:** shared quality-gated pipeline, immediate local guidance, fresh/ordered server telemetry and robust arrival state.
5. **AR orientation and presentation:** unify compass conventions, tune filters/render scheduling/media and evaluate visual anchoring with fallback.
6. **Integrated validation:** complete routes on real phones, measure quality/latency/frame behavior and verify migration recovery/release criteria.

### Phase Ordering Rationale

Baseline evidence limits accidental migration regressions. Relational constraints precede transactional business logic. Sensor quality precedes animation tuning. Device release evidence combines all paths and must distinguish deterministic tests from actual field results.

### Research Flags

- Phase 2: account/session ownership, complete ID mapping, source-data inventory, migrations with native constraints and PostgreSQL service provisioning.
- Phase 3: account refresh/cookie continuity, conditional writes, idempotency, reconciliation and any raw SQL transaction boundary.
- Phase 4: filter selection and thresholds from captured traces; stale-fix/reconnect policy.
- Phase 5: orientation math for actual held-phone poses and visual tracking support/performance.
- Phase 6: selected Android/iPhone browser matrix and real-device access.

## Confidence Assessment

| Area | Confidence | Evidence |
|------|------------|----------|
| EFC PostgreSQL API | High | Installed 0.12.1 guides, table/database reference and feature matrix |
| Current code risks | High | Direct source inspection and prior build/lint/runtime checks |
| Data-conversion scope | Medium | Models inspected; production/source datasets not inventoried |
| Proposed tracking tuning | Medium | Authoritative sensor/AR docs; no physical phone measurements |
| Visual anchoring feasibility | Medium | APIs exist; representative landmark/device trial pending |

## Sources

### Primary

- Installed EFC docs: `server/node_modules/express-file-cluster/dist/docs/guides/which-api.md` and `server/node_modules/express-file-cluster/dist/docs/api-reference/table.md`, plus the database, relations, migrations, feature-matrix and testing guides in the same documentation tree.
- Repository source and `.planning/codebase/` map.
- [AR.js location documentation](https://ar-js-org.github.io/AR.js-Docs/location-based/)
- [AR.js image tracking](https://ar-js-org.github.io/AR.js-Docs/image-tracking/)
- [Geolocation specification](https://www.w3.org/TR/geolocation/)
- [Device orientation specification](https://www.w3.org/TR/orientation-event/)
- [One Euro research paper](https://gery.casiez.net/publications/CHI2012-casiez.pdf)

### Capability Reference

- [WebXR capability detection](https://developer.mozilla.org/en-US/docs/Web/API/XRSystem/isSessionSupported)
- [PostGIS distance query](https://postgis.net/docs/ST_DWithin.html)

Research was performed sequentially in the current session using the approved scope; no separate researcher-agent result is claimed.
