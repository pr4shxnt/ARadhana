---
last_mapped_commit: 2b7cd1354e79c7c10af475354fe73b8ec47e53d3
last_mapped_at: 2026-12-10
---
# Technology Stack

**Analysis Date:** 2026-12-10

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

*Stack analysis: 2026-12-10*
