---
phase: 04-shared-gps-pipeline-and-stable-arrival
plan: "03"
subsystem: pathfinder-gps-session
tags: [gps-session, single-watch, ar-camera-bridge, recovery-ui, playwright]
requires:
  - phase: 04-01
    provides: Pure ENU GPS filter, dwell/hysteresis arrival state, and local guidance
  - phase: 04-02
    provides: Validated, sequenced, coalesced server WS pathfinder
provides:
  - Single-watch `GpsSession` controller (`client/src/lib/tracking/gpsSession.ts`) owning the sole `navigator.geolocation.watchPosition`, stale-fix watchdog, and bounded-backoff WS reconnect loop
  - Controlled AR camera bridge removing `gps-new-camera="gpsMinDistance: 3"` from `PathfinderPage.tsx` so AR.js never spawns a competing geolocation watch
  - Non-occluding HUD recovery banners for permission denied, signal unavailable, timeout, stale fix, degraded accuracy, and reconnecting states
  - Playwright verification of single-watch restart hygiene, stalled/out-of-order WS local guidance, dwell/hysteresis boundary stability, stale-fix watchdog, and non-replay reconnect (`client/tests/sensors.spec.ts`, 28/28 passed)
affects: [04-04, 05-01, 05-02, 06-01]
key-files:
  created:
    - client/src/lib/tracking/gpsSession.ts
  modified:
    - client/src/pages/PathfinderPage.tsx
    - client/src/store/api/visitingPlaceApi.ts
    - client/tests/helpers/sensors.ts
    - client/tests/sensors.spec.ts
requirements-completed: [GPS-01, GPS-03, GPS-05, GPS-06]
duration: ~10m
completed: 2026-12-11
---

# Phase 04 Plan 03: Single-Watch GpsSession, AR Camera Bridge & Recovery UI Summary

**Replaced dual competing geolocation watches and silent error callbacks in Pathfinder with a single shared `GpsSession` feeding local guidance, the controlled AR camera bridge, sequenced WS telemetry, and visible recovery banners.**

## Verification

- `npm --prefix client run lint -- --max-warnings 0`: **PASS**
- `npm --prefix client run test:lint`: **PASS**
- `npm --prefix client run test:typecheck`: **PASS**
- `npm --prefix client run build`: **PASS (468ms)**
- `npm --prefix client run test:unit`: **5/5 PASS (85ms)**
- `npm --prefix client run test:baseline` (Playwright): **28/28 PASS (28.9s)**
