# Phase 3 Research: Application Migration and Consistent Rewards

**Phase:** `03-application-migration-and-consistent-rewards`
**Requirements:** `APP-01`, `APP-02`, `APP-03`, `TXN-01`, `TXN-02`, `TXN-03`, `TXN-04`
**Precondition:** Phase 2 PostgreSQL relational foundation (`DB-01`..`DB-06` verified; `DB-07` retained-source rehearsal checkpoint `02-06-02` must be resolved before final application cutover).

## 1. Current Runtime Surface & Persistence Inventory

From `docs/baseline-inventory.json` (76 HTTP endpoints across `server/src/api/**`, 1 custom WS server in `server/src/ws/pathfinder.ts`, 6 operational scripts in `server/src/scripts/`):

- **Implemented & retained runtime flows (49 endpoints + WS):**
  - **Auth & Sessions (10):** `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/change-password`, `POST /auth/forgot-password`, `POST /auth/reset-password`, `POST /auth/verify-email`, `GET /ws/ticket`.
  - **User Self-Service & Profile (7):** `GET/PUT /user/profile`, `PUT /user/avatar`, `DELETE /user/account`, `GET /user/dashboard`, `GET /user/points`, `POST /user/points/redeem`.
  - **Community & Search (3):** `GET /users/leaderboard`, `GET /users/search`, `GET /users/:id`.
  - **Admin Users & Overview (7):** `GET /admin/dashboard`, `GET /admin/analytics`, `GET /admin/users`, `GET/PUT/DELETE /admin/users/:id`, `POST /admin/users/:id/{activate,suspend,verify}`, `GET /admin/users/export`.
  - **Places, Waypoints & Quizzes (14):** `GET/POST /visiting-places`, `GET/PUT/DELETE /visiting-places/:id`, `GET/POST /visiting-routes`, `GET/PUT/DELETE /visiting-routes/:id`, `POST /visiting-routes/bulk`, `GET/PUT /visiting-places/:id/quiz`, `POST /visiting-places/:id/quiz/attempt`.
  - **Progress & Pathfinder (5 + WS):** `GET/POST /user-progress`, `POST /user-progress/reset`, `GET /user-progress/summary`, `GET /health`, `WS /ws/pathfinder`.
- **Placeholders (27 endpoints):** Remain clearly classified placeholders per `docs/baseline-inventory.json` (out of scope per `EXT-03`, must not break or falsely claim persistence).
- **Operational scripts (6):** `seedAdmin.ts`, `seedOrchid.ts`, `seedPashupati.ts`, `seedQuiz.ts`, `seedBadge.ts`, `fixPoints.ts` — all currently `import mongoose from 'mongoose'` and execute destructive `deleteMany`/in-memory mutations.

## 2. Exact Concurrency & Consistency Defects in Current Code

| Area | File & Lines | Current Defect | Target PostgreSQL Fix |
|---|---|---|---|
| **Checkpoint visit & rewards (`TXN-01`)** | `server/src/lib/proximity.ts:134-209` | 5 non-transactional writes (`UserProgress.update` → `awardPoints(place_complete)` → `VisitingPlace.update(visitor_count + 1)` → `awardPoints(milestone/side_quest)` → `User.update(milestones)`). Concurrent `confirm_visit` calls double-pass `next.route_id === routeId`, double-award points, and double-increment `visitor_count`; mid-flow crash leaves partial progress without award or vice versa. | Single EFC `transaction()` + row-level lock (`SELECT ... FOR UPDATE` on `progresses`) + conditional `UPDATE progresssteps SET visited = true WHERE ... AND visited = false` + `INSERT INTO visits ... ON CONFLICT (user, waypoint) DO NOTHING` + `INSERT INTO rewardevents ... ON CONFLICT DO NOTHING` + atomic `UPDATE wallets SET total = total + $pts` + atomic `UPDATE places SET visitor_count = visitor_count + 1` strictly gated on newly inserted `place_complete` event. |
| **Quiz attempt & award (`TXN-02`)** | `server/src/api/visiting-places/[id]/quiz/attempt.ts:32-64` | Calls `awardPoints` BEFORE `QuizAttempt.create` with no transaction; crash leaves points without an attempt. Does not validate integer answer range `[0, options.length - 1]`. | Single EFC `transaction()`: validate exact 5 integer answers in bounds; insert `QuizAttempt` with immutable question `snapshot` first (unique `(user, quiz)` rejects concurrent races with `23505` → `409`); insert `RewardEvent(kind='quiz', attempt=attempt.id)` and atomically increment `wallets.total` in the same transaction. |
| **Reward redemption (`TXN-03`)** | `server/src/lib/arPoints.ts:57-81` & `server/src/api/user/points/redeem.ts` | Non-atomic read-check-write (`ledger.total < reward.cost` → `ArPoints.update`). Concurrent requests overspend balance. No `Idempotency-Key` / `request_key` deduplication on retries. | Single EFC `transaction()`: require/accept `Idempotency-Key` header or `request_key` body field (client `arApi.ts` generates per-action UUID). Insert `redemptions(user, request_key, catalog_id, label, cost, redeemed_at)` guarded by `redemptions_user_request_key_key`; on conflict return stored redemption result (409 if different `catalog_id`). Execute conditional `UPDATE wallets SET total = total - $cost WHERE "user" = $userId AND total >= $cost RETURNING total`; if 0 rows, roll back and return `400 Not enough AR points`. Insert `RewardEvent(kind='redeem', redemption=..., points=-cost)` in the same tx. |
| **Ledger reconciliation & reset survival (`TXN-04`)** | `server/src/api/user-progress/reset.ts` & `server/src/lib/arPoints.ts` | Progress reset deletes `UserProgress`, relying on fragile `User.milestones` string array and embedded `ArPoints.entries`. | Reset deletes only `progresssteps` + `progresses` and re-seeds unvisited steps inside a transaction; permanent `visits`, `quizattempts`, `redemptions`, `rewardevents`, and `wallets` stay untouched. Once-ever partial unique indexes (`event_visit_once`, `event_attempt_once`, `event_place_once`) enforce zero re-farming across resets. Every wallet balance reconciles identically to `SUM(rewardevents.points)`. |

## 3. Relational Reporting & Query-Count Bottlenecks (`APP-03`)

- **`GET /users/leaderboard` (`server/src/api/users/leaderboard.ts:35-75`):** Currently runs 3 unbounded full-collection scans (`User.find({})`, `UserProgress.find({})`, `VisitingRoutes.find({})`) and joins in JS (`O(U * P)`).
  - **PostgreSQL design:** Single bounded relational aggregate SQL query joining `users` (filtered `isActive = true AND role = 'user'`), `progresses`, `progresssteps` (`visited = true`), and `waypoints`, with `GROUP BY u.id`, `ORDER BY` chosen sort + tie-breakers, `LIMIT 20`. Query count: **1**.
- **`GET /admin/analytics` (`server/src/api/admin/analytics/index.ts:53-98`):** Currently scans all `users`, `userprogresses`, and `visitingplaces` into memory.
  - **PostgreSQL design:** Bounded SQL aggregates with `WHERE createdAt >= now() - make_interval(days => $1)` for daily registrations, daily milestone visits (`visits` where `waypoint_type = 'milestone'`), role counts (`GROUP BY role`), status counts (`COUNT(*) FILTER (WHERE ...)`), and per-place started/completed counts (`GROUP BY p.id`, bounded `LIMIT`). Constant query count (**<= 5** regardless of user/progress volume).
- **`GET /user-progress/summary` (`server/src/lib/tripSummaries.ts:42-105`):** Currently executes `3 + 2N` queries (N+1 across every `UserProgress` record).
  - **PostgreSQL design:** Bounded batch relational queries (`progresses` JOIN `places`, batch `progresssteps` + `waypoints` for `place = ANY(...)`, permanent `visits` + `rewardevents` + `milestoneobservations` for `user`). Constant query count (**<= 4** regardless of trip count).
- **Evidence tooling:** EFC 0.12.1 exports `getQueryMetrics()` and `resetQueryMetrics()` (`logging.queries.metrics: true`) plus raw `pg` query counters in tests to assert exact bounded query counts even as rows scale from 5 to 50+.

## 4. Client DTO Compatibility & Opaque ID / Token Policy (`APP-01`)

- **DTO adapters (`server/src/lib/dto.ts`):**
  - `VisitingPlace` DTO: `{ id, name, description, lat: String(p.lat), long: String(p.long), badge: p.badge ?? undefined, visit_threshold_meters: p.visit_threshold_meters, visitor_count: p.visitor_count }` (matches `client/src/store/api/visitingPlaceApi.ts` where `lat`/`long` are strings).
  - `VisitingRoute` DTO: `{ id, visiting_place_id: wp.place, name, description, type, coordinates: { lat: String(wp.lat), long: String(wp.long) }, media: wp.media ?? undefined, video: wp.video ?? undefined, model3d: wp.model3d ?? undefined, index: wp.index }` (matches `visitingRoutesApi.ts` & `PathfinderPage.tsx`).
  - `UserProgress` DTO: `{ id, user_id: prog.user, visiting_place_id: prog.place, route_progress: steps.map(s => ({ route_id: s.waypoint, route_index: s.index, visited: s.visited })) }`.
  - `MyPointsResponse` DTO: `{ total: wallet.total, entries: events.map(e => ({ source: e.kind, ref_id: mappedRefId(e), label: e.label, points: e.points, earned_at: e.earned_at.toISOString() })), rewards: REWARDS }`.
  - `PlaceQuizResponse` DTO: strips `correct_index` on `quiz.questions`; builds `review` from immutable `QuizAttempt.snapshot` when attempted.
- **Opaque ID & Invalid-Input Policy:**
  - Strict `UUID_RE` check before any PostgreSQL UUID bind; malformed strings never trigger raw PostgreSQL `22P02` 500 errors (return `400` or `404` cleanly).
  - Optional 24-hex legacy ObjectId resolution through `legacymaps(entity, legacy_id)` on read/navigation routes (`VisitingPlace`, `VisitingRoutes`, `Quiz`) so bookmarked legacy URLs resolve cleanly to target UUIDs without exposing internal DB errors.
- **Pre-Cutover Token Policy:**
  - Any JWT access cookie, WS ticket, or refresh token carrying a non-UUID subject ID (e.g., pre-cutover Mongo 24-hex ObjectId) is explicitly rejected with `401 Unauthorized` (clearing stale auth cookies on `/auth/refresh`) rather than crashing UUID queries or silently aliasing accounts.

## 5. Cutover & No-Mongoose Guarantee (`APP-02`)

- Consolidate Phase 2's validated `defineTable` models (`server/postgres/src/model/*.ts`) and migrations (`server/postgres/src/migrations/*.ts`) into the runtime application (`server/src/model/`, `server/src/migrations/`, `server/efc.config.ts` with `database: 'postgresql'`, `autoSync: false`, bounded pool).
- Port all operational scripts (`seedAdmin`, `seedOrchid`, `seedPashupati`, `seedQuiz`, `seedBadge`, `fixPoints` → `reconcileLedger`) to EFC PostgreSQL APIs (`upsertSeedContent`, `seedAdminAccount`, read-only ledger reconciliation check).
- Add an automated import-graph/runtime assertion proving zero `mongoose` imports or connections exist anywhere in `server/src/` after cutover, while preserving EFC 0.12.1 and Redis/BullMQ email queue (`SendEmail.ts`).
