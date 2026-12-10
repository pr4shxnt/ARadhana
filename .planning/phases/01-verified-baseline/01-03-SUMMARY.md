---
phase: 01-verified-baseline
plan: "03"
subsystem: client
tags: [react, playwright, lint, profile, geolocation, aframe]
requires:
  - phase: 01-02
    provides: Pinned browser runner and actual-router auth tracer
provides:
  - Profile draft preservation through refetch with retained account and role contracts
  - Logger capability feedback and owned-watch cleanup regressions
  - Zero-warning client lint and typed AR runtime surface
affects: [baseline, sensors, tracking]
tech-stack:
  added: []
  patterns: [event-initialized-profile-drafts, structural-ar-types, browser-capability-probes]
key-files:
  created:
    - .planning/phases/01-verified-baseline/01-03-RED.json
  modified:
    - client/src/pages/ProfilePage.tsx
    - client/src/pages/admin/WaypointLoggerPage.tsx
    - client/src/pages/PathfinderPage.tsx
    - client/tests/helpers/api.ts
    - client/tests/baseline.spec.ts
key-decisions:
  - Initialize profile draft only when opening edit; fetched display data may change without overwriting typed fields.
  - Prove real RTK refetch using failed-save invalidation, without exposing a production test hook.
  - Keep AR changes entirely structural; preserve all tracking math, rendering and payloads.
requirements-completed: [BASE-01, BASE-02]
coverage:
  - id: D1
    description: Mounted login, role redirects, profile draft/refetch/cancel/save and logout contracts
    requirement: BASE-02
    verification:
      - kind: e2e
        ref: npm --prefix client run test:baseline -- --grep auth|profile|logger
        status: pass
    human_judgment: false
  - id: D2
    description: Logger unsupported/error feedback and owned watch cleanup on navigation
    requirement: BASE-02
    verification:
      - kind: e2e
        ref: client/tests/baseline.spec.ts#logger
        status: pass
    human_judgment: false
  - id: D3
    description: Zero-warning lint, test typecheck and both production builds after structural AR typing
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
  tokens: 5281
  tasks: 2
  commits: 3
plan_head_before: 2440165c57084f05e88ac7b4ea3bc5f84335a725
plan_head_after: 55b43de59930eb59f0e79cd7c44e5807f290038b
duration: approximately 9min
completed: 2026-12-10
status: complete
---

# Phase 1 Plan 3: Retained Client Behavior and Lint Repairs Summary

**Nine actual-page browser regressions protect account, role and logger behavior; client lint now has zero errors and warnings with both production builds passing.**

## Accomplishments

- Removed redundant Profile fetch-to-draft mirroring. The actual page retains user-entered name/email through a failed-save-triggered RTK refetch, shows updated fetched values outside the form, resets on cancel/reopen, clears stale errors, sends intended save fields and signs out through the real mutation/router.
- Added real login success/failure and both user/admin route denial checks. Controlled response fixtures remain at network boundaries and reject unexpected API/external traffic.
- Lazily initialized unsupported geolocation feedback in the logger; success/error callbacks and watch cleanup are unchanged. Browser probes verify capability absence, visible callback errors and zero live owned watches after navigation, including React StrictMode's setup/cleanup replay.
- Replaced seven AR `any` accesses with minimal vector/quaternion/box/object3D/entity/THREE structural types and removed exactly two unused disable comments. Math, heading coefficients, location/frame payloads, DOM attributes and scene behavior remain unchanged.
- Preserved existing setup/EFC changes. No dependencies installed, production rules relaxed, vendor bundles edited or test files added to the production TypeScript graph.

## Task Commits

| Task | Commit | Result |
|---|---|---|
| 01-03-01 RED browser contract | `88ab568` | Actual profile draft-overwrite assertion fails; classifier confirms RED |
| 01-03-01 effect repair | `203b5d5` | Nine auth/profile/logger cases pass; feedback rerun passes |
| 01-03-02 structural AR typing | `55b43de` | Zero-warning lint, typecheck, both builds and nine browser cases pass |

## Verification

| Command | Outcome |
|---|---|
| Initial `npm --prefix client run lint -- --max-warnings 0` | Reproduced baseline 9 errors and 2 warnings before repairs |
| `npm --prefix client run --silent test:baseline -- --grep profile --reporter=junit` before production edits | One test executed and failed: expected My Unsaved Draft, received Latest Visitor |
| `node /home/niqqa/.codex/gsd-core/bin/gsd-tools.cjs check tdd-red-evidence .planning/phases/01-verified-baseline/01-03-RED.json --raw` | `RED_EVIDENCE_OK`, actual assertion failure, no skips/load errors |
| `npm --prefix client run test:baseline -- --grep 'auth|profile|logger'` after repair | 9/9 pass, zero skips, 15.5s |
| Post-commit tracer feedback rerun | 9/9 pass, zero skips, 14.2s |
| `npm --prefix client run lint -- --max-warnings 0` | Pass: zero errors and warnings |
| `npm --prefix client run test:typecheck` | Pass |
| `npm --prefix client run build` | Pass; existing >500kB bundle-size advisory remains |
| `npm --prefix server run build` | Pass, fresh emitted output |
| Final `npm --prefix client run test:baseline` | 9/9 pass, zero skips, 16.0s |

Node 22.23.2; existing exact Playwright 1.64.1 and matching installed Chromium reused. No physical-device quality claim is made. Tests/config remain outside production `src` inclusion.

## TDD Gate Compliance

The profile task has a genuine RED→GREEN sequence: `88ab568` precedes and is an ancestor of `203b5d5`. The unchanged JUnit report, planned expected/actual values and semantic assessment are persisted in `01-03-RED.json`. The failing test executed actual React, RTK mutation/invalidation/refetch and profile rendering; its assertion observed the mirroring effect overwriting a typed draft. It was not a missing service, fixture, import or syntax error. Structural AR typing is behavior-neutral and its verification uses lint/typecheck/build plus the retained browser suite; no additional artificial RED was introduced.

## Deviations from Plan

- **[Rule 3 — Execution environment]** Sandboxed Vite startup failed. Authorized browser commands ran with escalated loopback/Chromium access. Missing runtime was never treated as a passing skip.
- **[Rule 1 — Test infrastructure]** Initial expansion exposed a fixture endpoint typo (`/ar/points` versus actual `/user/points`), cleanup observation before React passive effects settled, and a Sign out accessible name including its hint. Corrected the fixture, used bounded `expect.poll` on owned handles, and matched the actual visible button name. Test-only TypeScript diagnostics were fixed with a declared probe interface and `Reflect.deleteProperty`; no production lint rule was weakened.

## Known Stubs

None introduced. Empty trips/analytics and synthetic accounts are deliberate controlled network fixtures, not replacement application screens. Existing logger input placeholder attributes are normal form guidance. Physical AR behavior and sensor lifecycle coverage remain assigned to plan 01-04 and later field-validation phases.

## Next Plan Readiness

Ready for 01-04 sensor replay/lifecycle coverage and verified feature inventory. Shared BASE-01/BASE-02 remain pending in REQUIREMENTS until plan 01-04 is summarized and phase verification runs.

## Self-Check: PASSED

All six changed/created deliverable files exist. Task commits `88ab568`, `203b5d5` and `55b43de` are reachable from HEAD. Both task acceptance criteria and all plan verification commands passed. No tracked file deletions or unrelated setup changes were staged.
