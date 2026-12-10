---
last_mapped_commit: 2b7cd1354e79c7c10af475354fe73b8ec47e53d3
last_mapped_at: 2026-12-10
---
# Codebase Structure

**Analysis Date:** 2026-12-10

## Directory Layout

```text
client/                  React/Vite application and its npm lockfile
  public/vendor/         Vendored A-Frame/AR.js runtime scripts
  src/components/        Layout, access guard, reusable UI
  src/pages/             User pages, pathfinder, admin screens
  src/store/api/         RTK Query endpoint definitions and types
server/                  EFC backend and its npm lockfile
  efc.config.ts          Runtime and framework configuration
  src/api/               File-based HTTP routes
  src/model/             Current EFC defineModel definitions
  src/lib/               Progress, points, trip summaries, cookie helpers
  src/ws/                Custom pathfinder upgrade/connection handler
  src/tasks/             Email background job
  src/scripts/           Seed and repair commands
  docs/                  Historical EFC documentation snapshot
extra/                   Standalone scene/logger reference pages
index.html               Independent AR/GPS reference demo
.planning/               GSD project, research, roadmap and state
.local/                  Ignored local service data/logs
```

## Key Locations

- Navigation/sensor/rendering changes start in `client/src/pages/PathfinderPage.tsx`.
- REST contracts are mirrored between `server/src/api/` and `client/src/store/api/`.
- Arrival validation is in `server/src/lib/proximity.ts` and `server/src/ws/pathfinder.ts`.
- Award/redemption consistency is in `server/src/lib/arPoints.ts` and quiz-attempt routes.
- Route lifecycle behavior is in `server/src/api/visiting-places/` and `visiting-routes/`.
- Seeds use `server/src/scripts/seed*.ts`; future EFC-native seeds can live in `server/src/seeds/`.
- Future versioned SQL migrations belong in `server/src/migrations/` per installed EFC docs.

## Naming Conventions

- React pages/components: PascalCase filenames.
- Backend model files: PascalCase; API folders use URL-like names.
- Dynamic route segments use `[id].ts` and `[id]/` folders.
- Backend data mixes snake_case domain keys and camelCase auth fields; preserve external DTOs while normalizing database naming deliberately.

## Special Directories

- `node_modules/` and build output are ignored and reproducible through npm commands.
- `server/node_modules/express-file-cluster/dist/docs/` is the authoritative framework reference.
- `.env` files are ignored. Root `.nvmrc` pins the local runtime.
- No root package scripts or checked-in CI workflow were found.

*Structure analysis: 2026-12-10*
