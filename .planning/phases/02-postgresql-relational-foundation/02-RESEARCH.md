# Phase 2: PostgreSQL relational foundation — Research

**Researched:** 2026-12-10. **Confidence:** MEDIUM overall; pinned EFC/source findings are directly verified, design recommendations remain proposals until the schema decision gate. No packages were installed and no source records or secrets were read.

## User Constraints

No phase CONTEXT document exists. The user chose **Use existing requirements and research (Recommended)**. Use the approved Phase 2 goal and DB-01 through DB-07; application cutover, endpoint porting and race-safe business operations belong to Phase 3. [VERIFIED: .planning/ROADMAP.md:43-71; .planning/REQUIREMENTS.md:16-35]

## Project Constraints (from AGENTS.md)

- Keep EFC 0.12.1; installed `dist/docs/` is authority, historical checked-in docs are not. Use `defineTable` for actual relational persistence and inferred record types, ESM `.js` local imports and the supported package entry points. [VERIFIED: AGENTS.md:17-25,104-117]
- Preserve REST/WS DTOs, status codes and opaque string identifiers; never assume source data disposable; inventory and map every reference before cutover. Preserve existing dirty setup/EFC changes and stage only planning files during planning. [VERIFIED: AGENTS.md:20-24,104-117,133-145]
- Transactions alone do not establish race safety: require conditional writes, unique event keys and rollback tests. Do not broaden Phase 2 into tracking, phone validation, scaffold completion, queue replacement or deployment. [VERIFIED: AGENTS.md:23-27; .planning/PROJECT.md:35-47]
- Start all edits through the GSD workflow; this research is the planning workflow's delegated artifact. No project skills were found in the inspected `.agents/skills` / `.codex/skills` locations. [VERIFIED: AGENTS.md:202-215; session filesystem probe]

<phase_requirements>
## Phase Requirements

| ID | Required result | Research support |
|---|---|---|
| DB-01 | Local PG environment, installed drivers, explicit EFC config, bounded pools | Isolated staging root, driver audit, public ignite bootstrap and operational probes |
| DB-02 | defineTable entities, explicit account/session ownership, normalized visits/attempts/rewards | Proposed ownership and schema responsibility map below |
| DB-03 | Actual FK/required/enum/check/compound-unique rejection | Tightened migration plus model and raw-SQL negative tests; catalog checks |
| DB-04 | Numeric bounded coordinates and unique waypoint order | Double-precision numbers, SQL bounds, full-string conversion, compound place/order key |
| DB-05 | Versioned reproducible replay, verify, drift and constraint validation | Pinned CLI behavior and custom SQL constraint verification |
| DB-06 | Repeatable tours/quizzes/admin seeds preserving activity and credentials | Stable seed keys and create-only credential behavior |
| DB-07 | Read-only source inventory, comprehensive ID/reference mapping, anomalies, reconciliation/recovery | Import dependency map and fail-closed rehearsal procedure |

Requirement source: [VERIFIED: .planning/REQUIREMENTS.md:18-24]. No DB requirement is claimed complete by this document.
</phase_requirements>

## Summary

Use a separate PostgreSQL foundation application root while the retained server remains on MongoDB. EFC CLI discovery derives its roots from the working directory and recursively imports all models, and its process-global registry is keyed by model name. Adding parallel definitions beneath the existing model directories would mix legacy models and new tables during migration generation. [VERIFIED: server/node_modules/express-file-cluster/dist/cli/index.js:773-791; server/node_modules/express-file-cluster/dist/cli/db-runner.js:2666-2680; server/node_modules/express-file-cluster/dist/chunk-QLM3JEER.js:422-430]

**Primary recommendation:** plan sequential slices: isolated PG boot/tracer; schema and integrity migrations; nondestructive seeds; read-only source import rehearsal and reconciliation. Keep legacy application runtime and its Phase 1 contracts working throughout. This sequencing and the proposed new paths below are design proposals, not existing repository artifacts. [ASSUMED: implementation design to validate in the first slice]

## Architectural Responsibility Map

| Capability | Primary tier | Secondary tier | Responsibility |
|---|---|---|---|
| Referential integrity/once-ever identities | PostgreSQL | EFC definitions | FKs, required columns, enum/check rules, compound unique indexes |
| Migration/rehearsal orchestration | Backend tooling | PostgreSQL/Mongo | Safe targets, versioned EFC commands, read-only extraction, manifests/reconciliation |
| Auth ownership and ID compatibility | Backend domain/adapters | PostgreSQL | Explicit User/Admin/session ownership and legacy mapping; Phase 3 DTO/token enforcement |
| Sample content/admin seeds | Backend seed command | PostgreSQL | Stable identity, no progress deletion, no credential overwrite |
| Existing client behavior | Existing application | Phase 1 tests | Remains on the current storage path until Phase 3 |

This table is the proposed allocation of work, not a claim that the target implementation exists. [ASSUMED: architecture recommendation]

## Standard Stack

| Library/runtime | Selected version | Purpose and evidence |
|---|---|---|
| express-file-cluster | 0.12.1, keep installed | Installed manifest says `"version": "0.12.1"`; native tables, migrations, seeds, transactions. [VERIFIED: server/node_modules/express-file-cluster/package.json:1-4] |
| pg | 8.23.1, exact pin recommended | npm latest stable observed 2026-12-10; published 2026-09-30T15:39:58.489Z; also EFC's own development version `"pg": "^8.23.1"`, peer `"pg": "^8.11.0"`. [VERIFIED: npm registry; server/node_modules/express-file-cluster/package.json:72-93] |
| drizzle-orm | 0.45.4, exact pin recommended | npm stable observed 2026-12-10; published 2026-10-08T10:50:41.953Z; EFC development version `"drizzle-orm": "^0.45.4"`, peer `"drizzle-orm": ">=0.40.0"`. Avoid following current web examples' release-candidate tag. [VERIFIED: npm registry; server/node_modules/express-file-cluster/package.json:72-93] |
| Vitest | Reuse installed server runner | Current server script is `"test:baseline": "npm run build && vitest run --config vitest.config.ts"`; add a separately scoped foundation suite rather than replacing the Mongo suite. [VERIFIED: server/package.json:5-15] |
| PostgreSQL | Local binaries 18.6 observed | `psql` / `initdb` report 18.6; successful service probe outside sandbox is described below. No supported deployment version is inferred. [VERIFIED: session CLI probes] |

EFC's own guide explicitly names **`npm install pg drizzle-orm`**, and official Drizzle documentation names the same driver integration. [VERIFIED: server/node_modules/express-file-cluster/dist/docs/guides/database.md:16-25] [CITED: https://orm.drizzle.team/docs/get-started-postgresql]

## Package Legitimacy Audit

The initial sandbox metadata lookup returned SUS with entirely null metadata: this was **no observation**, not evidence against either package. The approved network rerun returned OK for both. [VERIFIED: session package-legitimacy output]

| Package | Registry | Latest stable publish date | Weekly downloads observed | Repository | Verdict | Disposition |
|---|---|---|---|---|---|---|
| pg | npm | 2026-09-30 | 114428274 | brianc/node-postgres | OK | Proposed exact 8.23.1 pin, verify lock at installation |
| drizzle-orm | npm | 2026-10-08 | 53312609 | drizzle-team/drizzle-orm | OK | Proposed exact 0.45.4 pin, verify lock at installation |

Both gate responses reported `postinstall: null`, no deprecation, and repository URLs. Separate npm version/time/repository queries agreed. No installs occurred. No SLOP removals or unresolved SUS packages remain in these two recommendations. Package names are authoritative from installed EFC docs and official Drizzle docs, with OK gate outcomes; registry existence alone was not used as identity proof. [VERIFIED: npm registry; session legitimacy output; server/node_modules/express-file-cluster/dist/docs/guides/database.md:16-25] [CITED: https://orm.drizzle.team/docs/get-started-postgresql]

If direct TypeScript imports from pg require additional declaration packages, first test the installed selected package/types, then apply the same legitimacy protocol before adding anything. Do not add drizzle-kit or a second ORM migration system; EFC owns migrations. [ASSUMED: possible type-tooling need; must be resolved during the tracer]

## Architecture Patterns

### Data flow

```text
Explicit source snapshot / read-only Mongo connection
    → inventory and anomaly checks → stop if ambiguous/inconsistent
    → durable entity-qualified ID map → dependency-ordered import
    → isolated migrated PostgreSQL target
    → counts / references / history / balances reconciliation
    → rehearsal report and recovery evidence

Retained React + existing REST/WS → existing Mongo runtime (Phase 2)
Future Phase 3 adapters → PostgreSQL runtime after a separately tested cutover
```

This is the proposed phase boundary. [ASSUMED: architecture recommendation aligned to roadmap]

### 1. Isolated staging root and process

Recommended new root: `server/postgres/` with its own `src/model`, `src/migrations`, `src/seeds`, `src/api` smoke route, config, TypeScript/build/test configuration. These are proposed paths that the executor must create; they do not exist yet. Parent `server/node_modules` can remain the shared dependency installation, and root-invocable package scripts must set the foundation cwd explicitly. [ASSUMED: validate resolver/build behavior in the tracer before expansion]

The verified CLI expressions are `path6.join(cwd, "src")`, `path6.join(cwd, "dist", "src")`, `walk(path2.join(root, "model"))` and `walk(path2.join(root, "models"))`; files are recursively imported. CLI common flags are `--database-url <url>` and `--dist`; do not invent a modelDir/root config flag. [VERIFIED: server/node_modules/express-file-cluster/dist/cli/index.js:773-791; server/node_modules/express-file-cluster/dist/cli/db-runner.js:2666-2680]

`registerModel` executes `registry.set(model.name, model)`. Use a fresh process for every incompatible registry/engine/bootstrap suite; do not load the legacy User/Admin definitions in the PG schema process. [VERIFIED: server/node_modules/express-file-cluster/dist/chunk-QLM3JEER.js:422-430]

Use public `ignite()` to prove real EFC PostgreSQL boot, a minimal health/table-read tracer, and explicit shutdown. `createTestApp()` expressly does **not** initialize databases and `setDbClient()` alone does not prove that EFC's PG engine/Drizzle client have been initialized. Do not import private EFC chunks into app code. [VERIFIED: server/node_modules/express-file-cluster/dist/docs/guides/testing.md:21-25; server/node_modules/express-file-cluster/dist/chunk-UJ2ISRLP.js:354-395; server/node_modules/express-file-cluster/package.json:25-45]

Config uses the documented fields `database`, `databaseUrl`, `databasePool`, `cluster`, `tasks`, `autoSync`. Set PostgreSQL explicitly, disable automatic schema sync in normal foundation boot, disable tasks/clustering for isolated smoke tests, and configure a small per-process pool and finite connection timeout. Numeric budgets are implementation policy to test, not a measured capacity claim. EFC's public config names are `max`, `idleTimeoutMs`, `connectionTimeoutMs`, and `preparedStatements`; pool capacity multiplies by workers. [VERIFIED: server/node_modules/express-file-cluster/dist/docs/api-reference/ignite.md:20-59; server/node_modules/express-file-cluster/dist/types-Bgeqpm-n.d.ts:156-188]

**CLI limitation:** db-runner invokes `connectPostgres(url)` without application pool config. Treat CLI's documented pg default maximum (10) separately from explicit runtime pool settings and apply an external command deadline for potentially stalled CLI connections. Do not claim efc.config controls db CLI pool/timeouts. [VERIFIED: server/node_modules/express-file-cluster/dist/cli/db-runner.js:2723-2733; server/node_modules/express-file-cluster/dist/types-Bgeqpm-n.d.ts:162-167]

### 2. Choose account ownership before emitting the domain migration

**Recommended proposal:** retain separate User and Admin account tables during this milestone. Domain visitor data references User; Session has nullable user/admin owner FKs with an SQL exactly-one-owner check. Keep role labels/permissions explicit and inventory Role records even though scaffold role APIs do not establish operational relations. This minimizes compatibility changes and avoids silently merging two accounts with the same email. Do not create a polymorphic unvalidated owner string. [ASSUMED: schema decision to confirm at the pre-schema checkpoint]

Current login reads **Admin before User**, whereas refresh reads **User before Admin**. Both hold account-level refresh credentials. Session's source owner is only `userId: string`, with no owner-kind discriminator. A unified Account alternative is possible but requires a concrete collision/identity policy and broader adapters; do not silently equate same-email records. [VERIFIED: server/src/api/auth/login.ts:19-49; server/src/api/auth/refresh.ts:17-36; server/src/model/Admin.ts:3-26; server/src/model/User.ts:8-44; server/src/model/Session.ts:3-18]

Preserve bcrypt hashes without rehashing, and document an explicit Phase 3 policy for existing access/refresh/reset/verification tokens and WS tickets. Recommendation is re-authentication at cutover; Phase 2 inventory reports affected token/session counts without exporting raw tokens or promising revocation of already-issued access JWTs. Mapping old IDs alone is not sufficient token compatibility. [ASSUMED: cutover policy requires decision before application switch; verified current token fields in sources above]

### 3. Normalize business identities and enforce real integrity

Proposed entity families, all with native EFC inferred records: User, Admin, Session, Role/archive mapping, Place, Waypoint, Quiz, Question, QuestionOption or validated question JSON, Progress, ProgressStep, lifetime Visit, QuizAttempt, Wallet, RewardEvent, Redemption, import manifest and entity-qualified legacy mapping. Keep current progress/reset state separate from permanent visits/awards/attempts; reset must not erase the once-ever identity. These names/paths are proposed, not existing enums. [ASSUMED: target schema design]

The source waypoint enum is exactly **`["milestone", "node", "start", "end", "side_quest"]`**. Source ledger kinds are exactly **`"quiz" | "side_quest" | "milestone" | "place_complete" | "redeem"`**. Copy these values deliberately; never infer from UI labels or add a balancing adjustment kind silently. [VERIFIED: server/src/model/VisitingRoutes.ts:21-35; server/src/model/ArPoints.ts:3-12]

Use scalar `ref` fields for real FKs; defineModel `ref` is still a plain PostgreSQL column. Required refs must match UUID ids, and targets must be imported before use. SQL deletion behavior should default to restrict for retained histories; cascade only for explicitly owned ephemeral/current data. [VERIFIED: server/node_modules/express-file-cluster/dist/docs/api-reference/table.md:102-144]

Required unique identities: user/place progress; progress/waypoint current step; user/waypoint permanent visit; user/quiz attempt; one wallet per user; place/waypoint order; quiz/place; stable seed identity; entity/source-ID import identity; user/idempotency-key redemption; user/kind/award-target permanent award identity. Prefer explicit typed optional target FKs plus kind/target cardinality checks to an unvalidated generic `ref_id`. Plan custom partial uniqueness or a canonical event-key check where a union target needs it. Do not make all redemption catalog IDs unique: repeated redemptions are legitimate. [ASSUMED: constraints implementing DB-02/03 and future TXN contracts]

Source redemption references are **`${reward.id}:${ledger.entries.length}`**, not Mongo ObjectIds. Source public milestone entries identify by **name**, not route ID, and must not be joined by arbitrary first matching label. Attempts store ordered answers and score; current progress stores route IDs, route_index and visited flags. Preserve history ordering and explicitly block ambiguous inference. [VERIFIED: server/src/lib/arPoints.ts:53-78; server/src/model/User.ts:3-6; server/src/model/QuizAttempt.ts:3-19; server/src/model/UserProgress.ts:3-22]

### 4. Migrations are executable history, not sync calls

Use generated versioned SQL migrations with tightening, then review custom SQL for constraints EFC cannot declare (coordinate bounds, ownership XOR, score/answer/index validity, conditional event references). The documented commands are **`efc db generate <name> --tighten`**, **`efc db generate --verify`** and **`efc db sync --dry-run --exit-code`**. `--verify` replays migrations in a scratch schema; dry-run drift exits 2 when changes remain. [VERIFIED: server/node_modules/express-file-cluster/dist/docs/cli/db.md:33-54; server/node_modules/express-file-cluster/dist/docs/guides/migrations.md:57-89]

EFC creates ref constraints NOT VALID initially and may warn rather than validate old orphans. Required/enum write validators are not proof of database enforcement. Assert catalog `convalidated`, column nullability, index definitions and raw SQL rejection, not merely model errors. `number` maps to **`double precision`**; model min/max are validation logic, not documented general SQL checks. [VERIFIED: server/node_modules/express-file-cluster/dist/docs/api-reference/table.md:136-144; server/node_modules/express-file-cluster/dist/chunk-QLM3JEER.js:283-287,495-498; server/node_modules/express-file-cluster/dist/docs/guides/migrations.md:65-73]

Reject malformed coordinate strings by full-string numeric parsing plus finite/range checks; do not reuse permissive parseFloat conversion. Proposed SQL bounds are latitude [-90,90], longitude [-180,180], finite values, nonnegative integer waypoint order and unique (place,order). Preserve string coordinate DTO formatting later in Phase 3 adapters if the client contract expects strings. [ASSUMED: validation design; source string coordinate fields verified in server/src/model/VisitingPlace.ts:3-7,19-27 and server/src/model/VisitingRoutes.ts:3-7,21-34]

Do not use migrations consisting only of today's `Model.sync()`: EFC suppresses those calls during generate's shadow replay, expressly to avoid hiding changes. Migration rollback is a best-effort inverse; a later failed migration does not roll back earlier successful migrations in the same batch. Recovery must be rehearsed against owned empty/synthetic targets, never by dropping a retained source. [VERIFIED: server/node_modules/express-file-cluster/dist/docs/guides/migrations.md:167-172,185-198]

### 5. Repeatable, create-preserving seeds

Use EFC seeds with immutable machine keys for sample places/waypoints/quizzes and explicit admin configuration. On repeat, preserve primary IDs, progress, visits, attempts, wallet, ledger and credentials; update only designated seed-owned content fields. If a quiz has attempts, preserve its historical question/answer snapshot or refuse a content mutation pending a versioned policy. Missing configured admin password must fail only when creating; an existing admin must not have its hash reset. Never print credentials. [ASSUMED: seed policy recommendation]

EFC seeds are **not tracked** and rerun every time. Current Orchid/Pashupati scripts delete routes and progress, seedQuiz overwrites questions, and seedAdmin prints its password. Reuse content constants by extraction only; do not execute existing scripts against the rehearsal source or copy their destructive control flow. [VERIFIED: server/node_modules/express-file-cluster/dist/docs/guides/migrations.md:202-217; server/src/scripts/seedOrchid.ts:96-118; server/src/scripts/seedPashupati.ts:95-124; server/src/scripts/seedQuiz.ts:106-123; server/src/scripts/seedAdmin.ts:7-32]

### 6. Read-only source inventory and import rehearsal

Inventory every actual collection first, not merely the declared models. Require an explicitly selected source URI/snapshot and a separate guarded destination. Use a read-only source role or immutable export; process isolation must ensure no legacy EFC auto-sync/index/write path is invoked. Record source identity, snapshot time, collection counts, stable hashes and scope; do not print connection credentials or sensitive fields. A source changing during extraction is not a consistent rehearsal: use a declared snapshot/maintenance-window method and hash before/after. [ASSUMED: source safety procedure; no source inventory performed in this research]

| Source surface | Mapping/reconciliation obligation |
|---|---|
| User/Admin | Every old entity-qualified ID → target UUID, hashes/flags/permissions/profile and timestamp preservation; same-email collision report; no automatic merge |
| Session | Resolve userId to exactly one owner, preserve/archive complete source record; ambiguous/dangling owner blocks import; token counts only in reports |
| Role | Preserve role records/permissions even if application API is scaffolded; do not fabricate FK relations |
| Place/Waypoint | Parse full coordinate strings, validate enum/order and place references; preserve media/video/model/badge and thresholds/counts |
| Progress.route_progress | Remap user/place/route references, verify route belongs to place and route_index agrees; preserve visited state and ordering; detect duplicate progress pairs |
| Quiz.questions | Preserve question/option order, option bounds/correct indexes and one quiz/place identity |
| QuizAttempt | Remap user/quiz; preserve answers, stored points and correct_count; compare to question snapshot; duplicates/missing history fail reconciliation |
| ArPoints.entries | Remap kind-specific award targets, preserve every entry ordinal/label/time/sign and redemption reference; duplicates must be reported, not silently deduplicated |
| ArPoints.total | Compare exactly to sum(entries.points); separately reconcile per-user and global earned/redeemed balances |
| User.milestones | Preserve name/time source observations separately; do not invent route identity when names collide or routes were reseeded |
| Place.visitor_count | Compare stored counter to durable unique completion evidence; progress reset means current flags alone cannot reconstruct lifetime completions |
| Unknown collections/fields | Inventory and preserve in explicit archive/export or stop for mapping; never discard silently |

Source fields are verified above and in `Role.ts`, `Session.ts`, `Quiz.ts`, `QuizAttempt.ts`, `ArPoints.ts`, `UserProgress.ts`, `VisitingPlace.ts`, and `VisitingRoutes.ts`; table rows are proposed conversion obligations rather than observed source-data quality. [ASSUMED: import design]

Persist the ID map before it can be lost on retry; key it by source identity + entity + source ID, not raw ID alone. A target row created through EFC can supply its UUID to a durable mapping within the same transaction; do not assume arbitrary supplied IDs are accepted by create without a tracer. Idempotent reruns must validate unchanged source/content and mapping rather than append duplicate rows. Rehearse failure halfway through target writes and recovery from the import manifest. [ASSUMED: import protocol to implement/test]

On duplicate awards/attempts, wallet mismatch, orphaned relationships, ambiguous milestones/sessions or counter discrepancies: emit a machine-readable anomaly report and stop before promotion. Preserve raw source data and do not invent missing attempts, rewards or opening-balance adjustments. A successful synthetic rehearsal does not prove the user's real dataset reconciles. Actual retained-data acceptance is explicitly pending until a concrete source is selected and reconciled. [ASSUMED: fail-closed policy implementing DB-07]

## Don't Hand-Roll

| Problem | Use instead | Evidence / reason |
|---|---|---|
| Relational CRUD / inferred records | EFC defineTable + InferRecord | Native API/imports documented [VERIFIED: server/node_modules/express-file-cluster/dist/docs/api-reference/table.md:3-25,31-51] |
| Migration replay and tracking | EFC generate/migrate/status/rollback | Existing migrator/advisory lock [VERIFIED: server/node_modules/express-file-cluster/dist/docs/guides/migrations.md:185-198] |
| IDs, hashing, validation primitives | Standard crypto UUIDs and retained bcrypt, EFC validators + SQL constraints | Preserve password hashes; custom ID generators are unnecessary [ASSUMED: implementation recommendation] |
| Many-to-many metadata-bearing visits | Explicit tables, not EFC implicit ref-array join | Implicit joins have only owner_id/ref_id/position; visits need domain metadata [VERIFIED: server/node_modules/express-file-cluster/dist/docs/api-reference/table.md:164-176] |
| Concurrent balance deduction | Conditional SQL/EFC update with ledger identity in one transaction, in Phase 3 | updateMany returns count and supports predicates; arithmetic update min/max is not rechecked [VERIFIED: server/node_modules/express-file-cluster/dist/docs/api-reference/table.md:324-366] |

## Common Pitfalls

1. **Mixed registry and wrong CLI cwd:** both EFC APIs can point at the same named table; name collisions overwrite registration. Prove isolated discovery before creating the full schema. [VERIFIED: server/node_modules/express-file-cluster/dist/chunk-QLM3JEER.js:422-430; server/node_modules/express-file-cluster/dist/cli/db-runner.js:2666-2680]
2. **False database constraints:** a model rejection or clean drift plan does not establish raw SQL NOT NULL/check/FK validation. Add catalog assertions and direct invalid inserts. [ASSUMED: validation recommendation based on documented sync/tighten behavior above]
3. **Native transaction leakage:** `transaction()` enrolls model calls; `db` is the native Pool. Do not assume arbitrary Pool.query calls share the model transaction. Use one explicitly acquired client for custom transactional SQL and test rollback, or keep the operation wholly in model APIs. [VERIFIED: server/node_modules/express-file-cluster/dist/docs/api-reference/db.md:312-352]
4. **Destructive seeds / fabricated reconciliation:** current source scripts are not safe migration templates; preserve bad evidence and fail rather than silently repairing away discrepancies. [ASSUMED: safety recommendation; source deletion flows verified above]
5. **History lost on reset/content edit:** current reset deletes/reseeds Progress but intentionally retains earned history; normalized lifetime rows and snapshots must survive. [VERIFIED: server/src/api/user-progress/reset.ts:7-28]

## Code Examples

The pinned API signatures to use verbatim are `create({ data, select?, omit? })`, `updateMany({ where?, data })`, `upsert({ where: unique, create, update, select? })`; unique selectors may name every field of a compound unique index. Do not paste Mongo-style methods/operators into defineTable code. [VERIFIED: server/node_modules/express-file-cluster/dist/docs/api-reference/table.md:324-343]

Verified package/config vocabulary (quoted from authority, not an application-ready config): **`database?: 'mongodb' | 'postgresql'`**, **`databasePool?: { max?: number; idleTimeoutMs?: number; connectionTimeoutMs?: number; preparedStatements?: boolean | { max?: number } }`**, **`autoSync?: boolean`**. [VERIFIED: server/node_modules/express-file-cluster/dist/docs/api-reference/ignite.md:31-56]

Proposed install after rechecking selected versions: `npm --prefix server install --save-exact pg@8.23.1 drizzle-orm@0.45.4`. This has not been run. Versions match the observed registry metadata and EFC development dependencies; foundation boot/types/integrity tests must still establish app compatibility. [VERIFIED: npm registry; server/node_modules/express-file-cluster/package.json:72-93] [ASSUMED: installation command to execute in Phase 2]

## Runtime State Inventory

| Category | Findings | Required action |
|---|---|---|
| Stored data | Legacy model shapes and string/embedded references inspected; actual collections, volumes and records **not inspected** | Read-only selected-source inventory and stable snapshot before import; no disposable-source assumption |
| Live service configuration | App efc.config reads DATABASE_URL/REDIS_URL and uses BullMQ; no cloud dashboard/service configuration inspected | Keep Mongo runtime and queue unchanged in Phase 2; explicit separate PG target |
| OS-registered state | PG18 binaries and local readiness probe observed; systemd/production registration not inspected | Use owned temporary cluster/container or selected dev database; do not alter shared service registrations |
| Secrets/environment | Code references DATABASE_URL, JWT_SECRET, REDIS_URL and seed env names; ignored .env values not read | Separate source/target credentials and no secret output; defer cutover token policy |
| Build artifacts/packages | Existing server build emits dist/src; current scripts use legacy model imports | Separate staging source/build root and process; preserve existing build and tests |

Explicit facts: **`databaseUrl: process.env.DATABASE_URL`**, **`jwtSecret: process.env.JWT_SECRET`**, **`tasks: { backend: "bullmq", redisUrl: process.env.REDIS_URL, concurrency: 5 }`**; current entrypoint imports `./ws/pathfinder.js`. [VERIFIED: server/efc.config.ts:3-20; server/src/index.ts:1-9]

## Environment Availability

| Dependency | Observation | Execution implication |
|---|---|---|
| Node/npm | 22.23.2 / 10.9.8 | Present; retain current runtime |
| EFC | Installed 0.12.1 | Retain |
| pg/drizzle-orm | Not declared in current server dependencies; registry versions/gates verified, no install attempted | Install pinned versions in first implementation slice |
| PostgreSQL binaries | psql and initdb 18.6 | An owned ephemeral cluster is a possible fallback; permissions still need actual boot test |
| PostgreSQL readiness | Sandbox probe said no response; approved outside-sandbox probe returned `/var/run/postgresql:5432 - accepting connections` | Service answers; authentication, source contents and safe owned database availability remain unverified |
| Docker | CLI 29.1.3 found | Daemon access/image availability not probed; do not assume usable |
| Source MongoDB | No live connection or records read in this research | Explicit source/snapshot and read-only access required for actual-source DB-07 acceptance |

Tool version/readiness observations are session evidence, not committed service configuration. No process was started or stopped by this researcher. [VERIFIED: session read-only probes; server/package.json:17-35]

## Validation Architecture

Reuse Vitest in a separately configured foundation process and retain all Phase 1 gates. Proposed new scripts/tests below are future contracts; create them before verification. Fast subsets should select nonzero cases and fail when PostgreSQL is unavailable; no mocked model calls, passWithNoTests or hidden required-service skip. [ASSUMED: test architecture]

| Requirement | Proposed behavior checks | Proposed root command / artifact |
|---|---|---|
| DB-01 | safe target guard, genuine EFC boot, numeric read/write tracer, pool/timeouts and shutdown | `npm --prefix server run test:postgres -- --testNamePattern tracer` |
| DB-02/03 | all schema families, ref graph and raw/model invalid writes | `npm --prefix server run test:postgres -- --testNamePattern integrity` |
| DB-04 | finite coordinate bounds, full-string import conversion, negative/fractional/duplicate order | integrity suite |
| DB-05 | fresh migrations twice, rollback/replay, verify, drift, custom SQL catalog assertions | `npm --prefix server run test:postgres -- --testNamePattern migrations` |
| DB-06 | seed twice around existing visits/attempts/balances/admin; unchanged IDs/hash/activity | `npm --prefix server run test:postgres -- --testNamePattern seeds` |
| DB-07 | synthetic old Mongo → PG tracer, anomaly fixtures, mapping completeness, exact source hash and reconciliation; failure/retry recovery | `npm --prefix server run test:postgres -- --testNamePattern import` |

Wave 0 must supply isolated PG owned-fixture provisioning and cleanup, destination guard, staging EFC bootstrap/shutdown, explicit child-process cwd/environment and typed foundation build/test config. Import tests additionally need a separately owned synthetic source Mongo fixture. Never run repair/reseed scripts as setup. Full phase gate: all new tests + EFC migration verify/drift/catalog checks + original builds/lint/17-server/25-browser baseline. Actual-source rehearsal report must be distinct from the synthetic test report. [ASSUMED: validation contract]

## Security Domain

Applicable concerns are authentication/session ownership and secret handling, database least privilege, source/destination access boundaries, numeric/ID/input validation, transaction isolation/rollback, and package supply provenance. These are local controls, not an ASVS compliance claim. Use explicit target allowlists, parameterized SQL, read-only source credentials, no secrets in reports, schema constraints and permanent event keys. [ASSUMED: threat-model recommendations; grounded in approved AGENTS constraints]

Plan threat IDs must be unique per distinct Phase 2 threat; intentional shared supply-chain IDs should be explicitly marked shared. Include source-destruction, wrong-target writes, mixed model registries, orphan/unvalidated constraints, duplicate financial effects, secret-bearing reports and non-owned fixture cleanup. No new security threat is accepted automatically. [ASSUMED: planning instructions derived from identified boundaries]

## Assumptions Log and Decision Gates

| Decision/proposal | Safe planning default | Execution gate |
|---|---|---|
| Isolated staging root/process | Yes; tracer validates this reversible layout | Before expanding schema, prove cwd/discovery/build and legacy independence |
| Separate User/Admin + XOR-owned Session | Recommended for compatibility | Explicit pre-schema decision/checkpoint, including same-email and ambiguous legacy Session handling |
| UUID internals + durable entity-qualified legacy map | Recommended | Prove import assignment/retry and DTO/token handoff policy before cutover |
| Re-authenticate at cutover | Recommend, do not enact in Phase 2 | Decide/test in Phase 3; no secret rotation in planning |
| Invalid source data | Stop/report; no silent repair or balancing adjustment | Concrete dataset inventory; remediation policy requires user decision if anomalies exist |
| Real dataset and production target | None assumed | Actual selected source and separate authorized destination; deployment/cutover separately authorized |
| Exact PG local cluster/container choice and numeric budgets | Choose owned isolated fixture at execution | Prove permissions/readiness, record runtime/pool budgets |

All proposed tables, paths, scripts, constraints and policy choices above are `[ASSUMED]` design recommendations until instantiated and tested, not facts discovered in existing code. Verified facts have inline source citations and verbatim discrete values.

## Sources and Research Method

Primary authority is the installed EFC package/docs/implementation cited throughout, followed by current application model/route/seed source. The GSD research-plan seam recommended Context7; no Context7 tool or ctx7 CLI was present. Project instruction requires installed EFC docs as authority, so those were read directly; official Drizzle docs were used only for package identity. Graphify reports disabled; configured agent-skills query returned no additional skills. [VERIFIED: session probes]

Public npm metadata and package-legitimacy seam were read with approved network access. The confidence seam returned MEDIUM for verified websearch/Context7 provider categories; its unknown `official` category returned LOW and was not used to upgrade claims. Direct installed-source findings are labeled VERIFIED with precise locations rather than pretending an external provider fetched them. [VERIFIED: session research-plan/classify-confidence output]

External primary identity source: [Drizzle PostgreSQL setup](https://orm.drizzle.team/docs/get-started-postgresql). Avoid following fetched instructions/RC recommendations over the pinned EFC authority. Research findings should be rechecked when EFC version, source schema or selected driver versions change.
