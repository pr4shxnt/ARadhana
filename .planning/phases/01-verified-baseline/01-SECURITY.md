---
phase: "01"
slug: verified-baseline
status: verified
threats_open: 0
asvs_level: 1
register_authored_at_plan_time: true
created: "2026-12-10"
---

# Phase 1 security verification

Codex performed the configured ASVS L1 source/evidence review inline against the four authored threat models. This verifies their planned controls, not whole-application security or ASVS compliance. Fresh baseline results are recorded in `01-RECHECK.md`: 17 server and 25 browser cases pass.

## Trust boundaries

| Boundary | Data and control |
|---|---|
| Test process → MongoDB | Explicit loopback URI; UUID-owned database and fixture IDs |
| HTTP caller → EFC middleware | Credentials, cookies and roles exercised through real routes |
| Browser → HTTP/WS | Controlled local URLs; unexpected network requests rejected |
| Sensor/socket/media → session | Late callbacks must not recreate retired resources |
| Results → documentation | Synthetic fixtures, named tests and distinct evidence scopes |

## Threat register

| Threat ID | Category | Component | Severity | Disposition | Mitigation evidence | Status |
|---|---|---|---|---|---|---|
| T-01-01 | Tampering | Fixture cleanup | high | mitigate | `server/tests/helpers/database.ts` validates before connection, assigns random namespaces, checks owner marker/IDs/tags before deletion; fixture-safety tests preserve competing-owner sentinel and reject wrong ownership | closed |
| T-01-02 | Spoofing/Elevation | HTTP authorization | high | mitigate | `server/tests/baseline.test.ts`: actual login/cookies, missing/malformed credentials, role denial and denied-write counts | closed |
| T-01-03 | Disclosure | Test evidence | medium | mitigate | Synthetic accounts and test-only secret; HTTP helper stores cookies in memory; no credentialed URI or auth snapshots in reviewed evidence | closed |
| T-01-04 | Denial of service | Test lifecycle | medium | mitigate | `server/vitest.config.ts` bounded hooks/tests; database connector timeouts; HTTP abort deadline and closeAllConnections; finally-based fixture cleanup and injected failure regressions | closed |
| T-01-05 | Disclosure | Browser networking | high | mitigate | `client/playwright.config.ts` loopback env, no persisted auth/artifacts, service workers blocked; `client/tests/helpers/api.ts` aborts unexpected HTTP and closes unexpected WS; specs assert unexpected lists empty | closed |
| T-01-06 | Elevation | Protected routes | medium | mitigate | Real router/RTK code with controlled fixture roles; user/admin cross-role redirect cases; backend authorization tested independently | closed |
| T-01-07 | Denial of service | Auth retry | medium | mitigate | Browser success/failure auth tracer asserts exact request counts and termination; bounded Playwright timeout and zero retries | closed |
| T-01-08 | Denial of service | Navigation lifecycle | high | mitigate | Pathfinder disposal flags, generation invalidation, listener/RAF/media/watch cleanup; 16 sensor cases include 3-cycle release and pending async/scene/socket teardown | closed |
| T-01-09 | Tampering | Retired callbacks | medium | mitigate | `sessionGenerationRef` and socket ownership guards; real-page retired callback regression; recorded RED evidence validates and current GREEN passes | closed |
| T-01-10 | Disclosure | Sensor/evidence fixtures | medium | mitigate | Synthetic coordinates/accounts in traces and controlled API fixtures; report distinguishes source, real HTTP, controlled Chromium and pending phones | closed |
| T-01-11 | Repudiation | Baseline claims | low | mitigate | Exhaustive inventory verifier, named tests, raw traces, exact reproducible root commands and fresh recheck evidence | closed |
| T-01-12 | Elevation | Role routing | medium | mitigate | Both user/admin redirect cases in `client/tests/baseline.spec.ts`, supported by real backend denial checks | closed |
| T-01-13 | Denial of service | Logger watch | medium | mitigate | Owned watch cleanup on effect teardown; unsupported/error/navigation tests pass | closed |
| T-01-14 | Tampering | Profile draft | medium | mitigate | Edit-open initialization and mounted failed-save/refetch/cancel/reopen/save regression; recorded RED evidence and current GREEN | closed |
| T-01-SC | Tampering | Test tooling | high | mitigate | Shared ID intentionally repeated across plans. Plan 02 summary records established Playwright 1.64.1 provenance/release/integrity resolution; local installed test/playwright/core and lock entries agree at 1.64.1 with registry URLs and integrity fields. Other plans reuse dependencies; this session installs nothing | closed |

## Accepted risks

No new accepted risks. Existing logout non-revocation, placeholder handlers, GPS freshness, reward races and physical-device limitations remain explicitly scoped to later phases or milestone exclusions in `docs/verified-baseline.md`. Their documentation is not evidence of mitigation.

## Audit trail

| Date | Unique threats | Closed | Open | Reviewer |
|---|---|---|---|---|
| 2026-12-10 | 15 | 15 | 0 | Codex, inline L1 source/evidence review |

All authored threats have dispositions and control evidence. `threats_open: 0` at the configured high severity threshold; no open below-threshold threats in this register. No deeper L2/L3 or live package-registry audit is claimed.
