# Requirements: ARadhana Reliability and PostgreSQL

**Defined:** 2026-12-10
**Core Value:** A visitor can reliably reach and confirm the correct checkpoint, see its content, and receive the correct reward once.

## v1 Requirements

Scope approved by the user through the six-phase proposal and recommended GSD initialization settings. Existing EFC update work is baseline context, not a completed GSD phase.

### Baseline and regression protection

- [x] **BASE-01**: Client lint and both production builds pass, including the existing 9 lint errors and 2 warnings, with reproducible documented commands.
- [x] **BASE-02**: Automated baseline checks exercise retained login/refresh/logout, place/route reads and role protection; the feature inventory distinguishes working flows from placeholder endpoints.
- [x] **BASE-03**: A deterministic test harness can replay timestamped GPS/orientation samples and control browser sensor errors and cleanup without a physical phone.

### PostgreSQL foundation and data preservation

- [x] **DB-01**: A documented local PostgreSQL environment boots with EFC 0.12.1 using installed pg/drizzle-orm drivers, explicit database configuration and bounded connection pools.
- [x] **DB-02**: Target domain entities use EFC defineTable with explicit account/session ownership, typed relations and normalized visit, attempt and reward-event records.
- [x] **DB-03**: Database tests prove foreign keys, required fields, enum/check rules and compound uniqueness reject invalid rows, including user/place progress, user/waypoint visits, user/quiz attempts and one-time award identity.
- [x] **DB-04**: Places and waypoints store validated numeric latitude/longitude; waypoint order is unique within a place and invalid coordinate ranges are rejected.
- [x] **DB-05**: Versioned migrations recreate a clean PostgreSQL database, replay safely, verify against model definitions and report no unexpected drift; constraint validation is checked explicitly.
- [x] **DB-06**: PostgreSQL seed commands create the sample tours/quizzes and a configurable admin account repeatably without deleting existing progress or changing credentials unexpectedly.
- [x] **DB-07**: An import rehearsal inventories source records, maps legacy IDs/references, reports duplicates/orphans, reconciles histories/counts/balances and documents recovery while preserving the source database. **Fresh-start scope approved 2026-12-11:** user confirmed no data to migrate; retained-source work is not applicable. Synthetic tooling/recovery evidence passed; no actual-source acceptance is claimed.

### Compatible application and atomic business operations

- [x] **APP-01**: Retained auth, user/admin, content, quiz, progress and WebSocket flows operate against PostgreSQL with compatible client DTOs and an explicit policy for IDs, old tokens and invalid input.
- [x] **APP-02**: Seed, repair and operational scripts use PostgreSQL-compatible EFC bootstrap/query APIs and no application runtime requires a mongoose connection after cutover.
- [x] **APP-03**: User summaries, leaderboards and admin reporting return the same intended results through filtered/aggregated relational queries with query-count evidence and bounded result sets.
- [x] **TXN-01**: Concurrent/retried checkpoint confirmations persist one visit and one eligible award, with progress and completion counters committed consistently or rolled back together.
- [x] **TXN-02**: A quiz submission persists its permanent attempt, result and eligible award atomically; concurrent duplicate submissions cannot award twice or leave an award without its attempt.
- [x] **TXN-03**: Reward redemption uses a conditional balance deduction and a persisted request-idempotency key; concurrent requests cannot overspend and retrying the same request cannot deduct twice.
- [x] **TXN-04**: A relational reward ledger reconciles to each balance, preserves once-ever award rules across progress resets and rejects duplicate effects under injected mid-operation failures.

### Shared location and stable arrival

- [x] **GPS-01**: One application-owned geolocation watch feeds accepted position state used by navigation, AR translation and server telemetry; starting/stopping/restarting sessions does not duplicate watches.
- [x] **GPS-02**: Location processing validates finite coordinates, accuracy and sample time, rejects stale/impossible jumps and applies bounded filtering in meter coordinates without presenting best-sample accuracy as improved certainty.
- [x] **GPS-03**: Distance and bearing update locally from accepted fixes and a versioned route snapshot while the server remains authoritative for rewards; delayed network responses cannot stall or regress displayed guidance.
- [x] **GPS-04**: Server location handling validates timestamp, accuracy, bounds and sequence, enforces a documented fix-age policy at confirmation and coalesces/serializes work so obsolete responses cannot overwrite newer session state.
- [x] **GPS-05**: Arrival prompts use configurable quality gating, dwell and separate entry/exit thresholds shared consistently with confirmation rules; noisy boundary traces do not repeatedly open/close prompts or inflate reward radius.
- [x] **GPS-06**: Permission denial, sensor errors, stale fixes, socket loss and reconnect have visible recovery states; teardown clears sensors/listeners/timers and reconnect does not replay stale confirmation actions.

### Compass and AR presentation

- [x] **AR-01**: The compass prefers one absolute orientation source with a documented fallback and correct tilt/screen-rotation handling; relative fallback is labeled and does not alternate with absolute readings.
- [x] **AR-02**: Time-aware heading/orientation smoothing handles 359-to-0 wrap and sensor-rate changes; stationary jitter and response delay are compared against the recorded baseline before selecting tuning.
- [x] **AR-03**: Per-frame AR/HUD changes use refs or A-Frame components with bounded React state refreshes; frame interpolation and cleanup prevent GPS camera teleports and accumulated animation loops.
- [x] **AR-04**: Waypoint media preparation, decoding and resource disposal are measured and improved so transitions avoid unnecessary reloads and repeated navigation does not retain prior textures/models/listeners.
- [x] **AR-05**: A representative landmark image/marker or supported visual-anchor prototype is evaluated for placement stability and device capability; unsupported/unreliable tracking falls back to a useful presentation and limitations are recorded.

### Integrated field validation and release readiness

- [x] **VAL-01**: Automated integrated journeys on PostgreSQL cover tour completion, quiz, redemption, resets, migration/import reconciliation and retry/concurrency/failure recovery, with both builds and lint passing.
- [ ] **VAL-02**: Physical Android and iPhone browser sessions record stationary/walking/turning/boundary/interrupted tours, location uncertainty, response delay and frame-time results against baseline; unavailable devices are recorded as pending rather than passed.
- [x] **VAL-03**: A release runbook documents setup, environment, migrations, data rehearsal/recovery, verified and unsupported features, tracking fallback and remaining device limitations; all milestone requirements have linked verification evidence.

## v2 Requirements

- **EXT-01**: Expand validated image/marker tracking to additional landmarks after the representative prototype.
- **EXT-02**: Introduce indexed nearby-place discovery with PostGIS if a measured product/query requirement justifies it.
- **EXT-03**: Complete unrelated scaffolded account/admin features through a separately scoped milestone.

## Out of Scope

| Feature | Reason |
|---------|--------|
| Native mobile rewrite or universal SLAM | Browser-first delivery; exceeds requested fixes |
| Centimeter-level positioning guarantee | GPS filtering cannot establish this accuracy |
| Billing/OAuth/social expansion | Unrelated to reliability and relational migration |
| Queue-backend replacement | Keep existing Redis/BullMQ; PostgreSQL does not require pg-boss |
| Automatic production cutover or source deletion | Requires a concrete tested migration/recovery procedure and separately authorized target |

## Acceptance and Measurement Policy

- Phase 1 captures deterministic traces and current contracts; Phase 4/5 record baseline-versus-change jitter and response delay before accepting tuning.
- Do not choose a universal GPS accuracy radius or filter coefficient without replay/field evidence. Record the selected thresholds and test both sides of each boundary.
- Phase 6 defines its device/browser matrix and acceptable tracking/frame-time budgets before field trials; no physical-device pass may be inferred from desktop/demo tests.
- Database acceptance requires real PostgreSQL integrity and concurrent request tests, not mocked model calls.

## Traceability

| Requirement | Phase | Status |
|-------------|-------|--------|
| BASE-01 | Phase 1 | Complete |
| BASE-02 | Phase 1 | Complete |
| BASE-03 | Phase 1 | Complete |
| DB-01 | Phase 2 | Complete |
| DB-02 | Phase 2 | Complete |
| DB-03 | Phase 2 | Complete |
| DB-04 | Phase 2 | Complete |
| DB-05 | Phase 2 | Complete |
| DB-06 | Phase 2 | Complete |
| DB-07 | Phase 2 | Complete — approved fresh start; actual source not applicable |
| APP-01 | Phase 3 | Complete |
| APP-02 | Phase 3 | Complete |
| APP-03 | Phase 3 | Complete |
| TXN-01 | Phase 3 | Complete |
| TXN-02 | Phase 3 | Complete |
| TXN-03 | Phase 3 | Complete |
| TXN-04 | Phase 3 | Complete |
| GPS-01 | Phase 4 | Complete |
| GPS-02 | Phase 4 | Complete |
| GPS-03 | Phase 4 | Complete |
| GPS-04 | Phase 4 | Complete |
| GPS-05 | Phase 4 | Complete |
| GPS-06 | Phase 4 | Complete |
| AR-01 | Phase 5 | Complete |
| AR-02 | Phase 5 | Complete |
| AR-03 | Phase 5 | Complete |
| AR-04 | Phase 5 | Complete |
| AR-05 | Phase 5 | Complete |
| VAL-01 | Phase 6 | Complete |
| VAL-02 | Phase 6 | Pending — physical Android & iPhone field trials required |
| VAL-03 | Phase 6 | Complete |

**Coverage:**
- v1 requirements: 31
- Mapped to phases: 31
- Verified: 30
- Pending human physical-device checkpoint: 1 (`VAL-02`)
- Unmapped: 0

---
*Last updated: 2026-12-11 after Phase 6 automated/runbook verification (`VAL-01` & `VAL-03` Complete; `VAL-02` Pending physical devices)*
