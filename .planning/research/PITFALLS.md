# Pitfalls Research

**Domain:** Relational migration and browser AR/GPS
**Researched:** 2026-12-10
**Confidence:** HIGH for identified code paths/framework rules; MEDIUM for proposed mitigations pending tests

## Critical Pitfalls

### 1. Schema switch mistaken for data conversion

**What goes wrong:** App boots on empty PostgreSQL while relationships, history and auth IDs still point at ObjectIds.
**Why:** EFC supports both engines, but migrations do not transform MongoDB records automatically.
**Avoid:** Inventory, deterministic/repeatable ID maps, reference conversion, reconcile and rehearse cutover/rollback.
**Warning signs:** UUID parse errors, orphan visits, changed balances or lost quiz eligibility.
**Phase:** 2 and 3.

### 2. Constraints appear declared but are not enforced

**What goes wrong:** Duplicate attempts, orphan rows or null required values remain possible.
**Why:** `defineModel` refs are plain columns on PostgreSQL; auto-sync may leave FKs unvalidated and required fields need tightened migrations for database enforcement.
**Avoid:** Use `defineTable`, inspect generated SQL, use `--tighten` where appropriate and verify constraints against actual PostgreSQL catalogs and failing writes.
**Warning signs:** `NOT VALID` warnings, application-only uniqueness, permissive direct database writes.
**Phase:** 2.

### 3. Transactions wrap unsafe balance arithmetic

**What goes wrong:** Concurrent redemption or visit requests produce duplicate effects or inconsistent balance/history.
**Why:** Reads precede whole-record updates; uniqueness is checked only in JavaScript.
**Avoid:** Unique award keys and visit/attempt keys, conditional database balance changes, transactional event writes and retry idempotency. Exercise genuine concurrent requests and injected mid-operation failures.
**Warning signs:** Embedded array replacement, `balance = oldBalance - cost`, separate point/attempt writes.
**Phase:** 3.

### 4. Smooth display mistaken for accurate position

**What goes wrong:** A visually calm marker leads to wrong checkpoint confirmation or long walking lag.
**Why:** Averaging hides bias, a long history delays motion, or uncertainty is copied from the best sample.
**Avoid:** Retain accuracy/fix time; reject bad samples; bound history and prediction; tune stationary jitter and movement delay together. Keep display easing separate from eligibility.
**Warning signs:** Many-meter jumps, low reported uncertainty without independent evidence, radius inflation on poor fixes.
**Phase:** 4 and 6.

### 5. Conflicting orientation/GPS streams

**What goes wrong:** HUD arrow and camera disagree, or heading changes when the phone tilts/rotates.
**Why:** Duplicate location consumers and both relative/absolute orientation events use separate conventions/filters.
**Avoid:** One accepted position source, explicit preferred heading source with fallback, tilt/screen correction, circular/time-aware filtering and cleanup tests.
**Warning signs:** `360 - alpha` treated as universal camera heading, fixed per-event smoothing on variable sensor rates.
**Phase:** 4 and 5.

### 6. GPS model described as a ground anchor

**What goes wrong:** Model slides or jumps when visitors walk nearby.
**Why:** Frozen entity coordinates do not provide visual camera pose or floor detection.
**Avoid:** Name presentation behavior honestly; test marker/image tracking or supported WebXR anchors separately, with capability detection and a stable fallback.
**Warning signs:** Guessed ground height, GPS camera teleports, unsupported-browser dead ends.
**Phase:** 5 and 6.

## Integration Gotchas

- Mongoose-dependent seed/repair scripts need new bootstrap and query APIs; some current re-seeds delete progress.
- Refresh tokens and user/admin ownership must remain coherent across ID changes; existing access JWTs may need explicit expiry/re-login policy.
- EFC model transactions do not establish that raw Pool queries join them; verify before mixing APIs.
- EFC's built-in WS origin/heartbeat/shutdown behavior does not automatically protect the existing custom WS server.
- Script changes must not enqueue real email or use default weak seed passwords.

## Performance Traps

- Raising GPS distance thresholds reduces updates but does not add accuracy.
- `maximumAge` is a cache-age allowance, not an update-frequency request.
- Network-bound guidance, repeated route queries, high-frequency React renders and large media decode can each cause different kinds of perceived stutter.
- More prediction can hide latency while inventing movement; bound extrapolation and show stale state.

## Looks Done But Isn't

- Both builds pass, but database constraints or concurrency fail.
- Health returns 200, but auth/route/quiz/redemption journeys are not exercised.
- Demo mode looks stable, but no real-phone measurement exists.
- Snapshot docs claim 2FA/session support while handlers return placeholders.
- Migration rollback only undoes DDL and cannot reconcile new writes after cutover.

## Recovery Strategies

Keep the source database intact during conversion. Use isolated rehearsal databases and explicit reset commands for fixtures. Reconcile event-derived balances; stop cutover on orphan/duplicate counts. Preserve earlier tracking settings as replay baselines and revert regressions supported by measurements.

## Sources

- [EFC migrations](../../server/node_modules/express-file-cluster/dist/docs/guides/migrations.md)
- [EFC API selection](../../server/node_modules/express-file-cluster/dist/docs/guides/which-api.md)
- [AR.js location behavior](https://ar-js-org.github.io/AR.js-Docs/location-based/)
- [Geolocation specification](https://www.w3.org/TR/geolocation/)
- [ARCore anchor concepts](https://developers.google.com/ar/develop/anchors)
