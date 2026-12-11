# ARadhana Verified Baseline (Phase 1)

## Shared onboarding update — 2026-12-11

Quick task `261211-siv` adds the authenticated `/onboarding` form shared by email/password and Google signups. `/auth/me` now returns live, allowlisted profile and completion data. New and existing incomplete visitors are guided through the form; administrators bypass it. Completed profiles skip the form on future sign-ins. Normal signup keeps its existing email-verification notice and login redirect, and now submits and saves username/phone rather than discarding those inputs.

The additive runtime migration `20261211150000_user_onboarding.ts` adds nullable username, private phone and a server-owned completion timestamp without changing existing identity, credential or history rows. Onboarding requires a name, a unique lowercase username (3–30 letters, numbers or underscores), and an international phone (`+` plus 7–15 digits). Phone is not SMS-verified and is excluded from public profile/search responses. Saved fields can be edited in the signed-in profile. Apply runtime migrations before serving the updated app; no production migration or deployment was performed by this task. Historical Phase 2 foundation schema/tests remain unchanged.

Observed checks: **41/41 PostgreSQL application tests**, **45/45 controlled-browser tests**, and **1/1 full-stack tour** passed without skips. The full-stack wallet and ledger both reconciled to 35. Builds, strict server typecheck, zero-warning client lint, test lint/typecheck and inventory verification passed. Current machine inventory contains **55 tracked API files, 78 HTTP exports plus one WebSocket endpoint, and 22 UI actions**. Mobile (375px) and desktop (1280px), light/dark onboarding screenshots were inspected with no overflow or obscured fields. Existing Vite bundle-size and terminal color advisories remain; sensor tests deliberately exercise blocked AR bundle loading. These checks do not replace physical-phone field acceptance.

The remainder of this document preserves the original Phase 1 measurements and evidence boundary.

This document records the reproducible pre-migration, pre-tracking-tuning baseline established in Phase 1 (`BASE-01`, `BASE-02`, `BASE-03`). No database migration, tracking filter tuning, scaffold completion, or deployment is included in this baseline.

> **Evidence boundary notice:** Desktop Chromium synthetic traces and controlled-network browser suites verify deterministic client state transitions, frame payloads, error injection, and resource disposal. They do **not** validate physical-phone GPS accuracy, real magnetometer/tilt stability, WebRTC camera throughput, or outdoor AR placement. Physical Android and iPhone validation remains explicitly pending for later phases (`VAL-02`).

## Runtime and Pinned Tooling Versions

| Component | Verified Version |
|---|---|
| Node.js | `v22.23.2` (recorded in `.nvmrc`) |
| npm | `10.9.8` |
| Server framework (`express-file-cluster`) | `0.12.1` |
| Server test runner (`vitest`) | `4.1.10` |
| Server persistence (`mongoose`) | `8.24.1` |
| Client framework (`react`) | `19.2.7` |
| Client bundler (`vite`) | `8.1.4` |
| Browser runner (`@playwright/test`) | `1.64.1` |
| Browser binary | Chromium `156.0.8078.4` (revision `1248`) |

## Prerequisites and Safe `ARADHANA_TEST_MONGO_URI` Contract

1. **Loopback MongoDB for real HTTP/persistence tests:** `server/tests/baseline.test.ts` fails closed if `ARADHANA_TEST_MONGO_URI` is unset or unsafe. It never reads application `.env` files and never falls back to a development or source database URI.
2. **URI validation rules (`server/tests/helpers/database.ts`):**
   - Protocol must be `mongodb:` (no `mongodb+srv:`).
   - Hostname must be loopback (`127.0.0.1`, `localhost`, or `[::1]`).
   - No embedded credentials, query string options, or fragments.
   - Pathname must match `/^\/aradhana_baseline_test(?:_[a-z0-9]+)*$/`.
3. **Per-run ownership and cleanup limitations:**
   - Every `FixtureDatabase` instance derives a unique UUID-suffixed database name (`aradhana_baseline_test_<32-hex>`), writes an ownership marker in `_baseline_owners`, tags every created record with `_baselineOwner`, and verifies database/owner/record ownership before deleting only its own recorded IDs.
   - Cleanup never drops databases and never adopts or deletes records owned by another run or a foreign sentinel.
   - Hard termination (`SIGKILL`) cannot run `finally` blocks; subsequent runs allocate a fresh UUID-suffixed namespace and leave abandoned databases untouched.
   - If the local system `mongod` service is stopped, start an isolated ephemeral `mongod` bound to `127.0.0.1` (for example port `27018` with a temporary `--dbpath`) and pass `ARADHANA_TEST_MONGO_URI=mongodb://127.0.0.1:27018/aradhana_baseline_test`.
4. **Local-only browser execution:** `client/playwright.config.ts` starts a fresh strict-port Vite dev server on `127.0.0.1:4179`, sets explicit loopback API/WS environment values, blocks service workers, disables traces/videos/screenshots, never persists auth storage, and rejects unexpected API or external network requests.

## Exact Root-Invocable Commands

Run all commands from the repository root (`/home/niqqa/Documents/Codex/2026-12-10/doe/ARadhana`):

```bash
# 1. Verify exhaustive feature inventory and scaffold guards
node scripts/verify-baseline-inventory.mjs

# 2. Client static checks (zero warnings) and test toolchain checks
npm --prefix client run lint -- --max-warnings 0
npm --prefix client run test:lint
npm --prefix client run test:typecheck

# 3. Independent production builds
npm --prefix client run build
npm --prefix server run build

# 4. Real server HTTP + MongoDB contract & fixture-safety suite (rebuilds server first)
ARADHANA_TEST_MONGO_URI=mongodb://127.0.0.1:27017/aradhana_baseline_test \
  npm --prefix server run test:baseline

# 5. Full controlled-browser baseline suite (auth/profile/logger + sensor replay/lifecycle)
npm --prefix client run test:baseline
```

Targeted sub-suites:

```bash
ARADHANA_TEST_MONGO_URI=mongodb://127.0.0.1:27017/aradhana_baseline_test \
  npm --prefix server run test:baseline -- --testNamePattern tracer

ARADHANA_TEST_MONGO_URI=mongodb://127.0.0.1:27017/aradhana_baseline_test \
  npm --prefix server run test:baseline -- --testNamePattern fixture-safety

npm --prefix client run test:baseline -- --grep "auth tracer"
npm --prefix client run test:baseline -- --grep "sensor tracer"
npm --prefix client run test:baseline -- --grep sensor
```

## Fresh Independent Gate Outcomes (2026-12-10)

All checks below ran freshly against the final Phase 1 codebase with an isolated loopback `mongod` (`ARADHANA_TEST_MONGO_URI=mongodb://127.0.0.1:27018/aradhana_baseline_test`). No check was skipped, and no zero-test run occurred.

| Check | Command | Selected / Outcome | Observed Duration | Evidence Scope |
|---|---|---|---|---|
| Inventory verifier | `node scripts/verify-baseline-inventory.mjs` | Pass: 52 API files, 75 HTTP methods + 1 WS endpoint, 21 UI actions | `0.09s` | Source-only + test-link audit |
| Client lint | `npm --prefix client run lint -- --max-warnings 0` | Pass: 0 errors, 0 warnings | `22.24s` | Static analysis |
| Client test lint | `npm --prefix client run test:lint` | Pass: 0 errors, 0 warnings | `1.72s` | Static analysis |
| Client test typecheck | `npm --prefix client run test:typecheck` | Pass: 0 TypeScript errors | `2.43s` | Static analysis |
| Client production build | `npm --prefix client run build` | Pass: 1,825 modules (`dist/assets/index-*.js` 513.84 kB; existing >500 kB chunk advisory noted) | `9.39s` (`1.07s` Vite) | Build |
| Server production build | `npm --prefix server run build` | Pass: EFC `0.12.1` emitted `server/dist/` | `3.83s` | Build |
| Server baseline suite | `npm --prefix server run test:baseline` | Pass: `17/17` passed, `0` skipped (`2` tracer, `11` HTTP contracts, `4` fixture-safety) | `6.29s` (`2.07s` Vitest) | Real HTTP + MongoDB persistence |
| Browser baseline suite | `npm --prefix client run test:baseline` | Pass: `25/25` passed, `0` skipped (`9` auth/profile/logger in `baseline.spec.ts`, `16` sensor tracer/error/lifecycle in `sensors.spec.ts`) | `46.43s` (`45.3s` Playwright) | Controlled-network Chromium |

## Raw Synthetic Sensor Trace Format and Expected Observations

All synthetic traces and accounts contain synthetic values only (coordinates near `(27, 85)` and `@example.invalid` / `@example.test` addresses; no personal locations or real credentials).

- **Navigation trace (`client/tests/fixtures/traces/navigation.json`):** Array of `{ input, heading, calibrating, distance }` steps.
  - Each `input` is a discriminated record (`kind: "gps"` with `lat`, `long`, `accuracy`, or `kind: "orientation"` with `alpha`, `beta`, `gamma`, `absolute`, optional `webkitCompassHeading`) plus:
    - `atMs`: nondecreasing synthetic replay schedule clock (controls Playwright virtual clock advancement).
    - `sampleTimestamp`: original sensor sample timestamp, kept distinct from `atMs` and deliberately never sorted so duplicate (`1000`, `2000`) and out-of-order (`900`, `1900`) timestamps remain testable.
    - `ordinal`: strictly increasing input sequence number.
  - `validateTrace` in `client/tests/helpers/sensors.ts` rejects negative/decreasing `atMs`, non-increasing `ordinal`, invalid coordinate bounds, or malformed orientation payloads.
- **Expected baseline observations (`client/tests/sensors.spec.ts`):**
  - Replaying `navigation.json` twice in two fresh Chromium contexts produces byte-identical ordered observations (`atMs`, rendered heading text `hdg 359°` → `hdg 13°`, calibration banner toggling when `absolute: false` with non-null `alpha`, server-driven arrival heading `Have you reached Synthetic Courtyard?` at `distance: 5`, and exact outgoing `{ type: "location", lat, long, accuracy }` WebSocket frames).
  - Outgoing location frames do **not** currently include `sampleTimestamp` (recorded as current baseline behavior; Phase 4 `GPS-04` adds timestamp/accuracy/sequence validation).
  - Both HUD-only vendor-failure fallback and the controlled `a-scene` / `a-video` animation path (verifying active `requestAnimationFrame` follow calls) execute deterministically.
- **GPS error trace (`client/tests/fixtures/traces/errors.json`):** Covers standard GeolocationPositionError codes `1` (`PERMISSION_DENIED`), `2` (`POSITION_UNAVAILABLE`), and `3` (`TIMEOUT`), injected into the app's real `watchPosition` error callback followed by valid fix recovery and clean teardown.
- **Lifecycle disposal verification (`client/tests/sensors.spec.ts`):** Tracks app-owned geolocation watches, event listeners, animation frames, timeouts, intervals, simulated media tracks, and Pathfinder WebSockets separately from browser/framework activity. Verifies zero residual owned resources and zero resurrection across 3 start/stop video cycles, route unmount during pending `/user-progress`, `/ws/ticket`, vendor script load, or delayed `ws.onopen`, retired late callbacks, side-quest intervals/toast timers, autoplay rejection tap fallback, and pending `loaded` scene listeners.

## Evidence Taxonomy

| Evidence Label | Meaning in This Baseline |
|---|---|
| `real-http-mongo` | Executed against freshly built `server/dist/src/api` routes mounted via `express-file-cluster/testing` with real Express/EFC auth middleware, real bcrypt, real cookies, and an isolated loopback MongoDB database. |
| `controlled-browser` | Executed in real Chromium against the mounted React/RTK Query application served by Vite, with network/WebSocket/vendor/sensor boundaries intercepted deterministically in-process. |
| `source-only` | Verified by reading tracked handler, helper, model, and React component source code without automated runtime execution in Phase 1. |
| `physical-device-pending` | Behavior that depends on real handheld sensors, camera hardware, OS browser permissions, or outdoor GPS reception and cannot be proven on desktop Chromium. |

## Feature Inventory Summary (`docs/baseline-inventory.json`)

The machine-checkable inventory at `docs/baseline-inventory.json` is validated by `scripts/verify-baseline-inventory.mjs` against every git-tracked file under `server/src/api/**` (`52` files, `75` HTTP method exports), the custom WebSocket server (`server/src/ws/pathfinder.ts`), and all concrete routes/actions in `client/src/App.tsx`.

| Surface | `implemented-and-tested` | `implemented-but-unverified` | `placeholder` | `external-device-pending` | Total |
|---|---|---|---|---|---|
| Server API + WS | `7` | `42` (`41` HTTP + `1` WS) | `27` | `0` | `76` |
| Client UI Actions | `7` | `13` | `0` | `1` | `21` |

### Tested Baseline Contracts (`implemented-and-tested`)

- **Real HTTP + MongoDB (`server/tests/baseline.test.ts`):** `POST /auth/login`, `GET /auth/me`, `POST /auth/refresh`, `POST /auth/logout`, `GET /admin/users`, `GET /visiting-places`, `GET /visiting-routes` (plus 401/403 denial with unchanged counts on `POST /visiting-places` and `POST /visiting-routes`, which remain classified `implemented-but-unverified` until admin 201 creation is also HTTP-tested).
- **Controlled Chromium (`client/tests/baseline.spec.ts` and `client/tests/sensors.spec.ts`):** Login form success/error, global RTK Query 401 refresh + single retry / failed-refresh redirect without looping, user/admin `ProtectedRoute` redirects, `/profile` edit draft preservation through refetch + cancel/reopen + save + sign-out, `/admin/waypoint-logger` unsupported/error geolocation feedback and watch cleanup, and `/explore` synthetic GPS/orientation replay, HUD fallback, controlled video follow RAF, error injection, and session lifecycle disposal.

### Recognized Placeholder Scaffolds (`placeholder` — 27 HTTP Methods Across 17 Files)

These routes exist in `server/src/api/` with `// TODO:` stubs and perform no real persistence or verification. They are documented honestly as scaffolds and are **not** implemented in Phase 1:

- **2FA endpoints (4 methods):** `GET /auth/2fa/setup` returns literal static strings `{ qrCode: "otpauth://totp/...", secret: "BASE32SECRET" }`; `POST /auth/2fa/setup`, `POST /auth/2fa/verify`, and `POST /auth/2fa/disable` return 200 success for any non-empty `code` without TOTP checks or DB writes.
- **Password change (1 method):** `POST /auth/change-password` validates non-empty fields and returns `200 { message: "Password changed successfully" }` without checking `oldPassword` or updating the stored hash.
- **Session management (2 methods):** `GET /auth/sessions` always returns `{ sessions: [] }`; `DELETE /auth/sessions/:id` returns a revoked message without revoking any token or session.
- **User account, activity, dashboard, settings (6 methods):** `GET /user/account` echoes JWT claims without compiling stored user records; `DELETE /user/account` returns scheduled deletion without checking password or deleting data; `GET /user/activity` returns empty `{ activities: [], total: 0 }`; `GET /user/dashboard` returns empty `{ stats: {}, recentActivity: [], quickActions: [] }`; `GET /user/settings` returns hardcoded defaults and `PUT /user/settings` echoes input without saving (note: client `SettingsPage` stores dark mode and a non-wired notifications flag in `localStorage` only).
- **Admin CSV export (1 method):** `GET /admin/users/export` returns a header-only CSV (`id,name,email,role,createdAt\n`) with zero rows.
- **Admin management, roles, and unused analytics (13 methods):** `GET/POST /admin/admins`, `GET/PUT/DELETE /admin/admins/:id`, `GET/POST /admin/roles`, `GET/PUT/DELETE /admin/roles/:id`, and `GET /admin/analytics/{revenue,traffic,users}` return hardcoded empty/zeroed payloads or echo request input without database access.

## Known Baseline Limitations and Defects (Not Blessed)

1. **Logout does not revoke server tokens (`POST /auth/logout`):** Clears `efc_token` and `efc_refresh_token` browser cookies only. As asserted in `server/tests/baseline.test.ts`, a previously copied access JWT continues authenticating until expiry and the account's persisted `refreshToken` remains unchanged in MongoDB.
2. **No visible GPS error feedback in Pathfinder (`client/src/pages/PathfinderPage.tsx`):** *(Resolved in Phase 4 `04-03` via `GpsSession` + `[data-testid="gps-status-banner"]`)* — At Phase 1 baseline, `navigator.geolocation.watchPosition`'s error callback displayed no user-facing error state; Phase 4 added visible recovery banners for codes 1/2/3, stale fixes, degraded accuracy, and WS reconnects (verified in `client/tests/sensors.spec.ts`).
3. **`model3d` fullscreen gesture layer occludes header back button (`client/src/pages/PathfinderPage.tsx`):** The interactive 3D overlay renders at `z-40` over the `z-20` top header bar containing `End navigation`, blocking direct pointer taps on that button while a 3D model overlay is open.
4. **Connection-local WebSocket tracking without freshness or serialization (`server/src/ws/pathfinder.ts`):** `location` frames omit timestamps, server `lastLocation` has no staleness/accuracy validation, and `confirm_visit` / quiz attempts / reward redemptions use non-atomic read-modify-write updates (tracked for Phases 3 and 4).
5. **Unbounded full-collection scans:** `GET /admin/users`, `GET /admin/analytics`, `GET /users/leaderboard`, `GET /users/search`, and `GET /user-progress/summary` load full collections or perform N+1 lookups (tracked for Phase 3 `APP-03`).
6. **Physical-device behavior unmeasured:** No Android or iPhone field measurements, camera frame times, or real compass/GPS accuracy readings exist yet. All physical-device acceptance remains pending for Phase 6 (`VAL-02`).
