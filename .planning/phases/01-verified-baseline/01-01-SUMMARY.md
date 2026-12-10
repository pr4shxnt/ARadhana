---
phase: 01-verified-baseline
plan: "01"
subsystem: testing
tags: [efc, vitest, mongodb, http, auth, fixture-safety]
requires: []
provides:
  - Real EFC HTTP and MongoDB auth/content/access contract suite
  - Fail-closed owned fixture namespaces and failure-path cleanup regressions
affects: [postgresql, auth, baseline]
tech-stack:
  added: []
  patterns: [build-before-mounted-route-tests, explicit-cookie-jar, owned-mongo-fixtures]
key-files:
  created:
    - server/vitest.config.ts
    - server/tests/helpers/database.ts
    - server/tests/helpers/http.ts
    - server/tests/baseline.test.ts
  modified: [server/package.json]
key-decisions:
  - Explicit ARADHANA_TEST_MONGO_URI only; never load application .env or fall back to a source URI.
  - Use emitted real routes, real bcrypt, EFC middleware and default Mongoose connection without app/queue bootstrap.
  - Record logout cookie clearing and retained copied-token validity as separate observations.
requirements-completed: [BASE-02]
coverage:
  - id: D1
    description: Real login/current-user/refresh/logout and content/access contracts against owned Mongo fixtures
    requirement: BASE-02
    verification:
      - kind: integration
        ref: ARADHANA_TEST_MONGO_URI=mongodb://127.0.0.1:27017/aradhana_baseline_test npm --prefix server run test:baseline
        status: pass
    human_judgment: false
  - id: D2
    description: Fixture guards, competing ownership, foreign sentinel preservation and failure/rerun cleanup
    requirement: BASE-02
    verification:
      - kind: integration
        ref: server/tests/baseline.test.ts#fixture-safety
        status: pass
    human_judgment: false
actuals:
  tokens: 6848
  tasks: 3
  commits: 3
plan_head_before: 9132da343dd98d0a73b7b2b22316617ddabc2820
plan_head_after: 864099aefa3bd765a0fefc7e4f983cc6a50394fe
duration: approximately 8min
completed: 2026-12-10
status: complete
---

# Phase 1 Plan 1: Real HTTP and Owned Mongo Baseline Summary

**Seventeen real HTTP/persistence and fixture-safety regressions exercise emitted EFC 0.12.1 routes without altering application handlers or models.**

## Accomplishments

- Added a root-invocable non-watch `test:baseline` script that rebuilds before mounting `dist/src/api` through public `express-file-cluster/testing`.
- Real user/admin login, current-user, invalid/missing credentials, suspended accounts, malformed/missing auth, role protection, refresh rotation/persistence/replay/expiry/body-token behavior and browser logout contracts pass.
- Place DTOs, opaque string identifiers, numeric route ordering/filtering, empty routes and invalid queries are asserted; denied content writes leave counts unchanged.
- Fixture configuration rejects unsafe/non-loopback/options-bearing/ordinary database URIs before connection. Runs derive UUID-suffixed names, validate owner/database markers before writes/deletes and delete only recorded IDs bearing the run owner. No database drops, application seeds, Redis or SMTP are used.
- Real fixture probes prove disjoint owners, repeated cleanup, refusal after identity/marker/record-ownership changes, cleanup after an injected failure, preserved abandoned-run records and a foreign sentinel in the same namespace. Finally blocks close all owned connections/listeners.

## Task Commits

| Task | Commit | Result |
|---|---|---|
| 01-01-01: login/current-user tracer and safe fixtures | `7ee60b8` | 2 tracer cases pass; rerun passes before expansion |
| 01-01-02: retained auth/content/access contracts | `aba1758` | 13 cases pass |
| 01-01-03: fixture failure/ownership/rerun safety | `864099a` | 4 fixture-safety cases; full 17-case run passes |

## Verification

All commands run from repository root with explicit `ARADHANA_TEST_MONGO_URI=mongodb://127.0.0.1:27017/aradhana_baseline_test`; the helper derives a different actual database for every context/run.

| Command | Outcome |
|---|---|
| `npm --prefix server run test:baseline -- --testNamePattern tracer` | 2/2 selected pass, run twice; runner approximately 1.8s |
| `npm --prefix server run test:baseline` after contract expansion | 13/13 pass; runner 2.15s |
| `npm --prefix server run test:baseline -- --testNamePattern fixture-safety` | 4/4 selected pass; 13 unrelated tests excluded by the explicit name filter; runner 2.0s |
| Final `npm --prefix server run test:baseline` | Fresh build passes; 17/17 pass, zero skips; runner 2.93s, normal process exit |

Node 22.23.2, npm 10.9.8, EFC 0.12.1, Vitest 4.1.10, Mongoose 8.24.1 and bcrypt 5.1.1. No dependencies installed. Package staging included only the new test script; the pre-existing EFC dependency upgrade and other setup changes remain uncommitted.

## Deviations from Plan

1. **[Rule 3 — Execution environment]** The sandbox's loopback Mongo connection failed with `EPERM`. An escalated read-only ping succeeded, then the authorized isolated HTTP/Mongo tests ran outside that sandbox. This was network permission denial, not absent MongoDB.
2. **[Test strategy deviation]** The plan labels characterization tasks `tdd="true"`, but its application behavior already exists and production behavior changes are prohibited. The first valid real tracer run was green. No artificial failing assertions or temporary production defects were introduced to manufacture RED evidence. All task commits are truthful test additions; no RED→GREEN compliance is claimed. Global `tdd_mode` is false. This differs from the plan's requested initial failing assertion while satisfying the retained-behavior baseline goal.

## TDD Gate Compliance

No asserted RED→GREEN sequence: these are characterization tests of existing handlers plus test-only infrastructure. Plan frontmatter is `type: execute`, and global TDD enforcement is disabled. The initial sandbox connection failure was a prerequisite failure and is explicitly **not** counted as RED evidence.

## Observed Limitations

- Logout clears both browser cookies, but a copied access JWT still authenticates and stored refresh state remains present. The suite records this limitation; it does not claim revocation or fix production auth behavior.
- Tests exercise the documented helper's real router/middleware and persistence; full app startup, CORS, email queues and physical-device tracking are outside this evidence.
- SIGKILL cannot guarantee cleanup. A later run receives a fresh namespace and never adopts old records. Cleanup leaves empty test databases/collections rather than dropping databases.
- BASE-02 remains pending in REQUIREMENTS until all sibling plans declaring it finish; this summary's required coverage field identifies this plan's contribution.

## Next Plan Readiness

Ready for 01-02 browser tooling and client auth refresh/retry baseline. Required loopback database permission and explicit safe test URI are documented above.

## Self-Check: PASSED

All five declared files exist, all three task commits are reachable on the current branch, no stubs/skipped required cases or production handler/model changes were introduced, and the final full test command passed all 17 cases. Actuals measure the realized committed diff (characters/4) and three commits between the recorded plan heads, excluding this summary/tracking closeout.
