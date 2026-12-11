---
phase: 06-integrated-tour-and-device-validation
plan: "03"
subsystem: release-runbook-and-traceability
tags: [runbook, migration, recovery, traceability, val-03]
requires:
  - phase: 06-01
    provides: Integrated full-stack PostgreSQL validation evidence (`docs/integrated-validation.md`)
  - phase: 06-02
    provides: Physical device matrix, budgets, and honest pending status (`docs/device-field-validation.md`)
provides:
  - Production-grade release, migration, seed, import rehearsal, and disaster recovery runbook (`docs/release-runbook.md`)
  - Complete 31-row v1 requirement-to-evidence traceability matrix (`BASE-01`..`VAL-03`)
  - Synchronized baseline inventory (`docs/baseline-inventory.json`) passing `scripts/verify-baseline-inventory.mjs`
affects: [milestone-audit]
key-files:
  created:
    - docs/release-runbook.md
  modified:
    - docs/baseline-inventory.json
requirements-completed: [VAL-03]
duration: ~8m
completed: 2026-12-11
---

# Phase 06 Plan 03: Release/Recovery Runbook and 31-Requirement Traceability Summary

**Published `docs/release-runbook.md` covering setup, PostgreSQL migrations/seeds, import rehearsal and recovery, verified vs. placeholder endpoints, tracking fallback/limitations, and the complete 31-requirement traceability matrix.**

## Highlights

- **Operations & Recovery (`docs/release-runbook.md`):** Documents Node 22, PostgreSQL 18, Redis/BullMQ, HTTPS secure origin, bounded pool budgets, placeholder-only environment variables (`T-06-03` secret scan clean), versioned migrations (`pg:efc migrate`), idempotent seeding (`pg:efc seed content|admin`), retained-source import rehearsal (`pg:import`), rollback, and wallet-to-ledger reconciliation (`fixPoints.js`).
- **Feature & Limitation Honesty:** Explicitly separates verified runtime endpoints from the 27 classified placeholder endpoints tracked in `docs/baseline-inventory.json`, documents GPS/compass/visual-anchor fallback behavior, and states remaining physical-device limitations honestly (`VAL-02` `PENDING`).
- **31-Requirement Traceability Matrix:** Every v1 requirement (`BASE-01`..`VAL-03`) links directly to its verification report, automated command, and current status (**30/31 VERIFIED**, **1/31 PENDING** physical Android & iPhone trials).
- **Verification Gate Passed (`exit 0`):**
  - Secret scan clean on `docs/release-runbook.md` and `docs/device-field-validation.md`
  - `node scripts/verify-baseline-inventory.mjs` → `status: "OK"` (`75` tracked API methods)
  - `npm --prefix server run build` → PASS
  - `npm --prefix client run lint -- --max-warnings 0` → PASS
  - `npm --prefix client run build` → PASS
