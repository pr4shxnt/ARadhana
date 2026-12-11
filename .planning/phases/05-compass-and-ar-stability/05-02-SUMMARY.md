---
phase: 05-compass-and-ar-stability
plan: "02"
subsystem: ar-render-and-hud
tags: [a-frame, ref-hud, zero-rerender, smooth-camera, video-anchor, playwright]
requires:
  - phase: 05-01
    provides: Tilt-compensated, source-arbitrated, time-aware CompassProcessor
provides:
  - Idempotent A-Frame scene components (`aradhana-smooth-camera`, `aradhana-video-anchor`) and `SmoothCameraBridge` (`client/src/lib/ar/arSceneComponents.ts`)
  - Ref-driven zero-rerender compass HUD in `PathfinderPage.tsx` with tuned `arjs-device-orientation-controls` `smoothingFactor: 0.35` and synchronous `useLayoutEffect` unmount teardown
  - Playwright verification of 0 extra React renders across 100 rapid orientation events, non-alternation, labeled relative fallback, smooth ENU camera interpolation, and `<= 1` RAF across 5 video waypoint transitions (`30/30 PASS`)
affects: [05-03, 05-04, 06-01]
key-files:
  created:
    - client/src/lib/ar/arSceneComponents.ts
  modified:
    - client/src/lib/tracking/compass.ts
    - client/src/pages/PathfinderPage.tsx
    - client/tests/helpers/sensors.ts
    - client/tests/sensors.spec.ts
    - docs/compass-ar-stability.md
requirements-completed: [AR-01, AR-02, AR-03]
duration: ~10m
completed: 2026-12-11
---

# Phase 05 Plan 02: Ref-Driven HUD, Smooth A-Frame Components & Zero-Rerender Proof Summary

**Eliminated 60Hz compass React rerenders, introduced smooth ENU camera interpolation and unified A-Frame video anchoring, tuned `smoothingFactor` from `0.8` to `0.35`, and eliminated a React 19 passive-effect unmount race with `useLayoutEffect`.**

## Verification

- `npm --prefix client run lint -- --max-warnings 0` + `test:lint` + `test:typecheck` + `build`: **ALL PASS**
- `npm --prefix client run test:unit`: **8/8 PASS (97ms)**
- `npm --prefix client run test:baseline`: **30/30 Playwright tests PASS (36.0s)**
