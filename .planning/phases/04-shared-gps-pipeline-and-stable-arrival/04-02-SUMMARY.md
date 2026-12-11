---
phase: 04-shared-gps-pipeline-and-stable-arrival
plan: "02"
subsystem: server-ws-gps
tags: [websocket, gps-validation, fix-age, accuracy-gate, coalescing, postgresql]
requires:
  - phase: 04-01
    provides: Shared GPS filter and arrival policy thresholds
provides:
  - Strict WS `location` frame validation (`lat`/`long` bounds, finite non-negative `accuracy <= 35m`, fresh `sampleTimestamp`, monotonic `seq`)
  - Confirmation-time fix-age (`<= 10s` receipt / `<= 12s` sample) and accuracy (`<= 20m`) gates without relaxing `visit_threshold_meters`
  - Per-connection serialized coalescing queue preventing concurrent DB races and high-rate location floods
  - Real PostgreSQL + WebSocket test suite (`server/tests/pg-ws-gps.test.ts`, 2/2 passed)
affects: [04-03, 04-04, 06-01]
tech-stack:
  added: []
  patterns:
    - Synchronous validation + per-connection serialized `drainQueue()` with O(1) `pendingLocation` coalescing and FIFO `pendingConfirms`
    - Echoing `seq` and `thresholdMeters` on `progress` and `visit_result` frames
key-files:
  created:
    - server/tests/pg-ws-gps.test.ts
  modified:
    - server/src/ws/pathfinder.ts
    - docs/gps-pipeline.md
key-decisions:
  - "Upgraded WS upgrade account/place checks to parameterized `pgPool().query(...)` so both `ignite()` and standalone HTTP/WS test harnesses share identical code."
  - "Preserved backward compatibility for clients omitting optional `seq`/`accuracy`/`sampleTimestamp` while strictly rejecting invalid, coarse, stale, or out-of-order values whenever supplied."
requirements-completed: [GPS-04, GPS-05]
duration: ~8m
completed: 2026-12-11
---

# Phase 04 Plan 02: Server WS GPS Validation, Fix-Age Policy & Burst Coalescing Summary

**Hardened `server/src/ws/pathfinder.ts` with strict location validation, fix-age/accuracy confirmation gates, monotonic `seq` echoing, and serialized burst coalescing, verified against real PostgreSQL 18.**

## Verification

- `server/node_modules/.bin/tsc --noEmit -p server/tsconfig.json`: **PASS**
- `npm --prefix server run build`: **PASS (54ms)**
- `npm --prefix server run test:pg -- --testNamePattern "ws gps"`: **2/2 PASS (1.88s)** — verified `invalid_coordinates`, `invalid_accuracy`, `coarse_accuracy`, `stale_sample`, `future_timestamp`, `stale_seq` non-overwrite, `poor_accuracy` confirmation refusal (`25m > 20m`), `stale_fix` confirmation refusal after clock advance, and 30-frame flood coalescing to `<= 2` DB evaluations with `maxConcurrency === 1`.
