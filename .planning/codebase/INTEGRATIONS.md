---
last_mapped_commit: 2b7cd1354e79c7c10af475354fe73b8ec47e53d3
last_mapped_at: 2026-12-10
---
# External Integrations

**Analysis Date:** 2026-12-10

## Databases and Storage

- MongoDB: current configured local database is `aradhana`; connection enters `server/efc.config.ts` through `DATABASE_URL`.
- EFC models live in `server/src/model/`; seed and repair scripts also connect directly through mongoose.
- Redis: `REDIS_URL` is explicitly passed to BullMQ configuration. Retain the queue during PostgreSQL migration.
- Local MongoDB files live in ignored `.local/mongodb/`; never include data or credentials in planning commits.
- PostgreSQL migration is planned, not executed.

## Authentication

- Cookie JWT authentication uses EFC's `/auth` exports and `server/src/lib/authCookies.ts`.
- Refresh tokens are application-managed fields on separate User and Admin records.
- Custom WebSocket tickets are minted by `server/src/api/ws/ticket.ts` and checked in `server/src/ws/pathfinder.ts`.
- No implemented external OAuth provider was found in the application.
- 2FA/session routes contain placeholders; route presence is not evidence of functional support.

## Email

- `server/src/tasks/SendEmail.ts`: Nodemailer transport using `SMTP_*` environment variables.
- Auth routes enqueue email jobs; link generation uses `APP_URL`.
- Local configuration targets an SMTP catcher at port 1025, but no catcher was started.
- Tests must avoid delivering real emails; use a local test transport or explicit queue fixture.

## Browser and Device APIs

- `client/src/pages/PathfinderPage.tsx`: camera scene, geolocation watches, orientation permissions, WebSocket, pointer/touch interaction.
- `client/src/pages/admin/WaypointLoggerPage.tsx`: location capture for waypoint authoring.
- Current React location watch and AR.js location watch operate independently.
- Network reconnection and sensor loss behavior require explicit acceptance tests.

## Media and Hosting

- Sample route scripts contain Cloudinary-hosted media URLs; this proves content dependencies, not an implemented upload service.
- Legacy tunnel URLs remain in the API fallback and server CORS fallback.
- AR runtime libraries are served locally from `client/public/vendor/`.
- Root and `extra/` reference scenes use different integration/configuration paths from the React app.

## Configuration Boundary

- Version-matched EFC docs: `server/node_modules/express-file-cluster/dist/docs/`.
- `server/docs/` is explicitly marked as a historical v0.2.11 snapshot.
- Keep environment variable names in docs; never record actual JWT, SMTP or database credentials.

*Integration analysis: 2026-12-10*
