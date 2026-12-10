# Phase 6 Research: Integrated Tour and Device Validation

**Phase:** `06-integrated-tour-and-device-validation`
**Requirements:** `VAL-01`, `VAL-02`, `VAL-03`
**Precondition:** Phases 2–5 complete (`DB-01`..`DB-07`, `APP-01`..`APP-03`, `TXN-01`..`TXN-04`, `GPS-01`..`GPS-06`, `AR-01`..`AR-05`).

## 1. Integrated Automated Validation (`VAL-01`)

Combines the PostgreSQL-backed EFC server (Phase 3), shared GPS pipeline & server WS policy (Phase 4), and stabilized compass/AR media lifecycle (Phase 5) into real full-stack Playwright + PostgreSQL integrated journeys:
- Complete visitor tour from login → place list → start progress → shared GPS walk across `start`, `node` (`model3d`), `milestone` (`video`), `side_quest`, `end` → dwell-gated arrival & WS confirmation → earn milestone/side_quest/place_complete awards → unlock & submit quiz → redeem reward with `Idempotency-Key` retry → reset progress & re-walk proving once-ever preservation and exact `wallets.total === SUM(rewardevents.points)`.
- Concurrent & failure-injection checks across HTTP + WS against PostgreSQL, plus migration/import reconciliation & recovery verification, plus all builds and zero-warning lint.

## 2. Physical Device Field Validation (`VAL-02`)

Per `AGENTS.md` and `REQUIREMENTS.md`:
- Desktop Playwright traces and demo mode **never** substitute for real Android and iPhone camera/compass/GNSS field evidence.
- Before field sessions, define the target **Device & Browser Matrix** (e.g., Android Chrome + iOS Safari on HTTPS secure origin) and **Quantitative Budgets**:
  - Compass stationary jitter (deg RMS) & 90° turn response delay (ms) vs. baseline.
  - GPS stationary drift (m RMS) & boundary prompt chatter count (target: 0 false open/close cycles).
  - Frame time / main-thread jank budget (p95 frame time & zero sustained React rerender storm during AR walk).
  - Media/model transition time & WebGL context survival across >= 5 consecutive checkpoints.
- Required field scenarios per device: stationary hold, walking straight & turning, noisy geofence boundary dwell, interrupted session (background/screen-off/network drop + reconnect), and full tour completion + visual-anchor lock/fallback.
- Any unavailable device MUST be recorded explicitly as `PENDING (device unavailable)` — never marked passed.

## 3. Release & Recovery Runbook + Traceability (`VAL-03`)

Publish `docs/release-runbook.md` covering:
- Prerequisites (Node 22, PostgreSQL, Redis, HTTPS secure origin for camera/geolocation/orientation).
- Environment variables & pool sizing (no secret values committed).
- Migration, seed, import rehearsal, and failure/restore procedures (`pg:efc`, `pg:import`, `cleanupImportOwnedRows`, backup/restore).
- Supported features, placeholder/deferred endpoints (`docs/baseline-inventory.json`), visual-anchor fallback behavior, and remaining device/browser limitations.
- Full 31-requirement traceability matrix linking every v1 requirement (`BASE-01`..`VAL-03`) to exact passing verification evidence or explicit pending status.
