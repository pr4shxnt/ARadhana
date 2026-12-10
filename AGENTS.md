<!-- GSD:project-start source:PROJECT.md -->

## Project

**ARadhana — Reliable Navigation and PostgreSQL**

ARadhana is a mobile-browser heritage tour application for visitors at campuses and landmarks such as Orchid College and Pashupatinath. Visitors follow ordered GPS checkpoints, reveal camera-based media and models, complete quizzes, and earn/redeem points; administrators manage content and users.

This milestone improves the existing application: migrate persistence to PostgreSQL using EFC 0.12.1, make progress and rewards consistent, and make GPS/AR guidance steadier and more responsive.

**Core Value:** A visitor can reliably reach and confirm the correct checkpoint, see its content, and receive the correct reward once.

### Constraints

- **Framework:** Keep EFC 0.12.1 and use its installed `dist/docs/` as the API authority. `server/docs/` is a historical snapshot.
- **Storage:** PostgreSQL is the selected target. Prefer EFC `defineTable` for real relationships; a URL-only switch is not the complete migration.
- **Compatibility:** Preserve REST/WS behavior through adapters or explicitly tested client changes; keep identifier strings opaque to clients.
- **Data:** Never assume an existing source database is disposable. Inventory first; remap every reference and reconcile balances/counts before cutover.
- **Concurrency:** Transactions alone do not fix read/modify/write races. Require conditional writes, unique event keys and rollback tests.
- **Tracking:** Filtering can reduce jitter but cannot manufacture absolute accuracy or visual ground tracking from GPS.
- **Validation:** Desktop traces can test algorithms; real camera/compass performance requires physical phones and recorded evidence.
- **Workflow:** Initialization finishes ready to plan Phase 1; phase execution requires its own GSD command. No deployment is implied.

<!-- GSD:project-end -->

<!-- GSD:stack-start source:codebase/STACK.md -->

## Technology Stack

## Languages

- TypeScript: frontend `~6.0.2` and backend `^5.5.0`, from their package manifests.
- Browser HTML/JavaScript: root `index.html` and `extra/heritage-ar-pathfinder.html`.
- ESM packages throughout; backend TypeScript imports use emitted `.js` suffixes.

## Runtime

- Node.js 22.23.2 is installed and recorded in `.nvmrc`.
- npm 10.9.8; separate `client/package-lock.json` and `server/package-lock.json`.
- No root npm workspace or package manifest.

## Frameworks

- Client: React 19, React Router 7, Redux Toolkit Query, Vite 8, Tailwind CSS 4.
- Server: Express through `express-file-cluster` 0.12.1; `server/src/index.ts` calls `ignite`.
- AR: vendored A-Frame and AR.js in `client/public/vendor/`; versions should be audited before replacing bundles.
- Tests: server declares Vitest 4; no application test files were found.

## Key Dependencies

- Mongoose 8 and EFC `defineModel` provide the current persistence layer.
- BullMQ 5 and Redis provide the transactional-email job queue.
- `jose` signs JWTs, including short-lived WebSocket tickets; bcrypt hashes passwords.
- `ws` implements the custom pathfinder connection in `server/src/ws/pathfinder.ts`.
- Nodemailer sends messages from `server/src/tasks/SendEmail.ts`.
- `pg` and `drizzle-orm` are required by EFC for PostgreSQL but are not app dependencies yet.

## Configuration

- Server CLI loads ignored `.env`; `server/efc.config.ts` explicitly passes runtime values to EFC.
- Client reads `VITE_API_URL` and `VITE_WS_URL`; template is `client/.env.example`.
- Build configs: `client/vite.config.ts`, client TypeScript project references, `server/tsconfig.json`.
- EFC build emits `server/dist/src/` and `server/dist/efc.config.js`.

## Platform Requirements

- Current local services: MongoDB at port 27017 and Redis at port 6379.
- `psql` and `pg_isready` binaries exist; PostgreSQL service readiness has not been verified.
- Real-device camera, geolocation and motion permissions require an appropriate secure origin.
- Deployment platform and supported phone/browser versions have not been specified.

<!-- GSD:stack-end -->

<!-- GSD:conventions-start source:CONVENTIONS.md -->

## Conventions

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

<!-- GSD:conventions-end -->

<!-- GSD:architecture-start source:ARCHITECTURE.md -->

## Architecture

## Pattern Overview

- One backend process in development; configured maximum of two workers in production via EFC.
- Domain operations use EFC model wrappers directly rather than a separate repository layer.
- Persistent relationships are stored as string identifiers and embedded arrays.

## Layers

## Data Flow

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

<!-- GSD:architecture-end -->

<!-- GSD:skills-start source:skills/ -->

## Project Skills

No project skills found. Add skills to any of: `.claude/skills/`, `.agents/skills/`, `.cursor/skills/`, `.github/skills/`, or `.codex/skills/` with a `SKILL.md` index file.
<!-- GSD:skills-end -->

<!-- GSD:workflow-start source:GSD defaults -->

## GSD Workflow Enforcement

Before using Edit, Write, or other file-changing tools, start work through a GSD command so planning artifacts and execution context stay in sync.

Use these entry points:
- `$gsd-fast` for a trivial task inline, with no subagents and no PLAN.md
- `$gsd-quick` for small fixes, doc updates, and ad-hoc tasks
- `$gsd-debug` for investigation and bug fixing
- `$gsd-execute-phase` for planned phase work

Do not make direct repo edits outside a GSD workflow unless the user explicitly asks to bypass it.
<!-- GSD:workflow-end -->

<!-- GSD:profile-start -->

## Developer Profile

> Profile not yet configured. Run `$gsd-profile-user` to generate your developer profile.
> This section is managed by `generate-claude-profile` -- do not edit manually.
<!-- GSD:profile-end -->
