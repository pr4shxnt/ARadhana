# Phase 1 — Existing Patterns

**Mapped:** 2026-12-10
**Scope:** BASE-01, BASE-02, BASE-03; baseline only.

## Closest Analogs

| Proposed work | Existing source | Pattern to preserve |
|---------------|-----------------|---------------------|
| HTTP auth regression | server/src/api/auth/login.ts, refresh.ts, logout.ts, me.ts | Actual cookie auth and refresh persistence; explicit status/JSON responses |
| Content/access regression | server/src/api/visiting-places/index.ts; server/src/api/visiting-routes/index.ts | Role middleware, place filtering and route ordering; use real handlers |
| Cookie assertions | server/src/lib/authCookies.ts | Centralized attributes and clearing; never compare/log entire token strings |
| Client refresh regression | client/src/store/api/baseQuery.ts | One refresh attempt and retry path through RTK Query |
| Client role regression | client/src/components/ProtectedRoute.tsx; client/src/App.tsx | Existing redirects and role guards |
| AR type cleanup and sensor harness | client/src/pages/PathfinderPage.tsx | Ref-owned resources, imperative scene/DOM updates and explicit start/stop cleanup |
| Profile state lint fix | client/src/pages/ProfilePage.tsx | Preserve loaded values and user editing behavior; avoid blanket lint disables |
| Geolocation availability lint fix | client/src/pages/admin/WaypointLoggerPage.tsx | Preserve unsupported-browser feedback and watch cleanup |
| New EFC route harness | installed EFC dist/docs/guides/testing.md and api-reference/testing.md | Public createTestApp helper; no app entrypoint import, DB/queue boot remains explicit |

## New Artifacts Needed

No application test analog exists. Introduce focused server tests/helpers/config and browser tests/helpers/config rather than copying a fabricated suite. Package scripts must work through npm --prefix from repository root. Ensure server contract tests resolve emitted dist/src/api relative to the test file and build before mount.

## Boundaries

- EFC model APIs are current 0.12.1; keep uncommitted upgrade changes intact.
- Do not treat node_modules as an edit target; it is reference material only.
- No persistence-model rewrite, production schema change, visual redesign or tracking tuning is part of Phase 1.
- Test fixture data must be isolated from ignored local service data and configured development databases.
- UI appearance and user-facing flows should remain stable while lint fixes receive behavioral checks.

This map is a source-grounded orchestration artifact, not a separate mapper-agent result.
