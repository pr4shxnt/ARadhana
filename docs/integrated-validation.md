# Automated Integrated Tour Validation Report (`VAL-01`)

**Date:** 2026-12-11  
**Stack:** React 19 + Vite 8 + Express File Cluster 0.12.1 (`defineTable` + `pg` + `drizzle-orm`) + PostgreSQL 18 (`127.0.0.1:55432`)  
**Evidence Scope:** Automated full-stack server + PostgreSQL + Chromium Playwright validation (physical Android/iPhone field trials are tracked separately in `docs/device-field-validation.md` under `VAL-02`).

---

## 1. Integrated End-to-End Journeys Verified

### A. Full-Stack Browser + Live PostgreSQL Tour (`client/tests/integrated-tour.spec.ts`)
Executed via `npm --prefix client run test:integrated` (`client/scripts/run-integrated-e2e.mjs`), which provisions an isolated marked PostgreSQL schema, runs all 3 versioned migrations, boots the real compiled EFC server (`server/tests/helpers/pg-runtime.mjs`) with credentialed CORS, and drives the real React client with zero API or WebSocket mocks:
1. Real `/login` authentication against PostgreSQL (`http-only` cookies).
2. Real `/explore` place listing and single-watch `PathfinderPage` session (`watches === 1`, no `gps-new-camera`).
3. Realistic ~1.3 Hz walking approach + `>= 2s` dwell arrival across 3 checkpoints (`start`, `milestone`, `end`) confirmed over live WebSocket `confirm_visit` → `"Trip complete!"`.
4. Immediate `refetchSummary()` on `exitNavigation()` revealing `"Badge earned"` and `"Give quiz"` (real stale-cache bug caught and fixed during `06-01`!).
5. Real `/quiz/:placeId` 5-question submission → `"5 of 5 correct"` (`+35` AR points → balance `65`).
6. Real `/redeem` redemption (`Canteen tea voucher`, `30` pts → balance `35`).
7. Real `Revisit` (`POST /user-progress/reset`) + re-walking 2 checkpoints → once-ever preservation (`balance === 35`).
8. Direct PostgreSQL ledger reconciliation after browser teardown: `wallet_total === 35`, `ledger_sum === 35`, zero mismatches.

### B. Server Integrated Concurrency, Recovery & Re-Seed Suite (`server/tests/pg-integrated.test.ts`)
- Runs real PostgreSQL operational seed scripts (`seedAdmin`, `seedOrchid`, `seedPashupati`).
- Walks all 8 Orchid checkpoints over sequenced WS with a mid-tour socket drop + fresh-ticket reconnect.
- Executes 5× concurrent quiz submissions (`1×200`, `4×409`) and 5× concurrent identical-key redemptions (`1` debit, all `200`).
- Verifies injected transaction rollback (`failAt: 'after_redemption'`) leaves wallet & ledger unchanged.
- Verifies progress reset + re-walk once-ever rule, repeatable re-seeding after user activity, and `runAuditPoints()` (`reconcileAllWallets()`) zero-mismatch confirmation.

---

## 2. Composite Automated Verification Gate (2026-12-11)

All 10 verification commands executed sequentially in one uninterrupted run with **zero skipped required checks**:

| Command | Result | Details |
|---|---|---|
| `npm --prefix server run build` | **PASS** | Compiled `server/dist/` (zero Mongoose models) |
| `npm --prefix server run test:pg` | **PASS (9 files, 33/33)** | Auth, content/WS, visit/quiz/redeem concurrency & rollbacks, O(1) reporting, scripts, cutover, WS GPS policy, integrated tour |
| `npm --prefix server run test:postgres` | **PASS (12 files, 44/44)** | Phase 2 schema constraints, migrations, seeds, synthetic import/reconcile/recovery |
| `npm --prefix client run lint -- --max-warnings 0` | **PASS (0 errors, 0 warnings)** | Full client + tracking + test ESLint |
| `npm --prefix client run test:lint` | **PASS** | Baseline test lint |
| `npm --prefix client run test:typecheck` | **PASS** | Test TypeScript project |
| `npm --prefix client run build` | **PASS** | Client production bundle (`tsc -b && vite build`) |
| `npm --prefix client run test:unit` | **PASS (10/10)** | ENU GPS filter, dwell/hysteresis, local guidance, tilt/rotation compass, visual-anchor capability & fallback |
| `npm --prefix client run test:baseline` | **PASS (33/33, 39.1s)** | Playwright auth, profile, logger, single-watch GPS, zero-rerender compass, GPU disposal, visual-anchor fallback |
| `npm --prefix client run test:integrated` | **PASS (1/1, 22.9s)** | Live React + compiled PostgreSQL 18 full tour/quiz/redeem/reset + DB ledger reconciliation (`35 === 35`) |
