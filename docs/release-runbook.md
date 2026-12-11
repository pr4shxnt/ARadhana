# ARadhana Release, Migration & Recovery Runbook (`VAL-03`)

**Milestone:** ARadhana — Reliable Navigation and PostgreSQL  
**Date:** 2026-12-11  
**Framework:** `express-file-cluster` `0.12.1` (`defineTable` + `pg` + `drizzle-orm`, `autoSync: false`)  
**Security Note (`T-06-03`):** This runbook intentionally contains **zero** real passwords, JWT secrets, API keys, or credentialed database URLs. Supply all secrets exclusively through deployment environment configuration.

---

## 1. Runtime Prerequisites & Environment Configuration

| Component | Required Version / Config | Notes |
|---|---|---|
| **Node.js** | `22.23.2` (`.nvmrc`) | ESM packages throughout; server imports `.js` (NodeNext) |
| **PostgreSQL** | PostgreSQL 16+ (verified on 18) | Primary application persistence; zero MongoDB/Mongoose runtime dependency |
| **Redis** | Redis 7+ | Retains existing BullMQ transactional-email queue (`server/src/tasks/SendEmail.ts`) |
| **HTTPS Origin** | Valid TLS certificate | Mandatory on physical phones for `getUserMedia`, `geolocation`, and iOS `DeviceOrientationEvent.requestPermission()` |

### Required Server Environment Variables (Placeholders Only)
- `DATABASE_URL=postgresql://<user>:<password>@<host>:5432/<database>` (must use `postgres://` or `postgresql://`)
- `JWT_SECRET=<high-entropy-secret>`
- `REDIS_URL=redis://<host>:6379`
- `CORS_ORIGINS=https://<client-origin>` (comma-separated allowlist; `credentials: true`)
- `CROSS_SITE_COOKIES=true|false` (`true` when client and API use different HTTPS sites)
- `PORT=3000`
- Seed-only variables (only when invoking `seed:admin`): `SEED_ADMIN_EMAIL`, `SEED_ADMIN_NAME`, `SEED_ADMIN_PASSWORD` (`>= 8` non-whitespace chars; never logged)

### Required Client Build Variables (`client/.env.example`)
- `VITE_API_URL=https://<api-origin>/v1/api`
- `VITE_WS_URL=wss://<api-origin>`

### Connection Pool Budget (`server/efc.config.ts`)
- `autoSync: false` (all schema changes owned by versioned SQL migrations)
- `databasePool: { max: 2, idleTimeoutMs: 5000, connectionTimeoutMs: 3000, preparedStatements: { max: 20 } }`
- `workers: 2` maximum in production cluster mode (`<= 4` pooled connections total per node)

---

## 2. Clean Install, Versioned Migrations & Non-Destructive Seeding

```bash
# 1. Install dependencies & build both packages
npm --prefix server ci && npm --prefix server run build
npm --prefix client ci && npm --prefix client run build

# 2. Apply versioned PostgreSQL migrations (never enable autoSync in production)
DATABASE_URL="<pg-url>" npm --prefix server run pg:efc -- migrate

# 3. Verify schema & constraint validation against model definitions
DATABASE_URL="<pg-url>" npm --prefix server run pg:efc -- migrate status

# 4. Seed sample tours, quizzes, and initial admin (repeatable & non-destructive)
DATABASE_URL="<pg-url>" npm --prefix server run seed:orchid
DATABASE_URL="<pg-url>" npm --prefix server run seed:pashupati
DATABASE_URL="<pg-url>" SEED_ADMIN_EMAIL="<email>" SEED_ADMIN_NAME="<name>" SEED_ADMIN_PASSWORD="<password>" \
  npm --prefix server run seed:admin

# 5. Audit wallet-to-ledger consistency (read-only; exits 1 on any mismatch)
DATABASE_URL="<pg-url>" server/node_modules/.bin/tsx server/src/scripts/fixPoints.ts
```

---

## 3. Data Import Rehearsal, Rollback & Disaster Recovery

- **Fresh-Start Authorization (2026-12-11):** The operator explicitly confirmed no retained production MongoDB dataset needed migration (`DB-07` fresh-start scope).
- **Retained-Source Import Tooling (if ever migrating an existing MongoDB database in the future):**
  - Never mutate the source MongoDB database.
  - Run read-only inventory, staged conversion, reconciliation, and recovery drills via `npm --prefix server run pg:import` (documented in `docs/postgresql-import-rehearsal.md`, verified across 44/44 synthetic tests in `npm --prefix server run test:postgres`).
  - Verify `fixPoints.ts` (`reconcileAllWallets()`) reports `ok: true, mismatches: []` before switching traffic.
- **Database Backup & Recovery:**
  1. Take a `pg_dump --format=custom` snapshot before any migration or seed run.
  2. Test restore into a fresh schema/database and run `server/src/scripts/fixPoints.ts` to confirm `wallets.total === COALESCE(SUM(rewardevents.points), 0)` for every user.
  3. On deployment failure, roll back the application binary and restore the pre-migration snapshot; never run destructive `DELETE` statements against `visits`, `quizattempts`, `redemptions`, or `rewardevents`.

---

## 4. Verified Features vs. Explicitly Inventoried Placeholder Endpoints

Verified against `node scripts/verify-baseline-inventory.mjs` (`status: OK`, 75 tracked API methods across `server/src/api/`):

- **Implemented & Verified on PostgreSQL:** Auth (`register`, `login`, `me`, `refresh` with single-use rotation, `logout` with session revocation, `change-password`, `forgot-password`, `reset-password`, `verify-email`), user profile & avatar, public user search/profile, `visiting-places` CRUD, `visiting-routes` CRUD & bulk, `user-progress` start/read/reset/summary, `/ws/ticket` & `/ws/pathfinder` (validated/sequenced/coalesced), place `quiz` CRUD & atomic single-attempt submission, `user/points` & idempotent conditional `user/points/redeem`, bounded O(1) `users/leaderboard`, `admin/analytics`, `admin/dashboard`, `user/dashboard`, and `admin/users` management.
- **Inventoried Placeholders (Out of Scope for This Milestone — Deferred to `EXT-03`):** Scaffold endpoints documented in `docs/baseline-inventory.json` (`auth/2fa/*`, `auth/sessions/*`, `user/account`, `user/activity`, `user/settings`, `admin/admins/*`, `admin/roles/*`, `admin/analytics/{revenue,traffic,users}`, `admin/users/export`). Do not advertise these as production-ready.

---

## 5. Tracking Fallback & Remaining Device Limitations

- **Single GPS Pipeline (`docs/gps-pipeline.md`):** One application-owned `watchPosition` feeds ENU-filtered fixes (`reportedAccuracyMeters >= rawAccuracyMeters`) to local Haversine/bearing guidance, smooth A-Frame camera interpolation, and sequenced WS telemetry. Entry stays strictly `<= thresholdMeters` with `accuracy <= 20 m` and `2 s` dwell; exit uses `+5 m` hysteresis.
- **Compass & AR Presentation (`docs/compass-ar-stability.md`):** Tilt/rotation-compensated `CompassProcessor` locks strictly to `webkit` > `absolute` > labeled `relative` (`tau = 180 ms`), updating HUD via refs with 0 sensor-frequency React rerenders. Removed Three.js geometries/materials/textures and `<video>` buffers are disposed deterministically, and `End navigation` sits at `z-50` above all overlays.
- **Visual-Anchor Fallback (`docs/visual-anchor-prototype.md`):** Vendored AR.js `a-marker` prototype is capability-gated; unsupported browsers (plain HTTP, missing camera/WebGL, desktop) or `> 3 s` marker lock loss fall back automatically to stabilized compass-anchored placement.
- **Remaining Physical-Device Limitations (`VAL-02`):** Physical Android Chrome and iOS Safari outdoor field sessions have **not yet been executed** (`docs/device-field-validation.md`). Real-world GNSS urban-canyon multipath, magnetometer interference, camera frame-time (`p95 <= 33 ms`), and sunlight marker visibility must be validated on physical handsets before public field launch.

---

## 6. Complete 31-Requirement Traceability Matrix (`BASE-01`..`VAL-03`)

| ID | Phase | Status | Verification Evidence & Reproducible Command |
|---|---|---|---|
| **BASE-01** | 1 | **VERIFIED** | `docs/verified-baseline.md` — `npm --prefix client run lint -- --max-warnings 0 && npm --prefix client run build && npm --prefix server run build` |
| **BASE-02** | 1 | **VERIFIED** | `docs/baseline-inventory.json`, `scripts/verify-baseline-inventory.mjs` (`75` API methods OK), `client/tests/baseline.spec.ts` |
| **BASE-03** | 1 | **VERIFIED** | `client/tests/helpers/sensors.ts`, `client/tests/sensors.spec.ts` — `npm --prefix client run test:baseline` |
| **DB-01** | 2 | **VERIFIED** | `server/efc.config.ts`, `docs/postgresql-foundation.md` — `npm --prefix server run test:postgres` (`44/44`) |
| **DB-02** | 2 | **VERIFIED** | `server/src/model/{Identity,Content,Journey,Rewards,ImportState}.ts` — `npm --prefix server run test:postgres` |
| **DB-03** | 2 | **VERIFIED** | `server/postgres/tests/constraints.test.ts` — `npm --prefix server run test:postgres` |
| **DB-04** | 2 | **VERIFIED** | `server/src/model/Content.ts` & migrations `000200`/`000300` — `npm --prefix server run test:postgres` |
| **DB-05** | 2 | **VERIFIED** | `server/src/migrations/20261210000{100,200,300}_*.ts` — `npm --prefix server run test:postgres` |
| **DB-06** | 2 | **VERIFIED** | `server/postgres/src/lib/seedContent.ts`, `server/postgres/src/seeds/admin.ts` — `npm --prefix server run test:postgres` |
| **DB-07** | 2 | **VERIFIED (Fresh-Start Scope)** | Operator approved fresh PostgreSQL start on 2026-12-11 (no retained source to migrate); synthetic rehearsal/reconcile/recovery passed in `npm --prefix server run test:postgres` (`docs/postgresql-import-rehearsal.md`) |
| **APP-01** | 3 | **VERIFIED** | `server/tests/{pg-auth,pg-content,pg-cutover}.test.ts`, `docs/postgresql-application-cutover.md` — `npm --prefix server run test:pg` |
| **APP-02** | 3 | **VERIFIED** | `server/src/scripts/*`, `server/tests/pg-scripts.test.ts` (zero `mongoose`/`defineModel` in `server/src/`) — `npm --prefix server run test:pg` |
| **APP-03** | 3 | **VERIFIED** | `server/src/lib/reporting.ts`, `server/tests/pg-reporting.test.ts` (O(1) query counts at 2 vs 26 users) — `npm --prefix server run test:pg` |
| **TXN-01** | 3 | **VERIFIED** | `server/src/lib/proximity.ts`, `server/tests/pg-txn-visits.test.ts` (10× concurrent visits, rollbacks, reset once-ever) — `npm --prefix server run test:pg` |
| **TXN-02** | 3 | **VERIFIED** | `server/src/lib/quiz.ts`, `server/tests/pg-txn-quiz-redeem.test.ts` (10× concurrent quiz 1×200/9×409, rollback) — `npm --prefix server run test:pg` |
| **TXN-03** | 3 | **VERIFIED** | `server/src/lib/rewards.ts`, `client/src/store/api/arApi.ts`, `server/tests/pg-txn-quiz-redeem.test.ts` (idempotent replay, overspend race) — `npm --prefix server run test:pg` |
| **TXN-04** | 3 | **VERIFIED** | `reconcileAllWallets()`, `server/src/scripts/fixPoints.ts`, `server/tests/{pg-txn-visits,pg-txn-quiz-redeem,pg-scripts,pg-cutover}.test.ts` |
| **GPS-01** | 4 | **VERIFIED** | `client/src/lib/tracking/gpsSession.ts`, `PathfinderPage.tsx` (removed `gps-new-camera`), `client/tests/sensors.spec.ts` (`watches === 1` across 3 restarts) |
| **GPS-02** | 4 | **VERIFIED** | `client/src/lib/tracking/{enu,gpsFilter}.ts`, `client/tests/tracking/gps-pipeline.test.ts`, `docs/gps-pipeline.md` (`-80.5%` stationary RMS, honest uncertainty) |
| **GPS-03** | 4 | **VERIFIED** | `client/src/lib/tracking/localGuidance.ts`, `client/tests/sensors.spec.ts` (local updates under stalled WS, `stale_seq` rejected) |
| **GPS-04** | 4 | **VERIFIED** | `server/src/ws/pathfinder.ts`, `server/tests/pg-ws-gps.test.ts` (validation, fix-age/accuracy gates, 30-frame flood coalesced `maxConcurrency === 1`) |
| **GPS-05** | 4 | **VERIFIED** | `client/src/lib/tracking/arrivalState.ts`, `client/tests/tracking/gps-pipeline.test.ts`, `client/tests/sensors.spec.ts` (`dwell=2s`, `+5m` exit hysteresis, 0 chatter) |
| **GPS-06** | 4 | **VERIFIED** | `GpsSession` + `[data-testid="gps-status-banner"]`, `client/tests/sensors.spec.ts` (codes 1/2/3, stale-fix watchdog, reconnect non-replay) |
| **AR-01** | 5 | **VERIFIED** | `client/src/lib/tracking/compass.ts`, `client/tests/tracking/compass.test.ts`, `client/tests/sensors.spec.ts` (tilt/rotation math, non-alternating source lock, labeled fallback) |
| **AR-02** | 5 | **VERIFIED** | `client/src/lib/tracking/compass.ts`, `docs/compass-ar-stability.md` (`tau=180ms`, `-40%` jitter @ 60Hz, rate-invariant 15–120Hz, 359°↔1° wrap) |
| **AR-03** | 5 | **VERIFIED** | `client/src/lib/ar/arSceneComponents.ts`, `PathfinderPage.tsx`, `client/tests/sensors.spec.ts` (0 extra renders / 100 events, smooth camera, `<= 1` RAF across 5 transitions) |
| **AR-04** | 5 | **VERIFIED** | `client/src/lib/ar/mediaManager.ts`, `PathfinderPage.tsx`, `client/tests/sensors.spec.ts` (`>= 6` Three.js disposals, deduplicated preload, unforced `z-50` `End navigation`) |
| **AR-05** | 5 | **VERIFIED** | `client/src/lib/ar/visualAnchor.ts`, `docs/visual-anchor-prototype.md`, `client/tests/tracking/visual-anchor.test.ts`, `client/tests/sensors.spec.ts` (SHA-256 vendor audit, marker lock + compass fallback) |
| **VAL-01** | 6 | **VERIFIED** | `docs/integrated-validation.md`, `server/tests/pg-integrated.test.ts`, `client/tests/integrated-tour.spec.ts` (all 10 composite commands passed, live PG `35 === 35`) |
| **VAL-02** | 6 | **PENDING (Physical Devices)** | `docs/device-field-validation.md` — matrix, budgets, and 5-scenario HTTPS capture protocol complete; **physical Android Chrome & iOS Safari field sessions awaiting handsets** |
| **VAL-03** | 6 | **VERIFIED** | `docs/release-runbook.md` (this document) — setup, migrations, recovery, placeholder boundaries, tracking fallbacks, and 31/31 requirement traceability verified |
