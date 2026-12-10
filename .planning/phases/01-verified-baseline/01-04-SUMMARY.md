---
phase: 01-verified-baseline
plan: "04"
subsystem: testing
tags: [playwright, sensors, geolocation, orientation, aframe, lifecycle, inventory, baseline]
requires:
  - phase: 01-03
    provides: Zero-warning client lint, typed AR runtime surface and 9 retained browser regressions
provides:
  - Deterministic GPS/orientation synthetic trace replay and controlled AR scene/RAF harness
  - Session generation disposal guards and pending scene/media/socket listener cleanup in Pathfinder
  - Machine-checked exhaustive API and UI feature inventory and verified baseline evidence report
affects: [baseline, sensors, tracking, migration]
tech-stack:
  added: []
  patterns: [pre-app-sensor-driver, distinct-replay-vs-sample-timestamps, session-generation-disposal, source-backed-feature-inventory]
key-files:
  created:
    - client/tests/helpers/sensors.ts
    - client/tests/fixtures/traces/navigation.json
    - client/tests/fixtures/traces/errors.json
    - client/tests/sensors.spec.ts
    - .planning/phases/01-verified-baseline/01-04-RED.json
    - docs/baseline-inventory.json
    - docs/verified-baseline.md
    - scripts/verify-baseline-inventory.mjs
  modified:
    - client/tests/helpers/api.ts
    - client/src/pages/PathfinderPage.tsx
key-decisions:
  - Keep replay schedule clock (atMs) and raw sensor timestamp (sampleTimestamp) distinct without sorting sample timestamps, preserving duplicate and out-of-order inputs for replay testing.
  - Guard async starts, orientation/GPS/socket callbacks and pending scene/media listeners with a local session generation counter and effect disposal flags without altering heading math, GPS options or wire payloads.
  - Classify all 27 TODO scaffold HTTP methods honestly as placeholder and keep real-http-mongo, controlled-browser, source-only and physical-device-pending evidence strictly separated.
requirements-completed: [BASE-01, BASE-02, BASE-03]
coverage:
  - id: D1
    description: Deterministic timestamped GPS/orientation trace replay across two fresh contexts plus controlled AR video follow RAF
    requirement: BASE-03
    verification:
      - kind: automated_ui
        ref: npm --prefix client run test:baseline -- --grep "sensor tracer"
        status: pass
    human_judgment: false
  - id: D2
    description: Error injection, session disposal guards and zero residual app-owned resources across stop, unmount, re-entry and late callbacks
    requirement: BASE-03
    verification:
      - kind: automated_ui
        ref: npm --prefix client run test:baseline -- --grep sensor
        status: pass
    human_judgment: false
  - id: D3
    description: Exhaustive source-backed API and UI feature inventory and fresh independent baseline gates
    requirement: BASE-02
    verification:
      - kind: other
        ref: node scripts/verify-baseline-inventory.mjs
        status: pass
      - kind: integration
        ref: ARADHANA_TEST_MONGO_URI=mongodb://127.0.0.1:27018/aradhana_baseline_test npm --prefix server run test:baseline
        status: pass
      - kind: automated_ui
        ref: npm --prefix client run test:baseline
        status: pass
    human_judgment: false
  - id: D4
    description: Zero-warning lint, test typecheck and both production builds passing freshly
    requirement: BASE-01
    verification:
      - kind: other
        ref: npm --prefix client run lint -- --max-warnings 0
        status: pass
      - kind: other
        ref: npm --prefix client run test:typecheck
        status: pass
      - kind: other
        ref: npm --prefix client run build
        status: pass
      - kind: other
        ref: npm --prefix server run build
        status: pass
    human_judgment: false
actuals:
  tokens: 33741
  tasks: 3
  commits: 4
plan_head_before: 2c37e3f474e881218b7fc192500dce35c7d7f6c2
plan_head_after: c643350b4decd08cc4523aee5e23e7849e87d2ac
duration: approximately 18min
completed: 2026-12-10
status: complete
---

# Phase 1 Plan 4: Sensor Replay, Lifecycle Cleanup, and Verified Baseline Summary

**Sixteen real-page Pathfinder sensor/error/lifecycle regressions, narrow session disposal guards, an exhaustive machine-verified 76-endpoint / 21-UI-action feature inventory, and fresh passing baseline gates complete Phase 1 without claiming physical-device validation.**

## Accomplishments

- Built a serializable pre-app sensor, scene, media, and WebSocket boundary driver (`client/tests/helpers/sensors.ts`) paired with raw synthetic fixtures (`navigation.json`, `errors.json`) that keep replay schedule (`atMs`) distinct from sensor `sampleTimestamp` and `ordinal`.
- Verified deterministic repeatability on the real mounted `/explore` page across two fresh browser contexts: identical heading displays, calibration banners, server-driven arrival prompts, and outgoing `{ type: 'location', lat, long, accuracy }` frames, plus execution of the real A-Frame video follow `requestAnimationFrame` path and HUD vendor-failure fallback.
- Exposed a genuine retired-session resurrection defect (`d9ce8a2`, persisted in `01-04-RED.json` and validated as `RED_EVIDENCE_OK`), then added scoped `sessionGenerationRef` and effect disposal guards in `client/src/pages/PathfinderPage.tsx` (`97d9f24`) to detach pending `loaded` / `loadedmetadata` / `model-loaded` listeners, stop webcam tracks on `#arjs-video`, and prevent retired start/ticket/vendor/socket/sensor callbacks from mutating stopped sessions.
- Published `docs/baseline-inventory.json`, `scripts/verify-baseline-inventory.mjs`, and `docs/verified-baseline.md` (`c643350`), accounting for all 52 tracked files / 75 HTTP method exports under `server/src/api/**` plus `/ws/pathfinder` and all 21 visible client UI actions across `client/src/App.tsx`, explicitly separating `implemented-and-tested`, `implemented-but-unverified`, `placeholder` (27 TODO scaffold HTTP methods), and `external-device-pending`.

## Task Commits

| Task | Commit | Result |
|---|---|---|
| 01-04-01: sensor tracer and controlled AR video follow | `2d0329d` | Repeatable fresh-context trace replay, video follow RAF and schedule validation pass |
| 01-04-02 RED: expose retired callback resurrection | `d9ce8a2` | Retired socket `onopen` allocated 1 watch after stop; `gsd-tools check tdd-red-evidence` confirmed `RED_EVIDENCE_OK` |
| 01-04-02 GREEN: session disposal guards and lifecycle suite | `97d9f24` | All 16 sensor/error/lifecycle browser cases pass with zero residual owned resources |
| 01-04-03: inventory, verifier, and baseline evidence | `c643350` | Exhaustive inventory verifier passes (75 HTTP methods + 1 WS + 21 UI actions) and full independent gate passes |

## Verification

All checks ran freshly from the repository root on 2026-12-10 with Node `v22.23.2`, npm `10.9.8`, Playwright `1.64.1` (Chromium `156.0.8078.4` rev `1248`), Vitest `4.1.10`, and EFC `0.12.1`:

| Command | Outcome |
|---|---|
| `node /home/niqqa/.codex/gsd-core/bin/gsd-tools.cjs check tdd-red-evidence .planning/phases/01-verified-baseline/01-04-RED.json --raw` | `RED_EVIDENCE_OK` (exit 1 target assertion failure, 0 skips) |
| `node scripts/verify-baseline-inventory.mjs` | Pass: 52 tracked API files, 75 HTTP methods + 1 WS endpoint, 21 UI actions (`0.09s`) |
| `npm --prefix client run lint -- --max-warnings 0` | Pass: 0 errors, 0 warnings (`22.24s`) |
| `npm --prefix client run test:lint` | Pass: 0 errors, 0 warnings (`1.72s`) |
| `npm --prefix client run test:typecheck` | Pass (`2.43s`) |
| `npm --prefix client run build` | Pass: 1,825 modules (`9.39s`; existing >500 kB chunk advisory) |
| `npm --prefix server run build` | Pass: EFC emitted `server/dist/` (`3.83s`) |
| `ARADHANA_TEST_MONGO_URI=mongodb://127.0.0.1:27018/aradhana_baseline_test npm --prefix server run test:baseline` | Pass: `17/17` passed, `0` skipped (`6.29s` total, `2.07s` Vitest) |
| `npm --prefix client run test:baseline` | Pass: `25/25` passed, `0` skipped (`46.43s` total, `45.3s` Playwright) |

## TDD Gate Compliance

Task `01-04-02` has a verified RED→GREEN commit sequence: `d9ce8a2` precedes and is an ancestor of `97d9f24`. The raw JUnit failure output and assessment in `01-04-RED.json` were verified by `gsd-tools.cjs check tdd-red-evidence` (`verdict: "RED_EVIDENCE_OK"`), showing the real mounted Pathfinder leaking a geolocation watch when a retired socket's `onopen` fired after `End navigation`. Task `01-04-01` characterized existing replay behavior without inventing artificial failures, and Task `01-04-03` is documentation/inventory/verification.

## Deviations from Plan

- **[Rule 1 — Test occlusion during `model3d` / `videoNeedsTap`]** In `sensor media rejection retains tap fallback and pending model load is disposed`, the fullscreen `Play video` button and `model3d` `.touch-none` gesture layer sit at `z-40` above the `z-20` `End navigation` header button, so Playwright's `click({ force: true })` hit the `z-40` overlay rather than `End navigation`. Exercised the actual `Play video` tap fallback before exiting video mode, used real browser `popstate` route unmount to dispose the pending `model3d` scene load, and documented the `z-40` occlusion honestly in `docs/verified-baseline.md` without changing production layout in Phase 1.
- **[Rule 3 — Execution environment]** Local `systemctl` MongoDB service (`27017`) was inactive during the final gate run; started an isolated ephemeral loopback `mongod` on `127.0.0.1:27018` strictly for the command duration with cleanup trap and explicit `ARADHANA_TEST_MONGO_URI=mongodb://127.0.0.1:27018/aradhana_baseline_test`. Missing MongoDB was never skipped (initial run against stopped `27017` failed closed as designed).

## Known Stubs and Remaining Limitations

- All 27 TODO placeholder HTTP methods across 17 files under `server/src/api/` are catalogued in `docs/baseline-inventory.json` and explained in `docs/verified-baseline.md`; none were implemented or mislabeled as working.
- Logout clears browser cookies without revoking copied access JWTs or persisted `refreshToken`.
- Pathfinder GPS error callback provides no visible UI feedback (Phase 4 `GPS-06`).
- Outgoing location frames omit timestamps and server WebSocket handling lacks freshness/accuracy/concurrency guarantees (Phases 3–4).
- Physical Android and iPhone tracking, compass, camera, and frame-time evaluation remain explicitly pending (Phase 6 `VAL-02`).

## Next Phase Readiness

All four Phase 1 plans are complete (`4/4`). Ready for Phase 1 end-of-phase code review, goal verification (`01-VERIFICATION.md`), and human review of `docs/verified-baseline.md` before starting Phase 2 (`PostgreSQL relational foundation`).

## Self-Check: PASSED

All ten created/modified plan files exist on disk, all four `01-04` commits (`2d0329d`, `d9ce8a2`, `97d9f24`, `c643350`) are reachable from `HEAD` via `gsd-tools.cjs check evaluation-scope`, `verify.artifacts` passed, and every independent lint, typecheck, build, inventory, server, and browser gate passed with zero skips. Pre-existing uncommitted setup/EFC changes remain untouched.
