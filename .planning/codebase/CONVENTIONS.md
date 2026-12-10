---
last_mapped_commit: 2b7cd1354e79c7c10af475354fe73b8ec47e53d3
last_mapped_at: 2026-12-10
---
# Coding Conventions

**Analysis Date:** 2026-12-10

## Naming and Formatting

- TypeScript/TSX and ESM throughout; strict compiler options in client and server.
- Formatting is mixed: single/double quotes and optional semicolons vary between modules.
- Match surrounding files when changing behavior; avoid unrelated formatting churn.
- React components and domain document interfaces use PascalCase; API payload keys often use snake_case.

## Import Organization

- Backend local imports use `.js` extensions to match NodeNext output.
- Client uses relative imports without an application alias.
- EFC's supported entry points are the main package, `/auth`, `/tasks`, and `/testing`.
- Read the installed EFC docs before using model/config/query APIs; older checked-in docs are historical.

## Server Patterns

- API files export `GET`, `POST`, etc., optional `middlewares`, and descriptive `meta`.
- Protected routes generally use `requireAuth('user', 'admin')` or a narrower role.
- Models currently use `defineModel<DocumentInterface>`; new PostgreSQL models should use documented `defineTable` and inferred record types.
- Business helpers return explicit result objects for expected failures and throw for exceptional errors.
- Avoid `as any` and copied `WithId` workarounds when inferred EFC types remove the need.

## Frontend Patterns

- RTK Query slices define data-fetching endpoints; hooks are consumed by page components.
- ProtectedRoute handles authentication/role routing; AppLayout owns navigation layout.
- The pathfinder mixes React state/effects with imperative A-Frame and DOM updates.
- Per-frame sensor and animation state belongs in refs/components, with cleanup for every watch/listener/frame callback.
- Extract tracking into focused modules rather than duplicating logic across standalone and React scenes.

## Errors and Validation

- Keep REST status codes and response shapes compatible during the database transition.
- Validate IDs, numeric ranges, timestamps and socket frames before using them.
- Authentication cookies are centralized in `server/src/lib/authCookies.ts`.
- Never suppress tracking errors silently; represent permission, stale GPS, socket and tracking states in the interface.

## Documentation and Commits

- Preserve existing uncommitted setup/EFC work; planning commits should stage only planning files and project guidance.
- Treat baseline observations as observations, not proof of every product capability.
- Document unresolved design decisions and real-device checks explicitly.

*Conventions analysis: 2026-12-10*
