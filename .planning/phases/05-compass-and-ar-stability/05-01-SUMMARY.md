---
phase: 05-compass-and-ar-stability
plan: "01"
subsystem: compass-math
tags: [compass, tilt-compensation, source-arbitration, time-aware-smoothing, benchmark]
requires:
  - phase: 04-04
    provides: Shared ENU GPS pipeline and deterministic unit test runner
provides:
  - W3C Z-X'-Y'' tilt- and screen-rotation-compensated heading calculation (`computeTiltCompensatedHeading`)
  - Non-alternating source arbitration (`webkit` > `absolute` > labeled `relative`) and rate-invariant circular smoothing (`CompassProcessor`, `tauMs = 180`)
  - Reproducible baseline-vs-new benchmark suite (`client/tests/tracking/compass.test.ts`, 3/3 passed) and documentation (`docs/compass-ar-stability.md`)
affects: [05-02, 05-03, 05-04, 06-02]
key-files:
  created:
    - client/src/lib/tracking/compass.ts
    - client/tests/tracking/compass.test.ts
    - docs/compass-ar-stability.md
requirements-completed: [AR-01, AR-02]
duration: ~6m
completed: 2026-12-11
---

# Phase 05 Plan 01: Tilt-Compensated, Source-Arbitrated, Time-Aware Compass Engine Summary

**Built and trace-benchmarked `CompassProcessor` with W3C Z-X'-Y'' tilt/rotation compensation, non-alternating absolute/relative source arbitration, and rate-invariant circular smoothing (`tauMs = 180ms`).**

## Measured Benchmark Highlights

- **Stationary RMS @ 60Hz:** baseline fixed `0.15` = `0.30°` → `tau = 180ms` = **`0.18°`** (**-40% jitter**).
- **Rate invariance (90° turn @ 180ms across 15Hz / 60Hz / 120Hz):** baseline `34.7° / 74.9° / 87.5°` (52.8° spread) → `tau = 180ms` = **`60.4° / 57.5° / 57.5°`** (0.0° spread between 60Hz and 120Hz).
- `npm --prefix client run test:unit -- compass`: **3/3 PASS (76ms)**; `lint --max-warnings 0` & `test:typecheck`: **PASS**.
