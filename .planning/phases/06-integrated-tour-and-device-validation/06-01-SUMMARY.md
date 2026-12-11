---
phase: 06-integrated-tour-and-device-validation
plan: "01"
subsystem: integrated-e2e-validation
tags: [playwright, postgresql, full-stack, e2e, reconciliation, val-01]
requires:
  - phase: 05-04
    provides: Stabilized GPS, compass, A-Frame components, GPU disposal, and visual-anchor fallback
provides:
  - Full-stack Playwright + real PostgreSQL 18 E2E tour runner (`client/scripts/run-integrated-e2e.mjs`, `client/playwright.integrated.config.ts`, `client/tests/integrated-tour.spec.ts`)
  - Integrated server tour, concurrency, rollback, re-seed, and reconciliation test (`server/tests/pg-integrated.test.ts`)
  - Fix in `PathfinderPage.tsx` calling `refetchSummary()` on `exitNavigation()` so completed-tour badges and quiz buttons appear immediately without reload
  - Recorded 10-command composite verification report (`docs/integrated-validation.md`)
affects: [06-02, 06-03]
key-files:
  created:
    - client/playwright.integrated.config.ts
    - client/scripts/run-integrated-e2e.mjs
    - client/tests/integrated-tour.spec.ts
    - server/tests/pg-integrated.test.ts
    - docs/integrated-validation.md
  modified:
    - client/package.json
    - client/playwright.config.ts
    - client/eslint.config.js
    - client/src/pages/PathfinderPage.tsx
    - server/tests/helpers/pg-runtime.mjs
requirements-completed: [VAL-01]
duration: ~12m
completed: 2026-12-11
---

# Phase 06 Plan 01: Automated Full-Stack Integrated Tour Validation Summary

**Built and passed the full-stack Playwright + live PostgreSQL 18 integrated tour suite and all 10 composite server/client verification gates with zero skipped checks.**

## Highlights

- Caught and fixed a real UX stale-cache bug: `PathfinderPage.exitNavigation()` now calls `void refetchSummary()` so `"Badge earned"` and `"Give quiz"` render immediately when exiting a completed tour.
- Full-stack `npm --prefix client run test:integrated` drove real `/login` → `/explore` → live 3-checkpoint WS tour → `/quiz/:placeId` → `/redeem` → `Revisit` reset & once-ever re-walk against PostgreSQL 18 with direct DB verification (`wallet_total === ledger_sum === 35`).
- All 10 composite commands passed: `server:build`, `test:pg` (**33/33**), `test:postgres` (**44/44**), `client:lint --max-warnings 0`, `test:lint`, `test:typecheck`, `client:build`, `test:unit` (**10/10**), `test:baseline` (**33/33**), `test:integrated` (**1/1**).
