# Isolated PostgreSQL foundation

The retained server still uses MongoDB. `server/postgres/` is a separate EFC 0.12.1
root with its own model registry, build, tightened migrations, catalog verifier,
and repeatable non-destructive seeds. It defines the full relational domain schema
(`Identity`, `Content`, `Journey`, `Rewards`, `ImportState`, plus `FoundationProbe`)
without replacing live application routes, auth, or Pathfinder.
No cutover or deployment has occurred.

The exact drivers are `pg@8.23.1` and `drizzle-orm@0.45.4`. Their npm repository
identities and lockfile SHA-512 integrity values were checked at installation.
Use the installed `server/node_modules/express-file-cluster/dist/docs/` as the
framework authority; `server/docs/` is historical.

## Explicit local target

On 2026-12-11 the operator authorized a fresh PostgreSQL start and confirmed there is no data to migrate. The expired `/tmp` environment was recreated with PostgreSQL 18 on `127.0.0.1:55432` and a synthetic-only MongoDB service on `127.0.0.1:55433`. The private environment file is `/tmp/aradhana-pg-phase02/test.env` (mode `0600` in a `0700` parent). These are isolated test services; application runtime migration is Phase 3 work.

## Approved identity policy (02-02-01)

On 2026-12-10 the user explicitly selected **SEPARATE**: retain separate User
and Admin accounts, unique email within each account table, and never merge
accounts by email. Session has nullable User/Admin foreign keys with an SQL
exactly-one-owner check. Ambiguous or dangling legacy session ownership blocks
import. Internal IDs are UUIDs; durable legacy mappings are qualified by entity
and source identity and point through validated typed foreign keys. Existing
credentials and token fields are preserved as data. Reauthentication at Phase 3
cutover is proposed; Phase 2 does not enforce, rotate or revoke tokens.

Tests require `ARADHANA_TEST_POSTGRES_URL`. There is no fallback to `DATABASE_URL`,
the application `.env`, or a retained database. For example, the address without
credentials is `postgresql://127.0.0.1:55432/aradhana_pg_test`. Supply credentials
privately in the environment; do not commit or paste them into command arguments.
Missing configuration fails the required suite rather than skipping it.

This execution used a separately authorized PostgreSQL 18 cluster owned by the
local user at `/tmp/aradhana-pg-phase02/data`, listening on `127.0.0.1:55432`.
Its parent database is `aradhana_pg_test`; the retained system cluster was not
modified. The cluster and protected environment file under `/tmp` are local
execution resources, not a portable service installation. On another machine,
provision a new loopback test database explicitly and give the selected role
schema creation privileges in that database. Permission failures stop execution;
the test harness does not elevate privileges or create roles.

Each fixture creates a random `aradhana_pg_test_<UUID-without-dashes>` schema in a
transaction and comments it with its owner token before commit. Partial setup
rolls back, including when the provisioning process is killed. Cleanup takes an
advisory lock and rechecks the database, schema, role owner and marker before
dropping that schema. Missing schemas are a safe repeated-cleanup result; missing
or foreign markers stop cleanup. Another owner's data is preserved.

Only `postgres:`/`postgresql:`, literal loopback hosts and the test database
namespace are accepted. URL query options are restricted to the exact owned
schema search path; host/service overrides and arbitrary server options fail
before connecting.

## Commands from the project root

With the protected test URL exported in the shell:

```sh
npm --prefix server run build:postgres
npm --prefix server run test:postgres -- --testNamePattern 'tracer runtime'
npm --prefix server run test:postgres -- --testNamePattern tracer
npm --prefix server run build
```

Vitest runs once, rooted at `server/postgres`, in one fork worker with serial
files. It does not discover the retained server tests. The tracer starts a fresh
`node --import tsx` child with a sanitized environment and staging cwd. It checks
real HTTP boot, a numeric coordinate write/read, UUID identity and bounded
shutdown. Required integration tests use real PostgreSQL, without mocks.

`ARADHANA_FOUNDATION_POSTGRES_URL` selects the owned schema for the runtime and CLI.
The fixture helper returns that URL; do not construct or reuse someone else's
fixture. Normal runtime always uses `autoSync: false`. The temporary task-1 probe
sync switch was removed after the initial migration was generated. A tracer run
applies migrations before the record round-trip.

The guarded CLI runs from the isolated cwd and passes only its checked target as
`DATABASE_URL` to the documented EFC executable. From the project root, with an
owned fixture URL exported as `ARADHANA_FOUNDATION_POSTGRES_URL`:

```sh
npm --prefix server run pg:efc -- generate foundation_probe --tighten
npm --prefix server run pg:efc -- migrate
npm --prefix server run pg:efc -- status
npm --prefix server run pg:efc -- generate --verify
npm --prefix server run pg:efc -- sync --dry-run --exit-code
npm --prefix server run pg:efc -- rollback --steps 1
npm --prefix server run pg:efc -- seed content
SEED_ADMIN_EMAIL=ops@example.test SEED_ADMIN_NAME='Ops Admin' SEED_ADMIN_PASSWORD='<secret>' \
  npm --prefix server run pg:efc -- seed admin
```

### Committed Migrations and Catalog Verification

Three tightened migrations recreate the complete 22-table staging schema:
1. `20261210000100_foundation_probe.ts` — initial EFC bootstrap probe.
2. `20261210000200_identity_content.ts` — separate `users`/`admins`, `roles`, XOR-owned `sessions`, numeric bounded `places`/`waypoints`, and 5-question `quizes`/`questions`/`options` with deferred answer FK.
3. `20261210000300_journeys_rewards.ts` — resettable `progresses`/`progresssteps`, lifetime `visits`/`quizattempts` (with SQL-verified snapshot scoring), `wallets`/`redemptions`/`rewardevents` (mutually exclusive typed target FKs and once-ever unique indexes), and `importmanifests`/`legacymaps`/`sourcearchives`/`milestoneobservations`.

No committed migration calls `Model.sync()`. Because EFC drift checks (`sync --dry-run --exit-code` and `generate --verify`) do not independently inspect custom SQL `CHECK` constraints or composite FKs, `server/postgres/src/lib/catalog.ts` verifies all 22 tables, validated (`convalidated = true`) foreign keys and custom constraints, required `NOT NULL` columns, and unique indexes directly against PostgreSQL system catalogs.

A failing migration halts with exit code 1 without recording itself in `efc_migrations`; previously committed batches stay intact so a corrected migration can retry cleanly.

### Repeatable Non-Destructive Seeds (`DB-06`)

- **Content seed (`seed content`):** Extracted sample tour constants for Orchid College (8 waypoints + 5-question quiz) and Pashupatinath Temple (7 waypoints + 5-question quiz) in `server/postgres/src/lib/seedContent.ts` (never imports or executes legacy destructive Mongo scripts). Runs inside a single transaction under `pg_advisory_xact_lock`, upserts by immutable `seed_key`, updates only seed-owned metadata fields, and preserves stable IDs, `visitor_count`, `progresses`, `visits`, `quizattempts`, `wallets`, `rewardevents`, and `redemptions`. If an incompatible quiz update is attempted after historical `quizattempts` exist, the seed refuses explicitly instead of rewriting historical quiz content.
- **Admin seed (`seed admin`):** Reads `SEED_ADMIN_EMAIL`, `SEED_ADMIN_NAME`, and `SEED_ADMIN_PASSWORD` from the environment (no hardcoded default password). Serializes under `pg_advisory_xact_lock`, hashes new passwords with bcrypt cost 10, and preserves existing admin credentials, name, role, and permissions on repeat runs (allowing `SEED_ADMIN_PASSWORD` to be omitted when the admin already exists). Passwords, hashes, tokens, and connection URLs are never printed to stdout/stderr and are redacted by `scripts/efc.mjs`.

The wrapper permits only the documented migration/status/rollback, tightened
generation/verification, read-only drift, and allowlisted `seed content` / `seed admin` commands shown above. It rejects
arbitrary URLs/flags, direct sync, studio, unknown seeds and generic SQL. Children use
shell-free argv. Failure is nonzero; output redacts target credentials and `SEED_ADMIN_PASSWORD`. A 15s
deadline terminates the CLI process group, followed by a forced kill after 1s.
Runtime test children have a 12s outer deadline and a 5s shutdown deadline.

Runtime pools are explicitly bounded to 2 connections, 5s idle and 3s connection
timeouts, with at most 20 prepared statements per connection. Tests inspect the
native pool options as well as the EFC configuration. Tasks, cache, dashboard,
WebSocket support and clustering are disabled. These are policy limits, not a
capacity measurement. EFC's database CLI does not consume application pool
settings: its default maximum is 10, with the wrapper's external deadline.

The final complete nine-test tracer run took 28.90s including real subprocesses,
migration replay and safety checks; the preceding seven-test runtime run took
14.54s. These are local feedback timings, not production performance claims.
The strict staging build and retained server build are separate verification
commands. Account/session ownership and domain schema remain later-plan work.

## Failure recovery

Every test uses `finally` cleanup for its owned fixture and closes its clients.
If cleanup refuses a missing/changed marker, preserve the schema and investigate
its ownership; do not bypass the check or drop another namespace. A hard kill
after a committed fixture is handed to a test may require inspection of the
random schema and its marker. EFC generation itself uses temporary replay
schemas; after a forced CLI kill, inspect for leftovers before resuming. Never
run blanket schema/database deletion. All retained source inventory, import and
balance reconciliation remain pending in subsequent plans.
