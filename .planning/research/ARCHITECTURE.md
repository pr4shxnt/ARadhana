# Architecture Research

**Domain:** EFC PostgreSQL migration and browser location/AR reliability
**Researched:** 2026-12-10
**Confidence:** HIGH for documented framework behavior; MEDIUM for target design until phase planning

## Standard Architecture

### System Overview

```text
Browser sensors → accepted location/heading state → local guidance + AR renderer
                              │
                              └→ bounded timestamped telemetry → server session
Client API calls → EFC routes → domain operations → EFC defineTable → PostgreSQL
                                         └→ existing BullMQ → SMTP transport
```

### Component Responsibilities

- Sensor adapter: owns one location watch, preferred orientation source, permissions and teardown.
- Quality/filter layer: retains raw samples, checks timestamp/accuracy/jumps, emits accepted estimates and honest confidence state.
- Navigation: consumes route snapshot/version and accepted location, calculates target distance/bearing locally.
- Renderer: interpolates display translation and orientation with frame time; avoids React state changes every sensor tick.
- Transport: sends bounded raw/accepted metadata with sample sequence and session identity; reconnects without replaying stale confirmations.
- Server proximity session: validates samples, uses a current route snapshot and serialized/coalesced evaluations; reloads on route version change.
- Domain transactions: validate authoritative progress and write visits, awards, attempts and redemptions atomically.

## Recommended Project Structure

- Keep existing `server/src/api/` and `client/src/store/api/` boundaries.
- Introduce focused client tracking modules under `client/src/lib/` or a dedicated feature directory; extract from `PathfinderPage.tsx` incrementally.
- Keep database definitions under `server/src/model/`; add versioned `src/migrations/` and EFC-native `src/seeds/` as needed.
- Add domain services for visit, quiz and redemption transactions instead of duplicating logic between REST and WS handlers.

## Architectural Patterns

### Relational core with compatibility DTOs

Use `defineTable` and inferred records internally, keeping API identifiers opaque strings. Existing embedded progress and ledger entries should become bounded relational rows where consistency, indexing or history require it. Preserve user-visible quiz/point behavior through explicit serializers.

Candidate entities: Account/User/Admin (ownership decision pending), Place, Waypoint, Progress, Visit, Quiz, QuizQuestion, QuizAttempt, Wallet, Award/LedgerEntry and Redemption. Normalize incrementally by domain; JSON remains suitable for genuinely document-shaped media/config metadata.

### Atomic event and balance operations

Use unique keys for one-time awards and visit/attempt identity. Within an EFC model transaction, create events and increment/decrement balances with database operations. Conditional balance deduction must include `balance >= cost`; a transaction around stale JavaScript arithmetic does not prevent overspending.

EFC native `db` is a pool. Do not assume ad hoc `db.query()` participates in an EFC model transaction. Verify a supported transaction-bound native path before requiring raw SQL in a transactional operation; prefer documented model calls.

### One sensor state, separate presentation interpolation

Filter in a local meter coordinate system and retain raw metadata for validation. Feed the same accepted sample to navigation and AR. Keep presentation interpolation separate from reward eligibility: an animated point is not a fresh observation.

## Data Flow

1. Inventory source data and determine ID/reference mapping, duplicate policy and auth transition.
2. Create/replay migrations in isolated PostgreSQL, including tightened constraints where required.
3. Convert source data without modifying MongoDB; reconcile counts, references, award identities and balances.
4. Port model queries/DTOs and scripts; rehearse rollback and application cutover.
5. Deliver authoritative atomic workflows and resilient client tracking.

## Scaling Considerations

- Route snapshots should be versioned/invalidateable rather than queried for every display sample.
- Query metrics are opt-in and process-local in EFC; measure before claiming performance gains.
- Worker count multiplies connection-pool capacity. Configure bounded totals explicitly.
- Keep only the latest eligible location when asynchronous proximity work backs up; preserve explicit confirmation ordering.

## Anti-Patterns

- A connection URL change presented as a data migration.
- `defineModel.ref` mistaken for a PostgreSQL FK.
- Foreign keys left `NOT VALID` or required columns nullable without verification.
- Persisting unlimited raw sensor samples as part of every user/progress document.

## Sources

- [EFC table/relations](../../server/node_modules/express-file-cluster/dist/docs/api-reference/table.md)
- [EFC transactions](../../server/node_modules/express-file-cluster/dist/docs/api-reference/db.md)
- [EFC migrations](../../server/node_modules/express-file-cluster/dist/docs/guides/migrations.md)
- [Geolocation specification](https://www.w3.org/TR/geolocation/)
- [Device orientation specification](https://www.w3.org/TR/orientation-event/)
