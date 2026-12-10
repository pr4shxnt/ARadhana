---
phase: 01-verified-baseline
verified: "2026-12-10T16:15:00Z"
status: human_needed
score: "15/15 must-haves verified"
covered_files:
  - .planning/phases/01-verified-baseline/01-01-PLAN.md
  - .planning/phases/01-verified-baseline/01-01-SUMMARY.md
  - .planning/phases/01-verified-baseline/01-02-PLAN.md
  - .planning/phases/01-verified-baseline/01-02-SUMMARY.md
  - .planning/phases/01-verified-baseline/01-03-PLAN.md
  - .planning/phases/01-verified-baseline/01-03-SUMMARY.md
  - .planning/phases/01-verified-baseline/01-04-PLAN.md
  - .planning/phases/01-verified-baseline/01-04-SUMMARY.md
  - client/eslint.config.js
  - client/package.json
  - client/playwright.config.ts
  - client/src/pages/PathfinderPage.tsx
  - client/src/pages/ProfilePage.tsx
  - client/src/pages/admin/WaypointLoggerPage.tsx
  - client/tests/baseline.spec.ts
  - client/tests/fixtures/traces/errors.json
  - client/tests/fixtures/traces/navigation.json
  - client/tests/helpers/api.ts
  - client/tests/helpers/sensors.ts
  - client/tests/sensors.spec.ts
  - client/tsconfig.tests.json
  - docs/baseline-inventory.json
  - docs/verified-baseline.md
  - scripts/verify-baseline-inventory.mjs
  - server/package.json
  - server/tests/baseline.test.ts
  - server/tests/helpers/database.ts
  - server/tests/helpers/http.ts
  - server/vitest.config.ts
covered_digest: "v4:sha256:a42e6ec3c07890f232500dfb716884d70880a391a5b6e4f0828c601063d66b1f"
human_verification:
  - test: "Read docs/verified-baseline.md against docs/baseline-inventory.json and tracked handler source"
    expected: "Confirm the verified baseline documentation accurately distinguishes implemented-and-tested, implemented-but-unverified, placeholder, and external-device-pending surfaces and makes no physical-phone, camera, or absolute-accuracy claims."
    why_human: "01-04-PLAN.md specifies an explicit end-of-phase human editorial review of docs/verified-baseline.md against the source-backed inventory (no physical phone required)."
---

# Phase 1: Verified baseline Verification Report

**Phase Goal:** Establish reproducible checks for existing application behavior and browser sensor inputs before migration and tracking changes.
**Verified:** 2026-12-10T16:15:00Z
**Status:** human_needed
**Re-verification:** No — initial verification

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | Both builds and client lint pass with the existing violations addressed (`BASE-01`, Roadmap SC 1) | ✓ VERIFIED | Fresh `npm --prefix client run lint -- --max-warnings 0` (0 errors, 0 warnings), `npm --prefix client run test:typecheck`, `npm --prefix client run build` (1,825 modules), and `npm --prefix server run build` (EFC 0.12.1) all exited 0. |
| 2 | Retained auth/content/access-control baseline has automated checks, and placeholder endpoints are clearly inventoried (`BASE-02`, Roadmap SC 2) | ✓ VERIFIED | `server/tests/baseline.test.ts` passed 17/17 against real EFC routes and isolated loopback MongoDB; `client/tests/baseline.spec.ts` passed 9/9; `scripts/verify-baseline-inventory.mjs` verified exhaustive coverage of all 52 tracked API files / 75 HTTP methods + 1 WS endpoint and 21 UI actions, flagging all 27 TODO scaffold methods as `placeholder`. |
| 3 | Recorded sensor inputs and controlled error/cleanup scenarios run repeatably without a physical phone (`BASE-03`, Roadmap SC 3) | ✓ VERIFIED | `client/tests/sensors.spec.ts` passed 16/16 in desktop Chromium without hardware, replaying `navigation.json` twice in fresh contexts with identical normalized UI and outgoing location frames. |
| 4 | Real user and admin can log in through mounted EFC routes and use issued cookies for current-user and content reads (`01-01`) | ✓ VERIFIED | Verified in `server/tests/baseline.test.ts` (`tracer` and `retained HTTP contracts`, 17/17 passed). |
| 5 | Refresh rotation, invalid credentials, expired refresh and role denial have assertions against real middleware and persistence (`01-01`) | ✓ VERIFIED | Verified in `server/tests/baseline.test.ts` (user/admin refresh rotation, replay rejection, body token variant, expired refresh, 401/403 denial with unchanged counts). |
| 6 | Missing or unsafe fixture configuration fails before writes; cleanup cannot affect a different run or existing application database (`01-01`) | ✓ VERIFIED | Verified in `server/tests/baseline.test.ts` (`fixture-safety`: 4/4 cases passed; also confirmed live fail-closed exit 1 when MongoDB port 27017 was inactive). |
| 7 | Logout clears the browser cookie contract without claiming server-side access-token revocation (`01-01`) | ✓ VERIFIED | Verified in `server/tests/baseline.test.ts` (`missing refresh rejects and logout clears the browser contract without server revocation claims`) and documented honestly in `docs/verified-baseline.md`. |
| 8 | Actual React/RTK Query auth retries once after a 401 and redirects on failed refresh without an infinite retry loop (`01-02`) | ✓ VERIFIED | Verified in `client/tests/baseline.spec.ts` (`auth tracer` both success and failed-refresh branches pass). |
| 9 | Browser runner configuration mounts the actual application router and enforces local-only controlled network boundaries (`01-02`) | ✓ VERIFIED | `client/playwright.config.ts` binds `127.0.0.1:4179` with explicit loopback env, blocks service workers, disables traces/video/screenshots, and every browser spec asserts `api.unexpected` is empty. |
| 10 | Browser test/config files lint and typecheck independently without weakening production rules (`01-02`) | ✓ VERIFIED | `npm --prefix client run test:lint` (0 warnings) and `npm --prefix client run test:typecheck` pass; `client/tsconfig.tests.json` stays separate from production build inputs. |
| 11 | Actual profile edit/cancel/reopen/save and sign-out preserve retained behavior after effect repairs (`01-03`) | ✓ VERIFIED | Verified in `client/tests/baseline.spec.ts` (`profile preserves draft through failed save refetch, cancel/reopen resets, then saves and signs out`, following RED evidence in `01-03-RED.json`). |
| 12 | Real user/admin routing and logger unsupported/error/watch-cleanup behavior have browser regressions (`01-03`) | ✓ VERIFIED | Verified in `client/tests/baseline.spec.ts` (role redirect tests + logger unsupported/error/cleanup cases). |
| 13 | Permission denial/rejection, unavailable GPS, GPS error and media/vendor failure can be injected before application code without a physical phone (`01-04`) | ✓ VERIFIED | Verified in `client/tests/sensors.spec.ts` (permission denied/reject, missingGPS, GPS codes 1/2/3 via `errors.json`, vendor failure HUD fallback, and autoplay rejection tap fallback). |
| 14 | Exit/unmount/re-entry releases application-owned watches, listeners, frames, timers and media; retained late callbacks and delayed scene/socket events cannot resurrect a stopped session (`01-04`) | ✓ VERIFIED | Verified in `client/tests/sensors.spec.ts` (3 video cycles, unmount during pending start/ticket/vendor/delayed socket open, retired late callbacks, side-quest interval/toast timer, delayed scene load after unmount, following RED evidence `01-04-RED.json` and fix `97d9f24`). |
| 15 | Root-invocable lint, both builds, real server contracts and browser suites have recorded fresh outcomes without zero-test or required-service skips (`01-04`) | ✓ VERIFIED | Fresh independent run on 2026-12-10 passed all 8 gates with 0 skips (`17/17` server, `25/25` browser, `76` API/WS + `21` UI inventory verified). |

**Score:** 15/15 truths verified (0 present-but-behavior-unverified; 1 planned end-of-phase human editorial review item pending).

### Required Artifacts

All four plans passed `gsd-tools.cjs query verify.artifacts` (`valid`):
- `01-01`: `server/tests/baseline.test.ts`, `server/tests/helpers/database.ts`, `server/tests/helpers/http.ts`, `server/vitest.config.ts` — Verified.
- `01-02`: `client/playwright.config.ts`, `client/tests/baseline.spec.ts`, `client/tests/helpers/api.ts`, `client/tsconfig.tests.json` — Verified.
- `01-03`: `client/tests/baseline.spec.ts`, `client/src/pages/PathfinderPage.tsx`, `client/src/pages/ProfilePage.tsx`, `client/src/pages/admin/WaypointLoggerPage.tsx` — Verified.
- `01-04`: `client/tests/helpers/sensors.ts`, `client/tests/sensors.spec.ts`, `client/tests/fixtures/traces/navigation.json`, `client/tests/fixtures/traces/errors.json`, `docs/verified-baseline.md`, `docs/baseline-inventory.json`, `scripts/verify-baseline-inventory.mjs` — Verified.

### Key Link Verification

| From | To | Via | Status |
|---|---|---|---|
| `server/tests/baseline.test.ts` | `server/src/api/auth/login.ts` & `visiting-routes/index.ts` | Build-first `efc build prod` + `express-file-cluster/testing` mounting `dist/src/api` | ✓ WIRED |
| `client/tests/baseline.spec.ts` | `client/src/store/api/baseQuery.ts`, `ProtectedRoute.tsx`, `ProfilePage.tsx`, `WaypointLoggerPage.tsx` | Real Vite app + React Router + RTK Query against controlled loopback routes | ✓ WIRED |
| `client/tests/sensors.spec.ts` | `client/src/pages/PathfinderPage.tsx` | Actual `/explore` UI start/exit consuming synthetic events and emitting WS frames | ✓ WIRED |
| `scripts/verify-baseline-inventory.mjs` | `docs/baseline-inventory.json` & `server/src/api/**` | `git ls-files server/src/api` export scan, scaffold guard, source/test link assertions | ✓ WIRED |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|---|---|---|---|
| Exhaustive inventory & scaffold guard | `node scripts/verify-baseline-inventory.mjs` | 52 API files, 75 HTTP methods + 1 WS, 21 UI actions, 27 placeholders verified (`0.09s`) | ✓ PASS |
| Zero-warning lint + test lint + typecheck | `npm --prefix client run lint -- --max-warnings 0 && npm --prefix client run test:lint && npm --prefix client run test:typecheck` | 0 errors, 0 warnings | ✓ PASS |
| Independent production builds | `npm --prefix client run build && npm --prefix server run build` | Both builds succeeded | ✓ PASS |
| Real server HTTP + Mongo baseline | `ARADHANA_TEST_MONGO_URI=mongodb://127.0.0.1:27018/aradhana_baseline_test npm --prefix server run test:baseline` | 17/17 passed, 0 skipped (`2.07s` Vitest) | ✓ PASS |
| Full browser baseline + sensor lifecycle | `npm --prefix client run test:baseline` | 25/25 passed, 0 skipped (`45.3s` Playwright) | ✓ PASS |
| TDD RED evidence (`01-03` & `01-04`) | `gsd-tools.cjs check tdd-red-evidence` | Both `RED_EVIDENCE_OK` | ✓ PASS |

### Requirements Coverage

| Requirement | Source Plans | Description | Status | Evidence |
|---|---|---|---|---|
| `BASE-01` | `01-03`, `01-04` | Client lint (0 errors, 0 warnings) and both production builds pass with reproducible commands | ✓ SATISFIED | Zero-warning lint, test typecheck, client/server builds pass; documented in `docs/verified-baseline.md` |
| `BASE-02` | `01-01`, `01-02`, `01-03`, `01-04` | Automated checks for retained auth/content/roles and honest working-vs-placeholder inventory | ✓ SATISFIED | 17 server tests, 9 client baseline tests, exhaustive verified `docs/baseline-inventory.json` |
| `BASE-03` | `01-04` | Deterministic test harness replays timestamped GPS/orientation and controls sensor errors/cleanup without phone | ✓ SATISFIED | 16 sensor tracer/error/lifecycle tests in `client/tests/sensors.spec.ts` |

### Anti-Patterns Found

None introduced in Phase 1 deliverables. Pre-existing scaffold handlers (27 HTTP methods), logout non-revocation, missing Pathfinder GPS error UI, and `model3d` `z-40` header occlusion are documented honestly in `docs/verified-baseline.md` without blessing defects.

### Human Verification Required

1. **Review `docs/verified-baseline.md` against `docs/baseline-inventory.json`**
   - Read `docs/verified-baseline.md` alongside `docs/baseline-inventory.json` and confirm all classifications (`implemented-and-tested`, `implemented-but-unverified`, `placeholder`, `external-device-pending`) are accurate and that the document makes no physical-phone, camera, or absolute-accuracy claims.

---

_Verified: 2026-12-10T16:15:00Z_
_Verifier: Antigravity (gsd-verifier workflow)_
