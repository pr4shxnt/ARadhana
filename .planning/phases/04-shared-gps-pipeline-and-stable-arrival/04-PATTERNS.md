# Phase 4 Implementation Patterns

## Established Local Analogs

- **Deterministic sensor replay harness:** `client/tests/helpers/sensors.ts` and `client/tests/sensors.spec.ts` (Phase 1) already inject timestamped geolocation samples (`atMs` replay clock distinct from `sampleTimestamp`), error codes (`PERMISSION_DENIED`, `POSITION_UNAVAILABLE`, `TIMEOUT`), and lifecycle/cleanup checks. Extend these traces rather than creating a parallel mock system.
- **Session generation & cleanup discipline:** `sessionGenerationRef` and effect disposal flags in `client/src/pages/PathfinderPage.tsx` (from Plan `01-04`). Every watch, reconnect timer, stale-fix timer, and socket callback must guard against retired generations.
- **Shared server geofence math:** `server/src/lib/proximity.ts` (`haversineDistanceMeters`, `bearingDegrees`, `DEFAULT_VISIT_THRESHOLD_METERS`). Keep client local guidance math consistent with server Haversine/bearing formulas.

## New Phase 4 Module Boundaries

| Module | Responsibility | Pure / Imperative |
|---|---|---|
| `client/src/lib/tracking/enu.ts` | WGS84 ↔ local East/North meters projection, Haversine distance, forward bearing | Pure math (unit-testable in Vitest/Node & browser) |
| `client/src/lib/tracking/gpsFilter.ts` | Sample validation, staleness/accuracy/jump rejection, bounded ENU filter preserving raw metadata | Pure stateful processor |
| `client/src/lib/tracking/arrivalState.ts` | Quality-gated entry, dwell timer, and separate exit hysteresis state machine | Pure stateful processor (explicit clock `nowMs` input) |
| `client/src/lib/tracking/localGuidance.ts` | Versioned route snapshot + local distance/bearing calculation + seq-guarded server reconciliation | Pure stateful processor |
| `client/src/lib/tracking/gpsSession.ts` | Single owned `navigator.geolocation.watchPosition`, stale-fix watchdog, WS reconnect/ticket loop, non-replay confirm guard | Imperative session controller with `dispose()` |
| `server/src/ws/pathfinder.ts` | Validated `location` frames (`seq`, `accuracy`, `sampleTimestamp`), fix-age/accuracy enforcement at `confirm_visit`, per-connection coalescing queue | Server WebSocket handler |

## Explicit Anti-Patterns to Prevent

1. **Never keep `gps-new-camera`'s internal geolocation watch active** alongside `gpsSession.ts` — one application-owned watch must feed both navigation and AR camera positioning.
2. **Never report filtered output with lower uncertainty than `rawAccuracyMeters`** — filtering reduces jitter, not absolute GNSS error.
3. **Never inflate reward/confirmation radius** to compensate for noisy GPS — entry/confirmation stays `<= thresholdMeters`; only the *exit* threshold uses hysteresis (`thresholdMeters + exitHysteresisMeters`).
4. **Never replay a queued `confirm_visit` automatically after a socket reconnect** — user must confirm against a fresh accepted fix.
