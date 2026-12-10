# Isolated PostgreSQL foundation

The retained server still uses MongoDB. `server/postgres/` is a separate EFC 0.12.1
root with its own model registry, build and migrations. It currently contains only
`FoundationProbe`; it does not provide application routes, auth or Pathfinder.
No cutover or deployment has occurred.

The exact drivers are `pg@8.23.1` and `drizzle-orm@0.45.4`. Their npm repository
identities and lockfile SHA-512 integrity values were checked at installation.
Use the installed `server/node_modules/express-file-cluster/dist/docs/` as the
framework authority; `server/docs/` is historical.

## Explicit local target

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
```

Generation is for a new model change; the initial migration is already committed
as `server/postgres/src/migrations/20261210000100_foundation_probe.ts`. Its SQL was
generated with `--tighten` and reviewed: UUID primary key, double-precision
coordinates, timestamps and required-coordinate constraints. It does not call
model sync or import legacy models. EFC records applied history in
`efc_migrations`. The full tracer applies twice, verifies replay against models,
checks drift exit 0, and asserts only probe/history tables exist in its schema.

The wrapper permits only the documented migration/status/rollback, tightened
generation/verification and read-only drift commands shown above. It rejects
arbitrary URLs/flags, direct sync, studio, seeds and generic SQL. Children use
shell-free argv. Failure is nonzero; output redacts target credentials. A 15s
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
