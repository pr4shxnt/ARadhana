---
phase: 04-shared-gps-pipeline-and-stable-arrival
plan: "01"
subsystem: tracking-core
tags: [gps, enu, kalman, dwell, hysteresis, local-guidance, trace-benchmarks]
requires:
  - phase: 03-06
    provides: PostgreSQL application cutover and shared proximity baseline
provides:
  - Pure ENU projection, Haversine distance, and true-North bearing math (`client/src/lib/tracking/enu.ts`)
  - Validated 2D ENU Kalman GPS filter preserving raw metadata and never understating GNSS uncertainty (`client/src/lib/tracking/gpsFilter.ts`)
  - Quality-gated dwell & entry/exit hysteresis arrival state machine (`client/src/lib/tracking/arrivalState.ts`)
  - Versioned route snapshot local guidance engine with monotonic server `seq` protection (`client/src/lib/tracking/localGuidance.ts`)
  - Deterministic trace replay & boundary test suite (`client/tests/tracking/gps-pipeline.test.ts`) and documented threshold evidence (`docs/gps-pipeline.md`)
affects: [04-02, 04-03, 04-04, 05-01]
tech-stack:
  added: []
  patterns:
    - Native Node 22 `--experimental-strip-types --test` client unit runner (`client/scripts/run-unit-tests.mjs`)
    - Pure explicit-clock (`nowMs`) stateful tracking modules for byte-for-byte deterministic replay
key-files:
  created:
    - client/scripts/run-unit-tests.mjs
    - client/src/lib/tracking/enu.ts
    - client/src/lib/tracking/gpsFilter.ts
    - client/src/lib/tracking/arrivalState.ts
    - client/src/lib/tracking/localGuidance.ts
    - client/tests/tracking/gps-pipeline.test.ts
    - docs/gps-pipeline.md
  modified:
    - client/package.json
    - client/playwright.config.ts
    - client/tsconfig.tests.json
    - client/eslint.config.js
key-decisions:
  - "Filter operates in local East/North meters with `reportedAccuracyMeters = Math.max(rawAccuracyMeters, filterStdDevMeters)` so uncertainty is never falsely tightened."
  - "Entry threshold stays strictly `<= thresholdMeters`; hysteresis applies ONLY on exit (`thresholdMeters + exitHysteresisMeters`, default +5m) after sustained `dwellMs = 2000ms` with `accuracy <= 20m`."
  - "Authoritative server progress frames cannot overwrite fresher local distance/bearing when an accepted local fix exists, and older `seq` frames are rejected cleanly."
requirements-completed: [GPS-02, GPS-03, GPS-05]
duration: ~10m
completed: 2026-12-11
---

# Phase 04 Plan 01: Pure ENU GPS Filter, Local Guidance & Arrival State Summary

**Implemented and trace-benchmarked the pure ENU GPS filter, dwell/hysteresis arrival state machine, and versioned local guidance engine.**

## Measured Trace Results (`docs/gps-pipeline.md`)

- **Stationary multipath trace (40 samples @ 1 Hz, `acc=8m`):** `3.46m` raw RMS → **`0.67m` filtered RMS (`80.5%` reduction)**; `reportedAccuracyMeters` stays `>= 8.0m` on every sample.
- **Walking + 90° turn trace (`1.4 m/s`, `acc=6m`):** **`2.43m` mean lag / `2.67m` max lag**.
- **Noisy boundary oscillation straddling `10m`:** naive baseline `>= 6` prompt toggles → **`0` prompt toggles** with `dwellMs=2000`, `exitHysteresisMeters=5`, clean exit at `15.1m`.
- **Reordered server `seq` frames:** older `seq=1` rejected (`stale_seq`) after `seq=2`; stale server distances never regress local guidance.

## Verification

- `npm --prefix client run test:unit -- gps-pipeline`: **5/5 PASS (92ms)**
- `npm --prefix client run lint -- --max-warnings 0`: **PASS**
- `npm --prefix client run test:typecheck`: **PASS**
- `npm --prefix client run build`: **PASS (431ms)**
