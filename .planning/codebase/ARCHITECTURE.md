---
last_mapped_commit: 2b7cd1354e79c7c10af475354fe73b8ec47e53d3
last_mapped_at: 2026-12-10
---
# Architecture

**Analysis Date:** 2026-12-10

## Pattern Overview

**Overall:** React SPA and EFC modular monolith with file-based REST routes, custom WebSocket navigation and queued email.

- One backend process in development; configured maximum of two workers in production via EFC.
- Domain operations use EFC model wrappers directly rather than a separate repository layer.
- Persistent relationships are stored as string identifiers and embedded arrays.

## Layers

**Client UI:** `client/src/pages/` and `client/src/components/`; browser routing is in `client/src/App.tsx`.

**Client data:** `client/src/store/store.ts` registers RTK Query slices in `client/src/store/api/`. `baseQuery.ts` retries unauthorized calls through refresh.

**HTTP boundary:** `server/src/api/` exports handlers, middleware and route metadata. EFC mounts these beneath `/v1/api`.

**Domain logic:** `server/src/lib/proximity.ts`, `arPoints.ts`, and `tripSummaries.ts` coordinate models and business rules.

**Persistence:** `server/src/model/` defines users, admins, places, waypoints, progress, quizzes, attempts, sessions, roles and points.

**Background work:** `server/src/tasks/SendEmail.ts` runs through BullMQ and Redis.

## Data Flow

**Authenticated HTTP:** React RTK Query → credentialed request → EFC cookie/JWT middleware → route/domain operation → MongoDB model → JSON response.

**Navigation:** start progress → obtain ticket → connect `/ws/pathfinder` → independent geolocation watch sends raw coordinates → server queries place/routes/progress → rounded distance/bearing returned → React/imperative HUD updates.

**Checkpoint:** confirmation uses last socket location → route validation → progress array replacement → points update → completion/user counters. These writes currently lack a transaction covering the whole operation.

**Media:** arrival state opens video or 3D entity inside the A-Frame scene. Video follows camera translation; model position stays fixed while GPS camera translation can jump.

## State Management

- RTK Query owns API cache; `PathfinderPage.tsx` owns session/UI state and sensor references.
- Compass callbacks update refs, DOM and some React state.
- GPS-derived values for the camera and navigation do not share one source.
- Server socket position is connection-local and currently has no freshness/accuracy policy.

## Entry Points

- `client/src/main.tsx`: app provider and render.
- `server/src/index.ts`: boot configuration, custom WS attachment and graceful shutdown.
- `server/src/scripts/`: standalone mongoose-dependent seeds/repair.
- Root `index.html`: independent demo, not the React application entry.

## Error Handling and Cross-Cutting Concerns

- REST mixes explicit status responses with framework error handling.
- Custom WS handles JSON and emits error messages; client ignores some error frames and geolocation failures.
- Current validation is largely handwritten; not every boundary has a typed schema.
- New PostgreSQL APIs require DTO compatibility and explicit UUID/legacy-ID strategy.

*Architecture analysis: 2026-12-10*
