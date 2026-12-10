---
phase: "01"
slug: "verified-baseline"
status: validated
nyquist_compliant: true
wave_0_complete: true
created: "2026-12-10"
---

# Phase 1 — Validation Strategy

## Test Infrastructure

| Property | Value |
|----------|-------|
| Server framework | Existing Vitest 4 and EFC 0.12.1 createTestApp, real isolated Mongo fixtures |
| Browser framework | Playwright Test 1.64.1 against real React app, controlled API/WS/media/sensor boundaries |
| Server configuration | server/vitest.config.ts; isolated test DB configuration must fail closed before writes |
| Browser configuration | client/playwright.config.ts with local server/environment and test artifact ignores |
| Quick checks | npm --prefix client run lint -- --max-warnings 0; targeted suites after their creation |
| Full phase checks | Server build, client build, zero-warning lint, real HTTP contracts, browser auth and sensor suites |
| Runtime budget | Measure during first execution; target bounded feedback, no watch mode or arbitrary sleeps |

All referenced infrastructure now exists. Fresh execution evidence is recorded in 01-RECHECK.md: 17 server and 25 browser tests pass without skips, as do lint, typechecking, both builds and inventory verification.

## Sampling Rate

- After each task, run its targeted automated check and assert a nonzero selected-test count.
- After every plan, run all newly established suites affected by it.
- Final phase gate runs fresh independent builds and zero-warning lint plus all required suites.
- Missing database/browser prerequisites must report failure or an explicit pending checkpoint, never a passing skip.

## Per-Task Verification Map

The planned per-task commands below are retained as the validation contract. All named task test selections are covered by the freshly passing full suites in 01-RECHECK.md. Server selections require the explicit safe ARADHANA_TEST_MONGO_URI environment described in docs/verified-baseline.md.

| Task | Requirement | Root-invocable automated command | Failure signal |
|------|-------------|------------------------------------------|----------------|
| 01-01-01 | BASE-02 | `npm --prefix server run test:baseline -- --testNamePattern tracer` | Real login/current-user, safe namespace or cleanup fails; no tracer selected |
| 01-01-02 | BASE-02 | `npm --prefix server run test:baseline` | Auth/content/role or unchanged denied-write assertion fails |
| 01-01-03 | BASE-02 | `npm --prefix server run test:baseline -- --testNamePattern fixture-safety` | Guard permits unsafe writes, cleanup crosses ownership or foreign sentinel changes |
| 01-02-01 | BASE-02 | `npm --prefix client run test:baseline -- --grep "auth tracer"` | Actual retry/redirect fails, browser cannot launch or unexpected external traffic occurs |
| 01-02-02 | BASE-02 | `npm --prefix client run test:lint && npm --prefix client run test:typecheck && npm --prefix client run test:baseline -- --grep "auth tracer"` | Browser infrastructure lint/typecheck or real tracer fails |
| 01-03-01 | BASE-01, BASE-02 | `npm --prefix client run test:baseline -- --grep "auth|profile|logger"` | Real role/draft/form/logger behavior or owned-watch cleanup differs |
| 01-03-02 | BASE-01 | `npm --prefix client run lint -- --max-warnings 0 && npm --prefix client run test:typecheck && npm --prefix client run build && npm --prefix server run build && npm --prefix client run test:baseline` | Lint warnings/errors, typecheck/build or established browser regression fails |
| 01-04-01 | BASE-03 | `npm --prefix client run test:baseline -- --grep "sensor tracer"` | Trace UI/frame expectations or independent replay equality differs |
| 01-04-02 | BASE-03 | `npm --prefix client run test:baseline -- --grep sensor` | Late callbacks affect stopped session, resources accumulate or re-entry fails |
| 01-04-03 | BASE-01, BASE-02, BASE-03 | `node scripts/verify-baseline-inventory.mjs && npm --prefix client run lint -- --max-warnings 0 && npm --prefix client run test:typecheck && npm --prefix client run build && npm --prefix server run build && npm --prefix server run test:baseline && npm --prefix client run test:baseline` | Inventory incomplete/unsupported, any gate fails, required tests skip or selected count is zero |

Server suite: `server/tests/baseline.test.ts`. Browser suites: `client/tests/baseline.spec.ts` and `client/tests/sensors.spec.ts`. Every task requires nonzero selected tests where applicable and explicit failure for missing required services; no pass-with-no-tests mode. Build-first server script prevents stale emitted-route evidence. Quick targeted commands should complete within 60 seconds after provisioning; record observed durations during execution. The final composite gate may take longer and is not the quick feedback loop.

Required boundary coverage:

| Requirement | Observable behavior | Test boundary | Setup dependency |
|-------------|---------------------|---------------|------------------|
| BASE-01 | No lint errors/warnings; both builds succeed | Existing compiler/ESLint scripts plus focused behavior regressions | Narrow fixes and package test/config scoping |
| BASE-02 | Real login, cookie authentication, refresh rotation and logout contract | Real EFC HTTP handlers/middleware and disposable Mongo fixture | Build-before-mount and test DB/bootstrap helper |
| BASE-02 | Place/route DTOs, filtering/order and denied roles | Authenticated HTTP against isolated fixtures; rejected mutations leave data unchanged | Above |
| BASE-02 | Client unauthorized retry and role routing | Real React/RTK Query/ProtectedRoute against controlled responses | Browser runner and API fixtures |
| BASE-02 | Working features distinguished from placeholders | Source-backed feature inventory with test links | Document existing contract defects without blessing them |
| BASE-03 | Timestamped replay gives repeatable UI and emitted-location frames | Real Pathfinder page with synthetic GPS/orientation/permission events | Browser init-script driver, deterministic clock and WS/media controls |
| BASE-03 | Stop/unmount/re-entry and late callbacks do not leak owned resources | Browser counters for app-owned watches/listeners/frames/timers and observed side effects | Driver and explicit ownership accounting |

## Wave 0 Requirements

- [x] Server test config, HTTP listener/cookie helpers, isolated fixture database bootstrap and mandatory no-live-data guard.
- [x] Browser dependency/version and matching binary verified during execution; choose an official pinned release and resolve any install-time metadata issue before install.
- [x] Browser config, deterministic local endpoints, test artifacts excluded from lint/build where appropriate without weakening production checks.
- [x] Controlled API/WS/media fixtures and serializable sensor driver installed before application code.
- [x] Root-invocable non-watch package scripts with no passWithNoTests or silently skipped required suites.

## Manual-Only Verifications

No physical phone is required for this baseline. Review the feature inventory against handler source. Actual camera/compass/GPS quality remains a later field-validation task and must not be reported as passed from these synthetic tests.

## Threat Coverage

- Isolated fixtures must reject the development/source database and clean only their owned test namespace.
- Contract checks must exercise genuine middleware and cookies, including missing/malformed authentication and wrong-role denial.
- Test logs/reports must not expose JWTs, refresh tokens, passwords or authenticated browser storage.
- Sensor harness tests must assert teardown and late-event behavior, including failure/denial paths.

## Validation Sign-Off

- [x] Each planned task has a runnable automated check with an explicit failure signal, or a concrete Wave 0 prerequisite.
- [x] No three consecutive tasks omit an automated check.
- [x] All referenced test infrastructure is created before use.
- [x] No watch-mode flags or zero-test success paths.
- [x] All three phase requirements are assigned to executable plans.
- [x] Independent plan review and full execution gates pass.

**Approval:** Coverage audited inline by Codex on 2026-12-10 against all ten tasks, existing configs/tests, plan summaries and the fresh independent recheck. BASE-01 is covered by lint/build/typecheck gates plus browser regressions; BASE-02 by real HTTP/Mongo and mounted-browser contracts plus exhaustive inventory verification; BASE-03 by 16 sensor/trace/error/lifecycle cases. No missing requirement coverage was found. Human editorial UAT passed on user response "APROVED"; physical-device validation remains later-phase work.

## Validation Audit

| Date | Gaps found | Resolved | Escalated | Evidence |
|---|---|---|---|---|
| 2026-12-10 | 0 | 0 | 0 | 01-RECHECK.md; 17 server / 25 browser tests; static/build/inventory gates; 01-UAT.md |
