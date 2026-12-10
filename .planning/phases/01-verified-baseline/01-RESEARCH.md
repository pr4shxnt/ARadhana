# Phase 1: Verified baseline — Research

**Researched:** 2026-12-10
**Domain:** EFC HTTP contract regression, React lint baseline, deterministic browser sensors
**Confidence:** MEDIUM overall; direct source observations HIGH, external documentation MEDIUM

## User Constraints

No phase CONTEXT.md was supplied. Use the approved project and requirements; there are no additional user preferences to infer. Scope is baseline protection, not PostgreSQL migration, GPS tuning, new features, deployment, or physical-device acceptance. [VERIFIED: .planning/ROADMAP.md:26-36; .planning/PROJECT.md:61-70]

<phase_requirements>
## Phase Requirements

The following requirement descriptions are verbatim, enclosed by a unique source-data delimiter. [VERIFIED: .planning/REQUIREMENTS.md:12-14]

DATA_d8af72c1_START

| ID | Description | Research Support |
|---|---|---|
| BASE-01 | Client lint and both production builds pass, including the existing 9 lint errors and 2 warnings, with reproducible documented commands. | Focused type/effect fixes; root-invocable checks; zero-warning lint gate |
| BASE-02 | Automated baseline checks exercise retained login/refresh/logout, place/route reads and role protection; the feature inventory distinguishes working flows from placeholder endpoints. | Real HTTP routes/auth/cookies and isolated Mongo fixtures; client retry and routing scenarios; source-backed inventory |
| BASE-03 | A deterministic test harness can replay timestamped GPS/orientation samples and control browser sensor errors and cleanup without a physical phone. | Browser init-script sensor driver, explicit replay clock, lifecycle resource counters and repeatability assertions |

DATA_d8af72c1_END
</phase_requirements>

## Project Constraints (from AGENTS.md)

Actionable directives to preserve in every plan: keep EFC 0.12.1 and use installed dist/docs as API authority; preserve REST/WS contracts and opaque client identifiers; inventory existing data before touching it; never assume a source database is disposable; keep current setup/EFC edits intact; stage only intended planning files in planning commits; use a GSD workflow for changes; no deployment is implied. PostgreSQL relationships and race-safe operations remain later milestone work. [VERIFIED: AGENTS.md, Project Constraints, Conventions, and Workflow sections; .planning/PROJECT.md:48-70]

Match local formatting, avoid unrelated churn, use strict TypeScript and backend emitted `.js` imports. Use supported EFC entry points, read installed APIs first, prefer explicit expected-failure results, and avoid added `as any` workarounds. Follow RTK Query and ProtectedRoute conventions. Keep per-frame sensor state in refs/components, clean every watch/listener/frame, and extract focused tracking modules only when needed. Validate external inputs and preserve response shapes/cookie centralization; represent tracking errors honestly. Desktop evidence cannot establish actual camera/compass accuracy. Document unresolved decisions and device checks. [VERIFIED: AGENTS.md, Naming and Formatting, Import Organization, Server Patterns, Frontend Patterns, Errors and Validation, Documentation and Commits]

Project skill discovery and agent-skills query returned no configured project skills. The knowledge-graph status returned disabled; no graph relationships were used. [VERIFIED: session project discovery and `query agent-skills gsd-phase-researcher --skills-only`; `graphify status`]

## Summary

Establish three distinct evidence layers: reproducible build/lint checks; real EFC HTTP contract tests using a disposable, explicitly selected MongoDB database; and a real-browser React harness with synthetic sensors and controlled HTTP/WS/media boundaries. Keep these labels visible in commands and documentation. EFC's helper shares production routing/middleware but does not start database, task, cache, or listener services. Creating another app does not reset global auth or module state. [VERIFIED: server/node_modules/express-file-cluster/dist/docs/guides/testing.md:3-31]

The lint run reproduced all 11 recorded problems: seven explicit-any failures in Pathfinder, two unused-disable warnings there, and synchronous effect-state failures in Profile and WaypointLogger. Fix their causes narrowly; do not relax the rules globally. No production build was rerun during this research, because it writes build artifacts; the prior successful builds remain recorded observations requiring fresh execution evidence in Phase 1. [VERIFIED: session `npm --prefix client run lint`; .planning/PROJECT.md:51-53]

**Primary recommendation:** use installed server Vitest with EFC's real mounted routes, Node HTTP/fetch, and isolated Mongo fixtures; use Playwright for browser trace replay and client behavior, subject to resolving its install-time package gate. Keep regression assertions on observable existing contracts and record known defects separately. [VERIFIED: server/package.json:5-14,25-35; server/node_modules/express-file-cluster/dist/docs/guides/testing.md:19-25] [CITED: https://playwright.dev/docs/mock-browser-apis]

## Architectural Responsibility Map

This is the recommended responsibility assignment, derived from the existing route/client ownership. [VERIFIED: server/src/api/auth/login.ts:29-50; client/src/store/api/baseQuery.ts:24-38; client/src/pages/PathfinderPage.tsx:500-662]

| Capability | Primary tier | Secondary tier | Rationale |
|---|---|---|---|
| Credential validation, issued cookies, refresh persistence | API/backend | MongoDB fixtures | Test actual handlers, bcrypt, JWT signing and account writes |
| Place/route DTOs and role denial | API/backend | MongoDB fixtures | Browser routing alone cannot establish API protection |
| Retry after unauthorized response and role redirect | Browser/client | Controlled HTTP | Exercise the real RTK Query wrapper and ProtectedRoute |
| GPS/orientation callbacks and navigation lifecycle | Browser/client | Controlled WS/media | Drive the real page, then inspect emitted frames and cleanup |
| Build and lint reproducibility | Development toolchain | — | Record independent command results and dependency versions |

## Standard Stack

Retain the installed baseline; do not update framework versions merely because registry latest differs. Installed values read this session: `"version": "0.12.1"` for EFC and `"version": "4.1.10"` for Vitest. [VERIFIED: server/node_modules/express-file-cluster/package.json:1-4; server/node_modules/vitest/package.json:1-5]

| Tool | Version/boundary | Purpose | Recommendation |
|---|---|---|---|
| EFC testing helper | Installed 0.12.1 | Production route/middleware mounting | Import from documented `/testing` entry; no internal subpath imports |
| Vitest | Installed 4.1.10 | Server contracts and fixtures | Reuse; no second server test framework |
| Node HTTP and fetch | Node 22.23.2 observed | Temporary listener and request/cookie assertions | Avoid supertest installation; explicitly manage cookies |
| Existing Mongoose/bcrypt | Installed 8.24.1 / 5.1.1 observed | Real fixture persistence/password verification | Seed only isolated test data |
| Playwright Test | Registry latest 1.65.2 observed, not installed here | Real browser app with synthetic inputs | Install a reviewed, pinned release in client devDependencies during execution |
| Existing ESLint/TypeScript/Vite | Keep lockfile resolution | Lint and production compilation | Do not change lint rules to suppress baseline failures |

EFC and Vitest manifest versions above are source-read values; other installed versions are session command observations from `npm --prefix server ls --depth=0` and `node --version`. Client manifest currently quotes `"lint": "eslint ."` and `"build": "tsc -b && vite build"`; server quotes `"build": "efc build prod"` and `"test": "efc run tests"`. [VERIFIED: client/package.json:6-10; server/package.json:5-9]

New-package authority: Playwright official installation documentation identifies its test runner; browser API mocking and clock controls are documented officially. The npm lookup returned version 1.65.2, registry modification 2026-12-10, creation 2020-09-24, and source repository microsoft/playwright. The gate's `publishedAt` observation was 2026-12-01; do not substitute modification date for exact release publication time. No installation occurred. [CITED: https://playwright.dev/docs/intro] [VERIFIED: session npm registry and package-legitimacy output]

**Proposed installation during execution, after gate resolution:**

```bash
npm --prefix client install --save-dev --save-exact @playwright/test@1.65.2
npm --prefix client exec -- playwright install chromium
```

The version is an observed candidate, not an approved dependency upgrade. Pin the reviewed version and its matching browser binary. [CITED: https://playwright.dev/docs/intro]

### Alternatives considered

| Instead of | Alternative | Decision |
|---|---|---|
| Browser runner | DOM emulator/component-only tests | Browser lifecycle and actual app wiring are the requirement; avoid introducing an emulator plus React testing stack solely for this phase |
| Node HTTP/fetch | Supertest | EFC explicitly supports another HTTP harness; native tools avoid two extra dependencies |
| Real isolated Mongo | Mock every model call | Useful for narrow failures, but does not demonstrate refresh-token persistence, model serialization, or ordering against the real baseline |
| Built JS route mounting | Native dynamic loading of source TypeScript | Use compiled routes first to avoid loader and module-mocking ambiguity |

These are design recommendations grounded in EFC's documented loader and service boundaries, not claims that alternatives are impossible. [VERIFIED: server/node_modules/express-file-cluster/dist/docs/guides/testing.md:19-31]

## Package Legitimacy Audit

| Package | Registry | Age | Downloads | Source repo | Verdict | Disposition |
|---|---|---|---|---|---|---|
| `@playwright/test` [WARNING: flagged as suspicious — verify before using.] | npm | Registry creation 2020-09-24; gate publishedAt 2026-12-01 | Gate observed 147,146,427 weekly | microsoft/playwright | SUS: too-new | Retain candidate; resolve gate before installation |
| supertest / @types/supertest | npm | Initial restricted lookup unavailable | unavailable | unavailable | SUS from unknown metadata | Not recommended; use native HTTP/fetch |

The Playwright gate was rerun with network access and still returned SUS solely for recent publication. Official docs and historical creation mitigate name uncertainty, but do not convert its verdict to OK. Do not tag the name `[VERIFIED: npm registry]`; official documentation is its authority. Under the package protocol, unresolved SUS requires `checkpoint:human-verify` before install; this is an execution-time package check, not a request to stop planning or install anything now. No SLOP packages were found. Postinstall lookup printed no value; this is an observation, not proof about all transitive install behavior. [VERIFIED: session `query package-legitimacy check --ecosystem npm @playwright/test` and npm output] [CITED: https://playwright.dev/docs/intro]

## Architecture Patterns

### System architecture diagram

Recommended testing flow:

```mermaid
flowchart LR
  R[Root verification commands] --> B[Lint and independent production builds]
  R --> T[Vitest fixture process]
  T --> G{Explicit safe test database?}
  G -->|no| F[Fail before writes]
  G -->|yes| M[Temporary Mongo fixture records]
  T --> E[EFC real route and auth middleware]
  E <--> M
  E --> H[HTTP cookie and DTO assertions]
  R --> P[Browser test runner]
  P --> I[Install sensor and clock controls before app code]
  I --> C[Real React app and RTK Query]
  C <--> N[Controlled HTTP and WebSocket boundaries]
  C --> A[UI and emitted-frame assertions]
  C --> D[Stop, unmount, replay late callbacks]
  D --> Z[Resource counters and no-post-stop-effect checks]
```

### Recommended project structure and component responsibilities

All names below are **proposed new targets**, not claims of existing files or created paths. Keep server tests outside production source so EFC build scanning cannot mount them as endpoints. EFC's build explicitly excludes `"!src/**/*.test.*"` and `"!src/**/__tests__/**"`, but separate test roots are clearer. [VERIFIED: server/node_modules/express-file-cluster/dist/cli/index.js:219-241]

| Proposed target | Responsibility |
|---|---|
| server/vitest.config.ts | Non-watch, sequential contract suite; include only server tests |
| server/tests/helpers/http.ts | Ephemeral loopback listener, native request helper, explicit cookie jar, bounded cleanup |
| server/tests/helpers/database.ts | Require test-only URI, database-name safety, fixture creation and owned-record teardown |
| server/tests/baseline.test.ts | Login/refresh/logout/content/role contract cases in one process |
| client/playwright.config.ts | Isolated browser contexts, local Vite webServer, deterministic env, one worker initially |
| client/tests/helpers/sensors.ts | Geolocation callbacks, orientation permission/events, clock and resource diagnostics |
| client/tests/helpers/api.ts | Contract-shaped HTTP fixtures and WS session control |
| client/tests/fixtures/traces/*.json | Timestamped raw synthetic samples plus expected observations |
| client/tests/baseline.spec.ts | Client auth retry, protected routing and narrow lint-related behavior checks |
| client/tests/sensors.spec.ts | Actual Pathfinder start/stop/re-entry and errors/cleanup |
| docs/verified-baseline.md | Root commands, evidence labels, feature inventory and limitations |

### Pattern 1: Real mounted routes with isolated persistence

1. Build server first, then mount the emitted API directory with `createTestApp`; resolve its absolute path from the test module, never assume the caller's cwd. Do not import the application entrypoint, which calls `ignite` and attaches shutdown/socket behavior. The build uses `outDir: 'dist'` and `options.outbase = '.'`; its source entry is `"src/**/*.{ts,mts,js,mjs}"`. Thus the emitted API target is derived from the generator, not guessed. [VERIFIED: server/node_modules/express-file-cluster/dist/cli/index.js:219-241; server/src/index.ts:1-11]
2. Configure one cookie-auth secret per isolated process before handler execution. Do not mock `requireAuth`, token signing, bcrypt, or cookie helpers. Mount real middleware and use legitimate login cookies for role checks. EFC documents process-global auth/logging and normal imported-module caching. [VERIFIED: server/node_modules/express-file-cluster/dist/docs/guides/testing.md:23-31]
3. Connect installed Mongoose to an explicit, unique test database before model operations. EFC's Mongo adapter loads the installed mongoose module and calls its default connection; application seeds already use that same connection pattern. Do not call undocumented EFC connect helpers or invent bootstrap APIs. Where needed, use exported `setDbClient` with the real connection; confirm the wrapper's type rather than adding `as any`. [VERIFIED: server/node_modules/express-file-cluster/dist/chunk-3JQWQF2M.js:34-44,472-486; server/node_modules/express-file-cluster/dist/index.d.ts:1132-1135; server/src/scripts/seedAdmin.ts:12-15]
4. Require a separate proposed test-only environment variable. Reject missing/production-like database names before connecting; require the parsed connection database and cleanup target to match. Create a unique run namespace and track created record IDs. Remove only owned records, close the HTTP listener and disconnect in finally/afterAll. Never invoke existing seed/repair scripts as fixtures or drop the developer database. This safety design follows the approved non-disposable-data constraint. [VERIFIED: .planning/PROJECT.md:65-66; server/src/scripts/seedAdmin.ts:5-9]
5. Use one fixture configuration and sequential cases initially. Import the same **built** model modules that built routes use. Do not mix mocked source models and real emitted models or resetModules as a supposed EFC-state reset. Native route loading and normal module caching are explicitly documented. [VERIFIED: server/node_modules/express-file-cluster/dist/docs/guides/testing.md:19-31] [CITED: https://vitest.dev/guide/mocking/modules]

### Pattern 2: Observable HTTP contracts

Source-backed contract values, verbatim: login has `res.status(400)`, `res.status(401)`, `res.status(403)` and `res.json({ message: 'Logged in' })`; refresh has `res.status(401)` and `res.json({ message: 'Token refreshed' })`; logout has `res.json({ message: 'Logged out successfully' })`. Access/refresh cookie names are `'efc_token'` and `'efc_refresh_token'`. [VERIFIED: server/src/api/auth/login.ts:29-50; server/src/api/auth/refresh.ts:17-37; server/src/api/auth/logout.ts:12-14; server/src/lib/authCookies.ts:18-29]

Assert both account types, wrong-password/unknown-account and suspended-account cases; inspect HttpOnly and cookie clearing attributes; call current-user with the issued cookie; rotate refresh, verify stored replacement and rejection of the old token, missing token and expiry. Retain cookie and body-token refresh behavior where actually implemented. For logout, remove cookies from the jar after processing expiry and verify current-user rejection. **Do not assert that replaying an old access token fails after logout:** this handler clears cookies only and does not revoke database refresh state. Record that limitation honestly. [VERIFIED: server/src/api/auth/login.ts:33-49; server/src/api/auth/refresh.ts:18-36; server/src/api/auth/logout.ts:12-14]

Place/route contracts quote `{ places }`, `{ routes }`, `visiting_place_id`, and `routes.sort((a, b) => a.index - b.index)`; content handlers use `requireAuth('user', 'admin')`, while admin users uses `requireAuth('admin')`. [VERIFIED: server/src/api/visiting-places/index.ts:18-22; server/src/api/visiting-routes/index.ts:31-40; server/src/api/admin/users/index.ts:20-27]

Create unsorted fixture routes for two distinct places; verify filtering, stable numeric ordering, opaque string IDs and current coordinate shape. Include no-cookie, malformed-cookie and wrong-role requests to prove rejection happens before useful reads/writes. Use the read-only admin users route for positive admin access; test a denied content POST and assert no fixture mutation. Do not normalize future UUID/coordinate contracts during this phase. Existing route enum is exactly `enum: ["milestone", "node", "start", "end", "side_quest"]`; coordinate fields are declared `lat: string; long: string;`. [VERIFIED: server/src/model/VisitingRoutes.ts:3-7,21-34]

### Pattern 3: Replay the real browser page, not only the fake

Install mocks before navigation; Playwright documents init-script browser API replacement and clock control. Use a single harness installation per fresh context to avoid unspecified ordering between separate init scripts. [CITED: https://playwright.dev/docs/mock-browser-apis] [CITED: https://playwright.dev/docs/api/class-browsercontext#browser-context-add-init-script]

Design the trace format as a discriminated record containing relative replay time, original sample timestamp and raw coordinates/accuracy or orientation alpha/beta/gamma/absolute/WebKit heading. This is a proposed fixture format, not a production DTO. Keep epoch time, monotonic time and sample age distinct. Include stationary jitter, walking, boundary crossings, heading wrap, missing heading, repeated/out-of-order timestamps, error callbacks and late delivery after stop. Preserve raw values for future Phase 4/5 comparisons; choose no production smoothing threshold now. [VERIFIED: .planning/REQUIREMENTS.md, Acceptance and Measurement Policy; client/src/pages/PathfinderPage.tsx:472-497,528-535]

Register fake geolocation watches in a map, retain success/error callbacks, return unique numeric handles, and implement clearWatch. Make orientation permission grant/denial/rejection configurable; dispatch real browser Events with properties matching the fixture rather than relying on unavailable constructors. Track add/remove listener identity and capture flag. Drive timestamp deltas using a controlled clock, not real sleeps; install clock controls before page code schedules timers/frames. [CITED: https://playwright.dev/docs/clock] [CITED: https://playwright.dev/docs/mock-browser-apis]

Exercise actual start buttons and stop/unmount paths with real React/RTK hooks. Stub auth/content/start/ticket HTTP and route the WebSocket at the network boundary; deliver the open event before expecting watch registration. Capture outgoing location frames and inject progress frames. EFC/backend business correctness is covered separately, not by these WS fixtures. Playwright provides WebSocket routing. [CITED: https://playwright.dev/docs/api/class-page#page-route-web-socket] [VERIFIED: client/src/pages/PathfinderPage.tsx:500-540]

Run both an intentional vendor-load failure/HUD fallback case and a controlled media scene fixture with a minimal camera/object3D API that reaches the application's frame loop. A fixture that bypasses AR entirely cannot prove the loop cleanup. Count **owned application** watches/listeners/frames relative to the pre-start baseline, not all browser/framework work. Stop and unmount, advance time, dispatch late orientation/GPS/scene-loaded events and verify no new frame, state update or outgoing message. Repeat start/stop to detect accumulation. Delayed scene loading deserves a recorded known-defect case because current cleanup cancels an active frame but leaves the once-loaded subscription attached; avoid turning unrelated media-lifecycle repairs into this baseline phase. [VERIFIED: client/src/pages/PathfinderPage.tsx:285-301,566-615,618-662]

Current baseline wire values are exactly `type: 'location'`, `lat`, `long`, `accuracy`; current GPS failure callback is `() => {}`. App subscriptions are `'deviceorientationabsolute'` and `'deviceorientation'`, both with capture `true`. Test that errors can be injected, watches remain controllable, later valid samples still deliver, and teardown clears handles; document missing error feedback rather than claim it exists. [VERIFIED: client/src/pages/PathfinderPage.tsx:528-535,566-569,618-634]

## Baseline Fix Targets

| Target | Observed issue | Recommended fix boundary |
|---|---|---|
| Pathfinder | Seven explicit-any casts, two unused disables | Add minimal structural interfaces for camera/object3D/THREE constructors used here; prefer narrow unknown-and-guard access, remove unused disables; do not change smoothing or positioning |
| Profile | Effect mirrors fetched name/email into draft state | Initialize drafts in existing edit-open action; remove redundant effect after confirming drafts are used only during editing |
| WaypointLogger | Unsupported-geolocation branch synchronously sets error in effect | Derive unsupported capability outside effect or initialize capability state lazily; keep watch callback updates and clearWatch lifecycle |

The lint positions are session-observed; the Profile edit-open action already resets draft fields. Do not hide failures with global eslint-disable, deferred timers, weakened rules, or blanket any replacement casts. [VERIFIED: session lint output; client/src/pages/ProfilePage.tsx:49-54,64-71; client/src/pages/admin/WaypointLoggerPage.tsx:33-56; client/src/pages/PathfinderPage.tsx:219-230]

## Feature Inventory Strategy

Publish a concise source/test/evidence matrix, with separate labels for implemented-and-tested, implemented-but-unverified, placeholder, and external/device-pending. A successful response or route meta example is not evidence of business implementation. Source-backed examples are sessions returning an empty array, password change returning success after a TODO, 2FA setup returning literal secrets, and CSV export returning a header only. Quote their current literals when inventorying them; do not complete these features in Phase 1. [VERIFIED: server/src/api/auth/sessions/index.ts:14-16; server/src/api/auth/change-password.ts:15-19; server/src/api/auth/2fa/setup.ts:19-28; server/src/api/admin/users/export.ts:14-18]

Required inventory scope: all application endpoints and visible account/admin actions, not just tested routes. Discover TODOs first, then open each candidate and follow its helper/data writes. This research verified representative placeholders above; role/admin CRUD, analytics, settings and remaining 2FA/session methods need individual execution-time classification. Do not upgrade grep-only findings to verified flow status. [VERIFIED: session source discovery; .planning/PROJECT.md:58]

## Don't Hand-Roll

| Problem | Don't build | Use instead | Reason |
|---|---|---|---|
| HTTP router/auth test double | Parallel fake middleware/router | Installed EFC createTestApp | Shares real routing, parsing, middleware and error handling |
| Browser engine or clock | Ad hoc Node DOM plus wall-clock sleeps | Browser runner and documented clock | Exercises actual app and scheduling deterministically |
| Sensor test transport | New production debug sensor endpoint | Test-only init script and fixture driver | Synthetic inputs should not ship as product behavior |
| Fixture password handling | Fake password comparison | Existing bcrypt and real login | Detects broken handler integration |
| Database initialization | Reuse destructive app seeds | Dedicated owned test fixture builder | Preserves existing data |

These recommendations follow the documented helper/browser boundaries and approved data constraint. [VERIFIED: server/node_modules/express-file-cluster/dist/docs/guides/testing.md:3,23-25; server/src/api/auth/login.ts:33-49; .planning/PROJECT.md:65-66] [CITED: https://playwright.dev/docs/clock]

## Common Pitfalls

1. **False-green tests:** checking a mocked response or that the fake can replay does not test the application. Assert actual rendered heading/fallback, outgoing frames, current-user cookies and subscription changes. [VERIFIED: client/src/pages/PathfinderPage.tsx:472-540]
2. **Global-state leakage:** multiple test apps do not reset auth, model registry, cache or module initialization. One secret/configuration per process; run suites requiring alternatives in separate processes. [VERIFIED: server/node_modules/express-file-cluster/dist/docs/guides/testing.md:25-31]
3. **TS-loader illusion:** EFC dynamically imports routes; plain native import and Vitest transforms/mocks are not interchangeable. Build and mount emitted routes first; do not assume source-level vi.mock intercepts native dependency loading. [VERIFIED: server/node_modules/express-file-cluster/dist/docs/guides/testing.md:19,29] [CITED: https://vitest.dev/guide/mocking/modules]
4. **Cookie illusion:** Node requests do not establish browser cookie policy evidence. Explicitly replay cookies for API contracts, then verify browser retry/redirect behavior separately. Production cross-site secure-cookie delivery needs the intended origin/environment and is not proven by the helper, which disables CORS. [VERIFIED: server/src/lib/authCookies.ts:8-29; server/node_modules/express-file-cluster/dist/docs/guides/testing.md:23]
5. **Stale output:** compiled-route tests can accidentally test yesterday's build. Make the server test script build first or have a documented root verification ordering; fail if emitted routes are absent. [VERIFIED: server/node_modules/express-file-cluster/dist/cli/index.js:219-241]
6. **Sensor race hidden by fallback:** deliberately failing vendor loads is valuable but misses camera/RAF cleanup. Use separate fallback and controlled-scene cases; deliver late events after unmount. [VERIFIED: client/src/pages/PathfinderPage.tsx:285-301,571-615]
7. **Wrong URL:** the RTK base query has an external default; browser tests must explicitly set a local API/WS target and fail unexpected external requests. The client retries once after a 401 through refresh and retries the original only when refresh supplies data. [VERIFIED: client/src/store/api/baseQuery.ts:8-14,24-38]

## Code Examples

Documented EFC test bootstrap, adapted to an injected absolute API directory; environment-specific names/secret values below are parameters, not invented repository constants. The auth strategy value is quoted verbatim from runtime config: `authStrategy: "http-only"`. [VERIFIED: server/efc.config.ts:4-8; server/node_modules/express-file-cluster/dist/docs/api-reference/testing.md:12-20]

```typescript
import { createTestApp } from 'express-file-cluster/testing';

export async function mountBaseline(apiDirectory: string, testSecret: string) {
  return createTestApp({
    apiDir: apiDirectory,
    auth: { secret: testSecret, strategy: 'http-only' },
  });
}
```

Browser installation pattern; implementation of installSensorHarness belongs to the proposed test helper and must be serialized/self-contained, since it runs in the page realm. [CITED: https://playwright.dev/docs/mock-browser-apis]

```typescript
await page.addInitScript(installSensorHarness, traceConfiguration);
await page.goto(localApplicationUrl);
// Interact with the actual app, release each sample deliberately,
// assert UI/frames, then stop and assert owned-resource cleanup.
```

## State of the Art

Use the installed EFC helper rather than hand-calling handlers: its documented shared parser/router/auth context can catch integration failures that handler mocks omit. Use documented browser init scripts and controlled time rather than physical movement or arbitrary sleeps in automated baseline tests. Keep later phone trials distinct. These are phase-specific recommendations, not a claim that any prior project approach has been deprecated. [VERIFIED: server/node_modules/express-file-cluster/dist/docs/guides/testing.md:3,23-31; .planning/PROJECT.md:69] [CITED: https://playwright.dev/docs/clock]

## Assumptions Log

| # | Claim | Section | Risk if wrong |
|---|---|---|---|
| A1 | [ASSUMED] A dedicated local MongoDB test database can be provisioned/accessed during execution. This research's sandbox ping failed with EPERM, which establishes no service-readiness observation. | Environment | Real contract suite cannot pass until connectivity is established |
| A2 | [ASSUMED] Matching Chromium runtime/system libraries can be installed or supplied for the reviewed browser runner version. No cached Playwright browser was observed. | Environment | Browser suite needs an explicit install/provision step |

Design recommendations above are implementation proposals, not inferred user preferences. The two environment assumptions require positive execution probes, not policy/product decisions. No GPS tuning coefficient, browser support matrix or device performance target is assumed.

## Open Questions

1. **[RESOLVED: execution prerequisite, not an open design decision] Fixture connectivity:** use the dedicated, guarded Mongo fixture bootstrap and fail the contract suite before writes if provisioning/connectivity is missing. Plan 01-01 owns this positive connectivity and cleanup probe. Execution must positively connect to the dedicated database and prove cleanup scope. The attempted read-only ping failed with `MongoServerSelectionError: connect EPERM 127.0.0.1:27017 - Local (undefined:undefined)`; do not call MongoDB unavailable from that sandbox denial. [VERIFIED: session ping output]
2. **[RESOLVED: execution dependency-selection task] Browser package gate:** select an official supported pinned release and matching browser; use an established release if fresh-release metadata cannot be cleared. The browser infrastructure plan owns verification before install; escalate only if that concrete step cannot resolve it. Resolve the candidate release's SUS recent-publication verdict before install, and record exact package/browser versions. Planning can proceed with the test boundary and wave-zero dependency step. [VERIFIED: session package-legitimacy output]
3. **[RESOLVED: bounded baseline repair policy] Known lifecycle bugs exposed by the harness:** the sensor plan owns tests for stop/unmount/re-entry and permits only the cancellation/disposal fixes required to make the baseline safe and repeatable. Broader GPS/heading/arrival tuning stays in Phases 4–5. Retain focused known-defect evidence for later tracking phases; only fix a leak now when necessary for a safe, repeatable baseline and keep it narrowly scoped. Current delayed scene-load behavior merits a regression fixture. [VERIFIED: client/src/pages/PathfinderPage.tsx:293-300]

## Environment Availability

| Dependency | Required by | Available | Version/evidence | Fallback |
|---|---|---|---|---|
| Node/npm | All checks | Yes | v22.23.2 / 10.9.8 observed | Existing installation |
| Server/client dependencies | Build/lint and server test runner | Present | npm ls completed; server Vitest 4.1.10 | npm ci per package when reproducing |
| mongosh | Readiness probe | Binary present | Probe blocked by sandbox EPERM | Use fixture connection in authorized execution environment |
| MongoDB test connection | Real contract suite | Not established | No successful ping this session | Provision isolated local instance/database; fail suite rather than silently skip |
| Browser runner/binary | Trace suite | Not established | Runner not installed by this research; cache listing empty | Wave-zero reviewed package/browser provision |
| Redis/SMTP | Not required by selected fixture journeys | Not probed | Helper does not boot task queues | Avoid email flows; classify separately |
| Physical phones | Later field acceptance | Not assessed | Explicitly outside phase | No substitute claim |

These are session availability observations and scope recommendations, not supported-platform guarantees. No missing service is a reason to downgrade a required suite to a passing mock-only check. [VERIFIED: session probes; server/node_modules/express-file-cluster/dist/docs/guides/testing.md:23]

## Validation Architecture

Configuration explicitly enables `"nyquist_validation": true` and `"security_enforcement": true`. [VERIFIED: .planning/config.json:22-25,49-51]

### Test Framework

| Property | Value |
|---|---|
| Server | Existing Vitest 4.1.10 through EFC CLI |
| Browser | Proposed Playwright Test with Chromium, real application, controlled boundaries |
| Config | Proposed server/vitest.config.ts and client/playwright.config.ts; not currently established |
| Quick contract run | Proposed script: `npm --prefix server run test:baseline` |
| Quick browser run | Proposed script: `npm --prefix client run test:baseline` |
| Full phase gate | Lint with zero warnings, both builds, both baseline scripts, and feature inventory review |

Scripts in this table must be added during execution; they are not runnable baseline claims today. The existing server CLI forwards test arguments by spawning `"npx", ["vitest", "run", ...extraArgs]`; use installed local resolution and avoid no-tests/passWithNoTests success. [VERIFIED: server/node_modules/express-file-cluster/dist/cli/index.js:320-335]

### Phase Requirements → Test Map

All new file/script names below are proposed targets. Prefer each focused run below 30 seconds after dependency/build provisioning; measure duration rather than asserting it in advance.

| Requirement | Behavior | Test type | Root automated command | Exists now? / failure signal |
|---|---|---|---|---|
| BASE-01 | Zero lint errors/warnings | Static | `npm --prefix client run lint -- --max-warnings 0` | Script exists; currently 9 errors / 2 warnings |
| BASE-01 | Client production compilation | Build | `npm --prefix client run build` | Exists; compiler/bundler nonzero is failure |
| BASE-01 | Server production compilation | Build | `npm --prefix server run build` | Exists; EFC/tsup nonzero is failure |
| BASE-02 | Login, current-user, rotation, expiry, logout | Real HTTP/Mongo integration | `npm --prefix server run test:baseline` | Wave 0; status/cookie/persistence mismatch fails |
| BASE-02 | Place filtering/route order and role rejection | Real HTTP/Mongo integration | `npm --prefix server run test:baseline` | Wave 0; DTO/order or unauthorized mutation fails |
| BASE-02 | Client refresh once/retry and role redirects | Browser with controlled HTTP | `npm --prefix client run test:baseline -- --grep auth` | Wave 0; extra refresh/retry, stale page or wrong redirect fails |
| BASE-02 | Honest feature inventory | Source-backed review | Inventory sources/test links reviewed at phase gate | Wave 0; TODO response counted as working fails review |
| BASE-03 | Replay same trace twice, same UI/frames | Browser | `npm --prefix client run test:baseline -- --grep sensor` | Wave 0; differing output at same replay time fails |
| BASE-03 | Permission/error injection and late callbacks | Browser | Same sensor command | Wave 0; undelivered controlled callback or untracked residual resource fails |
| BASE-03 | Exit/re-entry/unmount cleanup | Browser with scene fixture | Same sensor command | Wave 0; owned watchers/listeners/RAF increase or post-stop sends fail |

### Sampling Rate

- Per behavior task: focused server/browser script for affected behavior, plus lint for client edits.
- Per wave: both baseline suites; run relevant build after production changes.
- Phase gate: fresh independent build/lint commands, both full baseline suites, fixture cleanup verification and inventory evidence. Do not claim success on zero selected tests, skipped required services, retries alone, or recorded expected failures without disposition.

### Wave 0 Gaps

- Add server test config/helpers/fixture safety gates and scripts; ensure build-before-contract ordering and real compiled routes.
- Add browser runner/config/scripts after package gate resolution; provision matching browser and local webServer environment.
- Add raw timestamped trace fixtures, pre-app sensor installer, deterministic clock controls, HTTP/WS fixtures and narrow media fixture.
- Add contract tests and client auth/role cases; verify the real boundaries and resource diagnostics before asserting product behavior.
- Add feature inventory/runbook and root invocation examples; distinguish synthetic browser, real persistence and physical-device evidence.
- Configure lint treatment for test/config files narrowly if Node globals are needed; the client ESLint baseline currently applies browser globals to all TypeScript files. [VERIFIED: client/eslint.config.js:9-20]

## Security Domain

Use ASVS category names with an explicit version; the generic research template's V2-auth/V3-session labels correspond to older numbering. The official ASVS site identifies 5.0.0 as stable. Apply the relevant authentication, session, authorization, validation and cryptography domains without claiming a complete ASVS audit. [CITED: https://asvs.owasp.org/] [CITED: https://github.com/OWASP/ASVS/blob/master/5.0/docs_en/OWASP_Application_Security_Verification_Standard_5.0.0_en.xml]

| Domain | Applies | Phase controls/checks |
|---|---|---|
| Authentication | Yes | Real bcrypt/login, invalid credentials and suspended account denial |
| Session management | Yes | Cookie attributes, refresh replacement/expiry and browser logout contract |
| Authorization | Yes | Real EFC middleware, no-cookie and wrong-role tests, no unauthorized mutation |
| Validation/business logic | Yes | Missing required login/query inputs, malformed auth and bounded test fixture configuration |
| Cryptography | Yes, existing mechanism | Exercise existing EFC/JWT/bcrypt/random-token implementation; never invent signing/password code |

Applicability is based on inspected auth/content handlers and cookie code, not an assertion of compliance. [VERIFIED: server/src/api/auth/login.ts:29-49; server/src/api/auth/refresh.ts:17-36; server/src/lib/authCookies.ts:8-29; server/src/api/visiting-routes/index.ts:31-44]

| Threat pattern | STRIDE | Standard mitigation/test boundary |
|---|---|---|
| Fake identity/role | Spoofing/elevation | Real signed cookies and server role middleware |
| Cookie/token disclosure in test evidence | Information disclosure | Test-only secret/accounts, redact token/password output, exclude authenticated browser state artifacts from git |
| Fixture cleanup aimed at live data | Tampering | Explicit test namespace and owned-record cleanup before any destructive action |
| Sensor callback/frame after teardown | Denial/resource exhaustion | Owned-resource accounting, late-callback tests and bounded replay |

These are phase test-design recommendations grounded in the corresponding implementation boundaries. They do not establish server token revocation, production CORS, device permission security, or later transaction correctness. [VERIFIED: server/src/api/auth/logout.ts:12-14; server/node_modules/express-file-cluster/dist/docs/guides/testing.md:23-25; client/src/pages/PathfinderPage.tsx:618-662]

## Sources

### Primary repository and installed authority

- AGENTS.md; approved PROJECT, REQUIREMENTS, ROADMAP, STATE and config, all read this session.
- Installed EFC 0.12.1 guides/testing.md, api-reference/testing.md, guides/database.md; implementation testing.js, CLI generator/test runner, Mongo adapter and public type declarations, all read this session.
- Actual login/refresh/logout/me/content/admin handlers, model definitions, cookie helpers, client RTK base query/ProtectedRoute and Pathfinder/Profile/WaypointLogger lifecycle code, cited inline.
- Session lint and npm ls output; node/npm probes; registry/package gate output. A failed sandbox connection is reported as no readiness observation.

### Official external documentation (MEDIUM)

- https://playwright.dev/docs/intro — package authority and installation.
- https://playwright.dev/docs/mock-browser-apis — pre-navigation API replacement.
- https://playwright.dev/docs/api/class-browsercontext#browser-context-add-init-script — injection lifecycle.
- https://playwright.dev/docs/clock — controlled timers/animation.
- https://playwright.dev/docs/api/class-page#page-route-web-socket — WS routing boundary.
- https://vitest.dev/guide/mocking/modules — transform/native-module mocking distinctions.
- https://asvs.owasp.org/ and OWASP ASVS official XML — versioned security-domain reference.

### Research method and confidence

Research-plan seam produced Context7 fetches for Playwright/Vitest. Context7 tools and ctx7 CLI were unavailable, so official documentation was fetched through the available web tool and digests cached. `query classify-confidence --provider websearch --verified` returned MEDIUM; do not elevate these external claims to HIGH merely because package metadata exists. Local source-read observations carry precise citations and literal values. LOW environment assumptions are isolated above. [VERIFIED: session research-plan, provider discovery, confidence and research-store outputs]

## Metadata

| Area | Confidence | Reason |
|---|---|---|
| Existing stack and lint | HIGH | Installed manifests/source and actual lint result |
| EFC test boundaries | HIGH | Installed version's docs cross-checked with implementation |
| Browser harness design | MEDIUM | Official APIs checked; no harness installed or executed yet |
| Environment readiness | LOW | Database probe denied; browser provision not tested |

Research date: 2026-12-10. Recheck package/browser availability at execution; source-backed baseline remains valid until application changes. This artifact is research, not passing-test evidence. Parent orchestrator owns any planning commit.
