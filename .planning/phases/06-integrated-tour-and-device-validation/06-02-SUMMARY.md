---
phase: 06-integrated-tour-and-device-validation
plan: "02"
subsystem: device-field-validation
tags: [android, ios, https, field-validation, checkpoint, val-02]
requires:
  - phase: 06-01
    provides: Passing automated full-stack PostgreSQL integrated tour and composite gate
provides:
  - Published physical device/browser matrix, quantitative release budgets, and 5-scenario HTTPS field capture protocol (`docs/device-field-validation.md`)
  - Explicit blocking human checkpoint (`06-02-02`) for physical Android Chrome and iOS Safari field measurements
affects: [06-03, milestone-audit]
key-files:
  created:
    - docs/device-field-validation.md
  modified: []
requirements-completed: []
requirements-pending: [VAL-02]
status: paused_at_human_checkpoint
duration: ~6m
completed: pending-human-checkpoint
---

# Phase 06 Plan 02: Physical Device Matrix, Budgets, and Field Validation Summary

**Published `docs/device-field-validation.md` with the Android Chrome and iOS Safari matrix, quantitative release budgets, and 5-scenario HTTPS capture protocol; paused honestly at blocking human checkpoint `06-02-02` (`VAL-02` remains PENDING physical devices).**

## Task Status

| Task | Status | Notes |
|------|--------|-------|
| `06-02-01` Publish device/browser matrix, release budgets, and repeatable field capture protocol | **DONE** | Committed in `docs/device-field-validation.md` with Android Chrome & iOS Safari target specs, GPS/compass/frame-time/media/visual-anchor budgets, 5 outdoor/indoor scenarios, and evidence log template. |
| `06-02-02` Capture and verify real Android and iPhone field sessions (`checkpoint:human-verify`) | **PENDING** | Blocked on physical Android and iPhone hardware on an HTTPS secure origin. Per `T-06-02` and milestone honesty policy, desktop Playwright and Demo Mode runs are **not** substituted for real device sign-off. |

## Honesty & Security Gate (`T-06-02`)

- **Android (Chrome):** `PENDING` — no physical Android device session recorded yet.
- **iPhone (Safari):** `PENDING` — no physical iPhone device session recorded yet.
- **`VAL-02` status:** **Pending** until both physical device sessions are executed over HTTPS and logged against the budgets in `docs/device-field-validation.md`.
