# Phase 2: PostgreSQL relational foundation — Pattern Map

Mapped 2026-12-10. No CONTEXT exists; approved requirements and `02-RESEARCH.md` define scope. All new paths below are **proposed**, not existing artifacts. Named analogs were confirmed git-tracked. Existing setup edits remain untouched.

## File Classification

| Proposed file/family | Role | Data flow | Closest tracked analog | Match |
|---|---|---|---|---|
| `server/postgres/efc.config.ts`, `src/index.ts` | config/bootstrap | event-driven | `server/efc.config.ts`, `server/src/index.ts` | role |
| `server/postgres/src/api/health.ts` | controller | request-response | `server/src/api/health.ts` | exact route shape; add actual PG read |
| `server/postgres/src/model/*.ts` | model | CRUD | `server/src/model/User.ts` | domain fields only; different model API |
| `server/postgres/src/migrations/*.ts` | migration | batch | None | new capability |
| `server/postgres/src/seeds/*.ts` | seed | batch | `server/src/scripts/seedOrchid.ts` | content only; execution unsafe to copy |
| `server/postgres/src/import/*.ts` | utility/service | file-I/O/transform/batch | `server/tests/helpers/database.ts` | ownership/guard pattern only |
| `server/postgres/tests/helpers/*.ts` | test utility | CRUD/process lifecycle | `server/tests/helpers/database.ts` | ownership/cleanup pattern |
| `server/postgres/vitest.config.ts`, `tests/*.test.ts` | config/test | batch | `server/vitest.config.ts`, `server/tests/baseline.test.ts` | runner/lifecycle |
| `docs/postgresql-foundation.md`, import runbook/report | docs | file-I/O | `docs/verified-baseline.md` | evidence taxonomy and root commands |
| `server/package.json` scripts | config | batch | existing `test:baseline` script | build-first, explicit cwd |

## Pattern Assignments

### Bootstrap/config and smoke route

`server/src/index.ts:1-5` provides supported public imports and emitted local suffixes:
```ts
import { ignite, gracefulShutdown } from "express-file-cluster";
import config from "../efc.config.js";
ignite(config)
```
Copy the explicit configuration style from `server/efc.config.ts:1-8`, **not its Mongo/task/worker settings**. PG bootstrap must explicitly set engine, URL, bounded runtime pool, no auto-sync, and isolated test tasks/clustering. Do not attach legacy Pathfinder or import legacy models. Use the supported shutdown behavior verified in installed EFC docs; the existing app's `.catch(console.error)` is not sufficient for a failing smoke-process exit.

`server/src/api/health.ts:11-13` demonstrates file-method exports and response shape:
```ts
export const GET = async (_req: Request, res: Response) => {
  res.json({ status: 'OK', timestamp: new Date().toISOString() });
};
```
The proposed tracer must also prove migrated PG model read/write; copying this response alone does not establish database readiness.

### Owned test targets and import guards

`server/tests/helpers/database.ts:8-20` rejects unsafe configuration before connection and generates a unique namespace:
```ts
if (!input) throw new Error('ARADHANA_TEST_MONGO_URI must explicitly select a loopback test database');
const owner = randomUUID().replaceAll('-', '');
const name = `${prefix}_${owner}`;
```
Reuse the **guard-before-connect**, UUID ownership and explicit-input policy. Adapt to PG credentials/owned schemas/databases deliberately; do not paste Mongo URI rules or silently use application `.env`. Cleanup must verify target identity and owner as `database.ts:55-68,93-112` does. `database.ts:120-127` and `server/tests/baseline.test.ts:17-29` provide try/finally lifecycle patterns. Source extraction requires a separate read-only connection or immutable export, without EFC legacy model auto-sync/index initialization.

### Test process isolation

`server/vitest.config.ts:5-12` supplies the retained pattern:
```ts
include: ['tests/**/*.test.ts'],
pool: 'forks',
isolate: true,
fileParallelism: false,
maxWorkers: 1,
sequence: { concurrent: false },
testTimeout: 10_000,
hookTimeout: 15_000,
```
Use separately scoped foundation tests/processes/cwd. Keep the original 17-server/25-browser baseline suites intact. Build before emitted-route tests; missing required PG must fail rather than skip. Do not import Mongo and PG definitions with the same names into one EFC registry.

### Domain field preservation and seed content

`server/src/model/User.ts:24-44` is a source-field inventory analog (name/email/password, flags, tokens, milestones), **not** a target schema/API template. New definitions use documented `defineTable` and inferred records, real refs, normalized history and tightened SQL constraints; Mongo operators/interfaces must not be copied.

`server/src/scripts/seedOrchid.ts:99-118` locates sample content use, but its lines 103-107 delete routes and progress. Extract the data constants; never run/import the executable script or copy its deletion flow. New seeds need stable keys and repeat-run preservation of IDs, activity and admin credentials.

## Shared Patterns and Missing Analogs

- ESM local imports use `.js`; supported EFC imports use the package entry points. No private framework chunks in application code.
- Expected unsafe targets/anomalies fail explicitly before writes; unexpected failures propagate with bounded cleanup. Reports omit secrets and distinguish synthetic tests from real-source reconciliation.
- No tracked application analog implements native `defineTable`, versioned EFC migrations, idempotent PG seeds, entity-qualified legacy maps, snapshot consistency, or balance reconciliation. Use installed EFC docs and `02-RESEARCH.md` for these; do not invent a repository precedent.
- EFC CLI derives model/migration/seed discovery from cwd and has a process-global model registry. The proposed isolated `server/postgres/` root is an architectural requirement to prove in the first tracer, not a current project convention.

Search scope: tracked backend config, entry, health route, model, seed and test files plus baseline documentation. Five primary analog groups were sufficient; no package/runtime mirror is designated as a project analog.
