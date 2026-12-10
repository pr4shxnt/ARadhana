---
phase: 01-verified-baseline
plan: "02"
subsystem: testing
tags: [playwright, chromium, react, rtk-query, auth]
requires:
  - phase: 01-01
    provides: Real server auth contract and DTO evidence
provides:
  - Mounted React auth refresh/retry and failed-refresh redirect regressions
  - Local-only browser fixtures with independently linted and typechecked tooling
affects: [baseline, client, sensors]
tech-stack:
  added: ["@playwright/test 1.64.1", "Chromium 156.0.8078.4 revision 1248"]
  patterns: [controlled-browser-network, explicit-refresh-response-barrier, isolated-browser-contexts]
key-files:
  created:
    - client/playwright.config.ts
    - client/tests/helpers/api.ts
    - client/tests/baseline.spec.ts
    - client/tsconfig.tests.json
  modified: [client/package.json, client/package-lock.json, client/eslint.config.js, client/.gitignore]
key-decisions:
  - Pin official established Playwright 1.64.1 with its matching browser; preserve all previous lockfile package entries.
  - Exercise real App and RTK Query against controlled loopback HTTP responses, without production code changes.
  - Disable trace, video and screenshots; never persist authenticated storage; generated artifacts stay temporary and ignored.
requirements-completed: [BASE-02]
coverage:
  - id: D1
    description: Mounted application refreshes once and retries once after unauthorized response, or redirects after failed refresh without looping
    requirement: BASE-02
    verification:
      - kind: automated_ui
        ref: npm --prefix client run test:baseline -- --grep "auth tracer"
        status: pass
    human_judgment: false
  - id: D2
    description: Browser fixtures enforce local-only traffic and test tooling passes independent lint and TypeScript checks
    requirement: BASE-02
    verification:
      - kind: other
        ref: npm --prefix client run test:lint
        status: pass
      - kind: other
        ref: npm --prefix client run test:typecheck
        status: pass
      - kind: automated_ui
        ref: client/tests/baseline.spec.ts#auth tracer
        status: pass
    human_judgment: false
actuals:
  tokens: 2564
  tasks: 2
  commits: 2
plan_head_before: 684cd7b55d5bdc62de9b99ab02aa666208fcf398
plan_head_after: 40522d19b8f9c6287ae5a71a5b5d7bafe694dae2
duration: approximately 7min
completed: 2026-12-10
status: complete
---

# Phase 1 Plan 2: Real Browser Auth Tracer Summary

**Chromium exercises the actual React router and RTK Query unauthorized-refresh-retry path, with exact request counts and independently checked browser tooling.**

## Accomplishments

- Added exact-pinned Playwright Test 1.64.1 and its matching Chromium 156.0.8078.4 (revision 1248); no prior framework package resolution or metadata changed.
- A fresh browser context per case navigates the actual protected `/settings` route. A controlled refresh-response barrier proves no protected content renders before refresh completes, then asserts exactly one original-request retry on success. Failed refresh renders the real login page with no retry loop.
- Explicit loopback API/WS environment, strict-port fresh Vite server, one worker, zero retries and bounded timeouts prevent unknown-server reuse and hidden flaky retries. Browser HTTP/WS routing rejects and records unexpected traffic; both cases assert an empty unexpected-traffic list.
- Added independent test TypeScript/zero-warning ESLint commands. Node globals are scoped to the browser config only; production rules and build inputs remain unchanged. Reports/results/auth-state paths are ignored, and no authenticated state, tokens, screenshots or traces are persisted.

## Task Commits

| Task | Commit | Result |
|---|---|---|
| 01-02-01: browser auth tracer | `78af05e` | 2/2 browser cases pass; required feedback rerun also passes |
| 01-02-02: scoped static checks and artifacts | `40522d1` | Scoped lint, strict TypeScript and 2/2 browser cases pass |

## Package Gate Resolution

The research candidate 1.65.2 had been flagged only for a recent publication. The selected final release is **1.64.1, published 2026-10-14T11:58:13.696Z**, rather than that candidate. The [official installation guide](https://playwright.dev/docs/intro) identifies `@playwright/test`; the [Microsoft release](https://github.com/microsoft/playwright/releases/tag/v1.64.1) confirms this established release. npm metadata returned `git+https://github.com/microsoft/playwright.git`, no deprecation, and integrity `sha512-IaYGml/nSOiZWROfPtuIL7neuu9qDOZ3TNvNljUIrhDMxiGTgPjzj/g9p9RxpS2tSepPDRY+UwAaEeiKtUvIAg==`. This resolves the recent-release concern for the chosen version using source provenance and an established release; no unresolved package-name assumption was used.

First selected 1.58.2 installed successfully, but its browser installer rejected Ubuntu 26.04. Before any task commit, verified and selected 1.64.1 from the same official package, which supports the host and installs/launches its matching Chromium without a platform override. No similarly named package was substituted. Official [web-server](https://playwright.dev/docs/test-webserver) and [mock API](https://playwright.dev/docs/mock) docs ground the test configuration and network interception.

## Verification

| Command | Outcome |
|---|---|
| `npm --prefix client run test:baseline -- --grep "auth tracer"` | 2/2 pass, zero skips; first valid completed-browser run 6.2s |
| Required tracer feedback rerun | 2/2 pass, zero skips; 5.0s |
| `npm --prefix client run test:lint` | Pass, zero warnings |
| `npm --prefix client run test:typecheck` | Pass |
| Auth tracer after static-check configuration | 2/2 pass, zero skips; 5.5s |
| `git check-ignore` for report/results/auth-state examples | All three generated paths ignored |
| `git diff --check` | Pass |

Node 22.23.2 and npm 10.9.8. Browser binary installed through `node client/node_modules/playwright/cli.js install chromium`. All browser runs use explicit controlled local endpoints and close their browser/server processes normally. No production build or full production lint claim is made here; those gates remain in plan 01-03.

## Deviations from Plan

1. **[Rule 3 — Execution environment]** The initial sandbox browser command could not start its Vite child process. The authorized test suite ran successfully with escalation. An early browser launch overlapped binary extraction and returned `ETXTBSY`; after installation completed, all three complete runs passed. These are prerequisite/process failures, never RED assertion evidence.
2. **[Test strategy deviation]** Existing client retry behavior already satisfies the baseline assertions. No fabricated failing expectation or temporary production defect was added to manufacture RED. Task 01-02-01 was characterized with passing real-browser tests, not an asserted RED→GREEN cycle; global TDD mode is false. This deviation is recorded in WINDOWS.md for review.

## Issues Encountered

The initial npm install reported 20 audit vulnerabilities across the existing dependency graph (10 moderate, 9 high, 1 critical). No unrelated `npm audit fix` or framework upgrade was performed. npm rewrote unrelated existing `libc` lock metadata; restored every prior package entry byte-for-structure while retaining only the new Playwright entries. The final exact version and matching binary run natively on Ubuntu 26.04.

## Known Stubs

None in the delivered test tooling. Synthetic auth fixtures are intentional network-boundary controls; real server auth is independently covered in plan 01-01. Desktop Chromium does not establish physical-phone sensor quality.

## Next Phase Readiness

Ready for plan 01-03 behavior-preserving production lint repair and expanded browser regressions. BASE-02 remains pending until all declaring sibling plans complete.

## Self-Check: PASSED

All four created files exist; both task commits are ancestors of HEAD. Required static checks and both selected browser tests pass without skips, no production source changes were made, and existing setup/EFC working changes remain untouched.
