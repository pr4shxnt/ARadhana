---
phase: quick-261211-siv
plan: "01"
type: execute
wave: 1
depends_on: []
autonomous: true
requirements: [ONBOARD-01, ONBOARD-02, ONBOARD-03]
files_modified:
  - server/src/model/Identity.ts
  - server/src/migrations/20261211150000_user_onboarding.ts
  - server/src/lib/onboarding.ts
  - server/src/lib/dto.ts
  - server/src/lib/identity.ts
  - server/src/api/auth/me.ts
  - server/src/api/auth/register.ts
  - server/src/api/user/onboarding.ts
  - server/src/api/user/profile.ts
  - server/tests/helpers/pgHttp.ts
  - server/tests/helpers/runtimeMigrations.ts
  - server/tests/pg-onboarding.test.ts
  - server/tests/pg-google-oauth.test.ts
  - client/src/App.tsx
  - client/src/components/ProtectedRoute.tsx
  - client/src/components/RouteSeo.tsx
  - client/src/pages/OnboardingPage.tsx
  - client/src/pages/RegisterPage.tsx
  - client/src/pages/ProfilePage.tsx
  - client/src/store/api/authApi.ts
  - client/src/store/api/userApi.ts
  - client/tests/onboarding.spec.ts
  - client/tests/helpers/api.ts
  - client/tests/google-oauth.spec.ts
  - client/scripts/run-integrated-e2e.mjs
  - docs/baseline-inventory.json
  - docs/verified-baseline.md
estimate:
  tokens: 42000
  raw_tokens: 42000
  tasks: 3
  confidence: low
must_haves:
  truths:
    - Normal registration submits and saves valid username and phone values; old clients omitting them can still register and complete them after login.
    - Email and Google users without completed profiles reach the same authenticated onboarding form with every existing value prefilled.
    - Completing name, unique username and phone persists the profile and completion timestamp; reload and future sign-ins reach the dashboard without repeating onboarding.
    - Admins bypass onboarding; unauthenticated users cannot read or complete another profile; phone never appears on public profile/search responses.
    - Saved username and phone remain visible and editable in the signed-in profile screen.
  artifacts:
    - {path: server/src/migrations/20261211150000_user_onboarding.ts, provides: Additive nullable profile columns, username constraints, completion invariant}
    - {path: server/src/api/user/onboarding.ts, provides: Authenticated validated atomic completion}
    - {path: client/src/pages/OnboardingPage.tsx, provides: Shared accessible prefilled profile-completion form}
    - {path: server/tests/pg-onboarding.test.ts, provides: Real PostgreSQL migration, persistence, uniqueness-race and privacy coverage}
    - {path: client/tests/onboarding.spec.ts, provides: Browser coverage for both entry paths, errors, saved state and route guards}
  key_links:
    - {from: client/src/components/ProtectedRoute.tsx, to: server/src/api/auth/me.ts, via: Live database onboarding state rather than JWT claims}
    - {from: client/src/pages/OnboardingPage.tsx, to: server/src/api/user/onboarding.ts, via: RTK Query completion mutation and Auth/Profile cache refresh}
    - {from: client/src/pages/RegisterPage.tsx, to: server/src/api/auth/register.ts, via: Controlled username and phone inputs included in registration payload}
---

<objective>
Deliver shared profile completion for both existing signup methods, with persisted username and phone. This quick task is separate from the six-phase milestone; preserve Phase 6's physical-device checkpoint and do not update ROADMAP.md.

ONBOARD-01: shared onboarding and complete route lifecycle. ONBOARD-02: persisted validated fields and unique usernames. ONBOARD-03: editable private profile data and regression evidence.
</objective>

<execution_context>
@/home/niqqa/.codex/gsd-core/workflows/execute-plan.md
@/home/niqqa/.agents/skills/ui-ux-pro-max/SKILL.md
</execution_context>

<context>
@AGENTS.md
@.planning/STATE.md
@server/src/model/Identity.ts
@server/src/api/auth/register.ts
@server/src/api/auth/me.ts
@server/src/api/user/profile.ts
@server/src/lib/oauth.ts
@server/tests/helpers/pgHttp.ts
@server/postgres/tests/helpers/schema.ts
@client/src/components/ProtectedRoute.tsx
@client/src/pages/RegisterPage.tsx
@client/src/pages/ProfilePage.tsx
@client/tests/helpers/api.ts

Discovery: Level 0 existing stack, with installed EFC 0.12.1 dist/docs/api-reference/table.md and guides/migrations.md as API authority. Existing /auth/me returns only JWT identity; signup username/phone inputs are uncontrolled and absent from the payload. Google already persists name/email/avatar and redirects to dashboard; leave its PKCE/token/linking behavior intact. Runtime HTTP tests provision the separate foundation schema, while the integrated E2E runner already replays compiled runtime migrations. Do not add onboarding fields or migrations to the historical Phase 2 foundation model root to make application tests pass.

Scope decisions: username is trimmed lowercase, 3–30 ASCII letters/digits/underscores. Phone accepts spaces/dashes around a required international leading + and 7–15 digits, then stores normalized +digits; phone is not unique. Require name, username and phone to complete onboarding. Email is read-only in onboarding; existing profile-email editing stays compatible. The normal signup verification/login sequence stays intact. Both auth methods and older incomplete user accounts enter the same screen at the next successful authenticated app visit. Admins are exempt. Completion is a persisted server-owned timestamp; registration alone never marks it complete.
</context>

<assumption_delta_decision>
Primary noun: authenticated User profile independent of credential provider. Decision: promote shared profile completion to the routing authority; email-password registration and Google are credential variants and must not maintain separate onboarding states. No new external API integration, package install or Google scope is required.
</assumption_delta_decision>

<tasks>
<task type="tracer" tdd="true">
<name>1. Persist profile details and complete the shared sign-in-to-onboarding path</name>
<files>server/src/model/Identity.ts, server/src/migrations/20261211150000_user_onboarding.ts, server/src/lib/onboarding.ts, server/src/lib/dto.ts, server/src/lib/identity.ts, server/src/api/auth/me.ts, server/src/api/auth/register.ts, server/src/api/user/onboarding.ts, server/tests/helpers/pgHttp.ts, server/tests/helpers/runtimeMigrations.ts, server/tests/pg-onboarding.test.ts, client/src/App.tsx, client/src/components/ProtectedRoute.tsx, client/src/components/RouteSeo.tsx, client/src/pages/OnboardingPage.tsx, client/src/pages/RegisterPage.tsx, client/src/store/api/authApi.ts, client/src/store/api/userApi.ts, client/tests/onboarding.spec.ts</files>
<behavior>Register with username/phone, sign in, load an incomplete live identity, see prefilled shared onboarding, confirm fields, then refresh into dashboard with one persisted completion timestamp. New Google users use this same guarded path. Incomplete normal users cannot bypass the form with direct app URLs; anonymous users go to login and admins go to their existing home. Username conflicts return a field-relevant 409, invalid phone/username return 400, and no partial profile/completion writes occur.</behavior>
<action>Write a failing real PostgreSQL contract and browser happy-path first. Add nullable username, phone and onboardingCompletedAt fields to runtime User only, plus a new additive versioned migration after the OAuth migration; do not edit applied migrations. Store lowercase usernames and enforce the allowed format plus uniqueness at the database, with a UNIQUE expression on lower(username) or a lowercase CHECK plus UNIQUE column. Add a completion CHECK requiring nonempty name and valid nonnull username/phone whenever onboardingCompletedAt is set. Existing rows retain their values and null completion state. Preserve existing IDs, credentials, account dates and activity. Migration up must be repeat-safe; document data loss if down removes newly collected columns and never run it on retained data.

Create shared validation/completion helpers and a user-only POST /user/onboarding route. Validate scalar bodies, reject caller-supplied identity/role/email/completion timestamp changes, derive the user from auth, and atomically update normalized fields and the server-owned completion time. Repeated completion preserves the original time. Keep field validation consistent between registration, completion and later profile edits. Normal registration optionally accepts username/phone for old-client compatibility, validates any supplied values before account creation, persists them, and leaves completion pending. Change /auth/me to return allowlisted live database profile/completion state for the authenticated role, with suspension/deletion checks intact; never trust completion claims in JWTs. Keep phone private to authenticated self responses, not public users/search/trip DTOs. Map duplicate username violations to a helpful 409 rather than the existing email-only message.

Implement one /onboarding route outside the app navigation layout, protected for authenticated users without recursively applying its completion redirect. Normal user app routes redirect to onboarding when live state is incomplete; admins retain role routing and bypass the gate, and completed users visiting onboarding return to dashboard. Add an explicit loading/error/retry state for profile retrieval; do not treat network errors as successful completion. Extend AuthUser/UserProfile and RTK mutations, refreshing Auth and Profile caches on success so the guard cannot loop on stale data. Build the accessible mobile form in the existing warm stone/highlight visual language: name, read-only email, username and international phone, optional existing avatar preview, visible labels/hints, 44px-or-larger controls, keyboard focus, inline server errors and a submit action. Prefill from fetched data once per account, retain edits on failed save/refetch and avoid an effect that overwrites the user's draft. Connect the normal signup username/phone controls to state, autocomplete attributes and the request payload. Keep signup's existing verification notice and login redirect. Leave Google callback redirect and security protocol intact; its dashboard destination must be caught by the common gate.

[BLOCKING] Apply the new runtime migration on owned PostgreSQL schemas before verification. Add runtime-test migration setup around startPgHttp or a dedicated runtime fixture helper, replaying the runtime-only migrations idempotently with the real EFC migration API or established compiled migration up pattern. Keep foundation fixture/model/catalog tests unchanged. Verify a pre-existing user survives migration and a second apply is a no-op. Run no production database migration or deployment.
</action>
<verify><automated>npm --prefix server run build && npm --prefix server run test:pg -- --testNamePattern "pg onboarding" && npm --prefix client run test:baseline -- --grep "shared onboarding"</automated></verify>
<done>The real database and browser prove normal registration persists both previously ignored fields and the shared authenticated completion flow survives reload without redirect loops. The additive migration has been applied to an owned schema and preserves an existing account.</done>
</task>

<task type="auto" tdd="true">
<name>2. Keep onboarding correct across Google signup, profile editing and conflicts</name>
<files>server/src/api/user/profile.ts, server/src/lib/onboarding.ts, server/src/lib/dto.ts, server/tests/pg-onboarding.test.ts, server/tests/pg-google-oauth.test.ts, client/src/pages/ProfilePage.tsx, client/src/store/api/userApi.ts, client/src/store/api/authApi.ts, client/tests/onboarding.spec.ts, client/tests/helpers/api.ts, client/tests/google-oauth.spec.ts, client/scripts/run-integrated-e2e.mjs</files>
<behavior>Google-created accounts prefill provider name/email/photo, collect missing username/phone, preserve those saved fields on subsequent Google sign-in and skip completed onboarding. Profile edits save and reload normalized fields. Two users racing for the same case-varied username yield one success and one clean 409. Phone never leaks in public search/profile responses. Failed onboarding saves preserve the typed draft; logout/account switch never prefills the previous user's profile.</behavior>
<action>Add username/phone to the signed-in profile display and edit modal and submit them through the existing self-profile route. Initialize the edit draft only on modal-open as the current implementation does; keep failed-save/refetch draft preservation. Extend the self-profile PUT allowlist and validators; changes must not grant completion or allow a completed profile to erase required fields while leaving a completed timestamp. Reject attempts to set onboardingCompletedAt or complete another user through a supplied ID. Admin profile updates retain existing semantics without requiring these user-only fields. Refresh the auth cache when own profile values change. Keep ordinary email editing compatible.

Expand real PG tests for optional registration fields, scalar/type/format validation, duplicate username on registration and edit, simultaneous case-varied claims, completion idempotency, unauthorized/admin access, server-owned completion state, preservation of old account data, unchanged Google profile/linking behavior and phone privacy on public endpoints. Extend the existing real OAuth mock-provider suite to complete a Google-created account and prove its next login retains username/phone/completion without provider overwrite. Update browser session fixtures to explicitly represent completed existing users rather than weakening the production guard for missing fixture fields. Cover a Google-style session returning to dashboard then onboarding, a normal register-and-login flow with saved prefilled fields, incomplete direct URL, completed direct onboarding URL, unauthenticated/admin routes, failed-save 409 retaining all draft fields, load error/retry, persisted success after reload, and profile edits. Update the integrated E2E seeded user to a complete profile with valid unique username/phone/completion time so its existing tour remains a returning-user test; the existing runner already applies all compiled runtime migrations. Do not mark every new registration complete or infer completion from Google email verification.
</action>
<verify><automated>npm --prefix server run build && npm --prefix server run test:pg -- --testNamePattern "pg onboarding|pg google oauth|pg auth|pg users" && npm --prefix client run test:baseline -- --grep "shared onboarding|Continue with Google|profile"</automated></verify>
<done>Both credential methods pass the same completion rules and skip onboarding only from persisted server state. Username/phone edits round-trip; concurrency and privacy tests pass without reducing existing auth/OAuth coverage.</done>
</task>

<task type="auto">
<name>3. Reconcile endpoint inventory and finish the scoped regression gate</name>
<files>docs/baseline-inventory.json, docs/verified-baseline.md, client/tests/onboarding.spec.ts, .planning/quick/261211-siv-shared-onboarding-for-email-and-google-s/261211-siv-SUMMARY.md</files>
<action>Record the new user-only onboarding POST and supported profile fields in the exhaustive endpoint inventory using its existing format, then update the checked baseline description and any exact endpoint-count expectations affected by that addition. Run the scoped and regression commands below using the private owned test configuration; do not read or log credentials. Verify zero API credential/phone leakage in public responses and no new browser console errors. Use Playwright to inspect onboarding at a small mobile viewport and desktop in light/dark modes, verify labels, focus/error visibility, no horizontal overflow and a usable keyboard/touch layout; save any useful screenshot under the task directory or temporary artifacts. Fix defects introduced by this task. Produce the measured summary with exact test counts, commands, migration evidence, known build advisories and commits. Leave unrelated work and the physical-device milestone checkpoint intact; do not update ROADMAP.md or fabricate field validation. The orchestrator owns final quick-task STATE row and documentation commit.</action>
<verify><automated>npm --prefix server run test:pg && npm --prefix client run lint -- --max-warnings 0 && npm --prefix client run test:typecheck && npm --prefix client run build && npm --prefix client run test:baseline && npm --prefix client run test:integrated && node scripts/verify-baseline-inventory.mjs</automated><human-check>Inspect the shared form in mobile and desktop light/dark screenshots; confirm provider-prefilled data, clear missing-field prompts and visible recoverable errors.</human-check></verify>
<done>Real PG app/OAuth, browser onboarding/baseline and integrated-tour checks pass; the new endpoint is inventoried; lint/types/build pass; summary records actual evidence and any limitation.</done>
</task>
</tasks>

<threat_model>
ASVS L1; block high.
| Threat ID | Category | Component | Severity | Disposition | Mitigation Plan |
|---|---|---|---|---|---|
| T-QSIV-01 | Elevation of Privilege | Completion/profile request | high | mitigate | Auth-derived account ID, explicit field allowlist, user-only completion and server-owned timestamp |
| T-QSIV-02 | Tampering | Username claims | high | mitigate | Canonical lowercase validation and database uniqueness with parallel-request regression |
| T-QSIV-03 | Information Disclosure | Phone and provider data | high | mitigate | Phone restricted to self DTOs, public search/profile response assertions, existing token allowlists |
| T-QSIV-04 | Tampering | Persisted completion and migration | high | mitigate | Additive nullable columns, completed-profile CHECK, atomic update, old-row preservation and repeat-apply tests |
| T-QSIV-05 | Denial of Service | Auth/profile gate | medium | mitigate | Live auth-state fetch, error/retry UI, explicit role/route exemptions, success cache refresh and loop tests |
| T-QSIV-SC | Tampering | Dependencies | low | accept | No dependency installs or provider/API changes |
</threat_model>

<source_audit>
GOAL/user request: shared onboarding for both signups with prefill and saved username/phone — Tasks 1–2 COVERED.
REQ/ONBOARD-01: shared route, live state, provider parity, admins/anonymous/repeat navigation — Tasks 1–2 COVERED.
REQ/ONBOARD-02: registration payload, normalized persisted fields, additive schema and collision races — Tasks 1–2 COVERED.
REQ/ONBOARD-03: later private profile editing and verification evidence — Tasks 2–3 COVERED.
RESEARCH/existing patterns: EFC defineTable and migrations, RTK auth/profile caching, foundation/runtime fixture split — Tasks 1–3 COVERED. No separate research artifact or external integration is introduced.
CONTEXT/orchestrator decisions: international normalized phone, lowercase unique username, no separate Google flow, preserve login/verification sequence, existing incomplete users included — Tasks 1–2 COVERED.
Excluded: new personal-data fields, OAuth protocol/scopes, deployment, unrelated features and physical phone acceptance.
</source_audit>

<verification>
Load only the explicit owned test environment, conventionally /tmp/aradhana-pg-phase02/test.env when present. Real integration checks require reachable loopback PostgreSQL; restricted socket failures require reviewed escalation rather than skipped assertions. Rebuild server before HTTP/OAuth or integrated tests because they execute compiled artifacts. EFC migration/schema evidence is required; a TypeScript-only pass is insufficient.
</verification>

<success_criteria>
Both signup methods collect the same required profile details using already-known values, normal signup no longer discards username/phone, database constraints make normalized usernames race-safe, completion persists, phone stays private, returning/admin users route correctly, and users can edit saved details later. Every required verification command passes or the summary explicitly records a genuine blocker without claiming completion.
</success_criteria>

<output>
Create .planning/quick/261211-siv-shared-onboarding-for-email-and-google-s/261211-siv-SUMMARY.md with status: complete only after verification succeeds. Commit implementation tasks atomically; leave planning artifacts/STATE final commit to the orchestrator.
</output>
