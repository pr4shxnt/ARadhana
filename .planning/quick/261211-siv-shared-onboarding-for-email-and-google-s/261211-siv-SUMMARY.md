---
phase: quick-261211-siv
plan: "01"
subsystem: auth
status: complete
tags: [onboarding, postgres, google-oauth, react, profile]
requires:
  - phase: 03-application-migration-and-consistent-rewards
    provides: PostgreSQL identity, runtime migration and HTTP test infrastructure
provides:
  - Shared provider-independent profile completion with live routing state
  - Saved and editable unique username and private international phone
  - Additive migration and real PostgreSQL, OAuth and browser regression evidence
affects: [signup, profiles, auth-routing, runtime-migrations]
tech-stack:
  added: []
  patterns: [live account routing authority, database-constrained completion, atomic unique username claim, account-keyed form draft]
key-files:
  created: [server/src/migrations/20261211150000_user_onboarding.ts, server/src/lib/onboarding.ts, server/src/api/user/onboarding.ts, server/tests/helpers/runtimeMigrations.ts, server/tests/pg-onboarding.test.ts, client/src/pages/OnboardingPage.tsx, client/tests/onboarding.spec.ts]
  modified: [server/src/model/Identity.ts, server/src/api/auth/me.ts, server/src/api/auth/register.ts, server/src/api/user/profile.ts, server/src/lib/dto.ts, server/src/lib/identity.ts, client/src/App.tsx, client/src/components/ProtectedRoute.tsx, client/src/pages/RegisterPage.tsx, client/src/pages/ProfilePage.tsx, client/src/store/api/authApi.ts, client/src/store/api/userApi.ts, docs/baseline-inventory.json, docs/verified-baseline.md, scripts/verify-baseline-inventory.mjs]
key-decisions:
  - Completion is a server-owned persisted timestamp independent of email/password or Google credentials; email verification alone never completes a profile.
  - Normal signup retains its verification notice and login redirect, now saving supplied username and phone; shared onboarding follows successful sign-in.
  - Existing incomplete visitors also complete their profile; administrators bypass onboarding.
  - Usernames normalize to lowercase and have database uniqueness; phones normalize to international +digits and are not unique or SMS-verified.
  - Historical Phase 2 model/migration/catalog fixtures remain unchanged; application HTTP fixtures apply the runtime-only additive migration.
requirements-completed: [ONBOARD-01, ONBOARD-02, ONBOARD-03]
coverage:
  - id: D1
    description: Both signup methods reach shared prefilled onboarding and persist completion across reload and future sign-in
    requirement: ONBOARD-01
    verification:
      - {kind: integration, ref: server/tests/pg-google-oauth.test.ts, status: pass}
      - {kind: e2e, ref: client/tests/onboarding.spec.ts, status: pass}
    human_judgment: false
  - id: D2
    description: Normal signup saves username and phone; unique claims are race-safe and migrations preserve existing accounts
    requirement: ONBOARD-02
    verification:
      - {kind: integration, ref: server/tests/pg-onboarding.test.ts, status: pass}
    human_judgment: false
  - id: D3
    description: Profile fields remain editable and private; browser form preserves drafts and renders without mobile overflow in both themes
    requirement: ONBOARD-03
    verification:
      - {kind: integration, ref: server/tests/pg-onboarding.test.ts, status: pass}
      - {kind: e2e, ref: client/tests/onboarding.spec.ts, status: pass}
    human_judgment: false
actuals:
  tokens: 16126
  tasks: 3
  commits: 6
commits: 6
plan_head_before: 5a6fd7e223989253d45ff8ce11080559ed972b3a
plan_head_after: 792cafbcb6c095deff302797d79ec0de6165cb33
duration: 13min
completed: 2026-12-11
---

# Quick 261211-siv: Shared Signup Onboarding Summary

**Email/password and Google visitors now complete one prefilled profile form, with unique username and private phone saved in PostgreSQL and editable later.**

## Accomplishments

- Added `/onboarding` outside app navigation, guarded by live `/auth/me` account state. Incomplete visitors are redirected there from protected app routes; anonymous visitors return to login, administrators retain their own home, and completed visitors skip onboarding. Network failures show a retry action instead of silently granting access.
- Prefilled name, read-only sign-in email, saved username/phone and available Google avatar. Account-keyed form state preserves typed drafts after server conflicts and is cleared when accounts switch. Auth-cache updates after successful completion prevent redirect loops.
- Wired formerly ignored signup username and phone controls into the registration request and persistence. Old clients omitting either field can still register and supply the missing details after login. Normal signup's verification notice and login redirect remain intact.
- Added an additive runtime migration with nullable `username`, `phone` and `onboardingCompletedAt` columns. Database checks enforce canonical username/phone format and complete-profile requirements. Unique username claims produce one winner under simultaneous case-varied requests. Completion atomically uses the authenticated account, rejects client identity/role/email/timestamp fields, and preserves the original completion timestamp on retry.
- Added private profile display/editing for username and phone, normalized server validation, clean duplicate-username errors and live Auth cache refresh after edits. Public profile/search endpoints do not expose phone. Existing OAuth PKCE/state/nonce/token behavior is unchanged; real mock-provider tests verify saved details survive another Google login.
- Added endpoint/UI inventory entries and a `real-http-postgres` evidence category. Inventory validation reports 55 tracked API files, 78 HTTP exports plus one WebSocket endpoint, and 22 UI actions. Phase 6's physical-device checkpoint and ROADMAP are untouched.

## Task Commits

1. `a49bac6` — RED: real registration omitted profile fields; browser stayed on dashboard instead of onboarding.
2. `8074eec` — Task 1 GREEN: additive schema, persisted details, live account gate and shared form.
3. `bf08acf` — RED: profile updates ignored username/phone.
4. `8bbd67b` — Task 2 GREEN: profile editing, Google parity, migration/validation/privacy/race tests and browser fixtures.
5. `2a364c2` — Task 3: endpoint/UI inventory and measured behavior documentation.
6. `792cafb` — Explicit browser console/runtime error regression.

## Verification

| Command/check | Result |
|---|---|
| `npm --prefix server run build` | Passed; final rebuild after source changes |
| `server/node_modules/.bin/tsc --noEmit -p server/tsconfig.json` | Passed |
| `npm --prefix server run test:pg` with private owned test environment | **41/41 passed**, 11 files, 0 skipped, 28.21s |
| `npm --prefix client run lint -- --max-warnings 0` | Passed, 0 errors/warnings |
| `npm --prefix client run test:lint` | Passed |
| `npm --prefix client run test:typecheck` | Passed |
| `npm --prefix client run build` | Passed; existing bundle-size advisory remains |
| `npm --prefix client run test:baseline` | **45/45 passed**, 0 skipped, 50.6s |
| Final console/runtime-error assertion, selected shared-onboarding entry test | **1/1 passed**, 1.4s; no page or console errors |
| `npm --prefix client run test:integrated` | **1/1 passed**, 23.0s; wallet and ledger both 35 |
| `node scripts/verify-baseline-inventory.mjs` | Passed: 78 HTTP exports, 79 API/WS entries, 22 UI actions |
| `git diff --check` | Passed |

The PostgreSQL tests verify pre-existing account preservation, second migration application, database CHECK rejection, optional old-client registration, scalar/type/format validation, server-owned completion state, idempotent completion, forbidden anonymous/admin completion, normalized profile edits, phone privacy and simultaneous username claims. The real OAuth suite completes a Google account and signs it in again without overwriting the saved profile.

The browser suite covers normal signup payload/login/prefill, Google-style dashboard entry/prefill, duplicate conflict draft/focus preservation, load retry, logout/account switch, anonymous/admin routing, completed-profile skipping, saved profile editing/reload, and small mobile/desktop light/dark layout. Four full-page screenshots under `/tmp/aradhana-onboarding-{mobile,desktop}-{light,dark}.png` were inspected; no overflow or obscured controls was found.

## Migration and Privacy Evidence

The new versioned runtime migration was applied to marked owned test schemas, repeated without changing the existing account's identity/credentials/dates, and applied through the full compiled runtime migration sequence in the integrated E2E run. No retained or production database was migrated. Runtime migrations must be applied before serving this updated app. Down migration is explicitly documented as removing collected profile columns and was not run on retained data.

Phone is not SMS-verified; the UI and inventory state that limitation. There is no phone lookup or public phone display. No new dependency, provider permission or external API was added.

## Deviations from Plan

- **[Rule 3 — verification infrastructure]** Existing browser fixtures represented returning users without completion data. They now explicitly include a valid completed profile; the existing failed-save test's exact request assertions include username/phone. Production routing was not weakened for legacy fixtures.
- **[Rule 3 — inventory vocabulary]** The verifier previously allowed only Mongo HTTP evidence. Added the accurate `real-http-postgres` category for the new PostgreSQL-tested endpoint rather than mislabeling it as Mongo/source-only evidence.
- Runtime HTTP tests apply only the new runtime additive migration through the same native migration `up` implementation. The separate historical Phase 2 schema and catalog remain unchanged. Full integrated E2E independently applies every compiled runtime migration.

## Advisories and Execution Notes

- Required integration runs needed reviewed escalation because sandbox restrictions block loopback sockets and child-process inventory calls. The first restricted attempts failed before assertions; those attempts are not counted as passing evidence. Final full required suites had zero skipped cases.
- Vite retains its existing greater-than-500kB bundle advisory. Test terminals report the existing color-environment advisory. Existing sensor/error-injection suites deliberately block the AR vendor bundle and emit expected AR.js load errors; the new onboarding normal path emits no console/runtime errors.
- All three tasks are complete. No goal-blocking stubs or deferred implementation remain. Physical Android/iPhone field acceptance is still pending in the separate milestone; this quick task does not claim it.
- The parent orchestrator owns the final quick-task STATE row and planning-artifact commit. This executor did not modify STATE, ROADMAP or milestone requirement status.
- Final tracking: the quick-task CLI could not migrate the legacy STATE table because the pre-existing Phase 6 verification status is outside its accepted vocabulary. The orchestrator used GSD's same schema-backed `migrateQuickTasksTable` and `appendQuickTaskRow` helpers directly, preserving all historical rows and the pending device checkpoint. No phase status was changed to bypass this bookkeeping issue.

## Self-Check: PASSED

Created form, endpoint, migration, shared validators, runtime migration helper and both regression files exist. All six task commits are reachable from HEAD. Actual commit count is measured over `5a6fd7e..792cafb`; diff size 64,504 characters / 4 = 16,126 estimated tokens across 28 changed files. Required build, database, browser, integrated-tour and inventory checks passed.
