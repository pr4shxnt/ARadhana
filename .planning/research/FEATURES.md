# Feature Research

**Domain:** Reliable heritage tours with relational progress/rewards
**Researched:** 2026-12-10
**Confidence:** HIGH for code/domain fit; MEDIUM for device-specific tuning

## Feature Landscape

### Table Stakes (Users Expect These)

| Capability | Complexity | Dependency |
|------------|------------|------------|
| Existing login, place selection, tours and admin content survive migration | High | Stable API contracts and relational adapters |
| Visit and quiz rewards are issued once under retries/concurrency | High | Unique event identity, transactions and conditional updates |
| Redemption cannot overspend and retry cannot duplicate a deduction | High | Balance condition and idempotency key |
| Guidance keeps responding without an HTTP/WS round-trip for each display update | Medium | Local route snapshot and location pipeline |
| Stationary GPS jitter does not repeatedly trigger arrival | Medium | Accuracy/freshness gating, dwell and hysteresis |
| Permission, tracking quality and disconnect states are visible | Medium | Explicit client session state |
| Migration preserves references, balances and meaningful history | High | Inventory, legacy-ID map and reconciliation |

### Differentiators (Competitive Advantage)

- Landmark image/marker alignment for close-up content; validate a representative scene before choosing a production integration.
- Adaptive heading/filtering that balances stationary jitter against turn/walking delay.
- Recorded sensor replay and query/render diagnostics to tune and verify changes reproducibly.

### Anti-Features (Commonly Requested, Often Problematic)

- Treat GPS averaging as proof of meter-level absolute accuracy.
- Increase completion radius automatically whenever reported accuracy worsens.
- Move AR rendering or compass animation into the database/WS round-trip.
- Force WebXR on all phones, or promise ground anchoring from GPS-only translation.
- Expand the migration into implementing all scaffolded account/admin features.

## Feature Dependencies

- Baseline contracts → relational model/migration design → API conversion → atomic business flows.
- Shared location samples → local bearing/distance → filtered AR translation → stable arrival telemetry.
- Heading-source selection/tilt correction → smoothing → display/render scheduling.
- Field-test evidence depends on deterministic traces and representative physical phones.

## MVP Definition

### Launch With (v1)

Retained product journeys on PostgreSQL, safe progress/reward transactions, responsive local navigation, stable arrival prompts, improved compass/render behavior, explicit degraded states, visual-anchor feasibility evidence and device verification.

### Add After Validation (v1.x)

Production image/marker tracking at more landmarks, richer nearby-place discovery and broader device coverage based on experiment results.

### Future Consideration (v2+)

Full SLAM/native tracking, PostGIS-backed discovery, queue consolidation, and completion of unrelated scaffolded features.

## Feature Prioritization Matrix

- P1: database consistency, migration compatibility, responsive tracking, reliable arrival.
- P2: performance instrumentation, visual-anchor prototype and fallback.
- P3: unrelated feature expansion.

## Sources

- `.planning/codebase/CONCERNS.md`: current implementation findings.
- [EFC relations](../../server/node_modules/express-file-cluster/dist/docs/guides/relations.md)
- [AR.js image tracking](https://ar-js-org.github.io/AR.js-Docs/image-tracking/)
- [WebXR capability detection](https://developer.mozilla.org/en-US/docs/Web/API/XRSystem/isSessionSupported)
