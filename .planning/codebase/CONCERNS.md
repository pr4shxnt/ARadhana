---
last_mapped_commit: 2b7cd1354e79c7c10af475354fe73b8ec47e53d3
last_mapped_at: 2026-12-10
---
# Codebase Concerns

**Analysis Date:** 2026-12-10

## Data Integrity

- `server/src/lib/arPoints.ts`: award and redemption read/modify/write whole balances and embedded entries. Concurrent requests can lose updates or spend against the same old balance. Replace with conditional database updates, unique award keys, idempotency and transactions; verify with real concurrent requests.
- `server/src/lib/proximity.ts`: progress, point awards, visitor counters and milestone updates are separate writes. Failures can leave partially completed business operations.
- `server/src/model/UserProgress.ts` and `QuizAttempt.ts`: no compound unique key currently enforces one progress record per user/place or one attempt per user/quiz.
- Embedded references are strings; no database foreign keys or normalized event ledger.

## Migration Coupling

- `server/src/scripts/seed*.ts` and `fixPoints.ts` import/connect/disconnect mongoose directly. They cannot be made PostgreSQL-compatible by only changing a URL.
- Mongo ObjectId records must map to PostgreSQL UUIDs across every relationship and embedded reference. API/client ID compatibility and existing auth token behavior need explicit handling.
- Separate User/Admin models and session ownership need a deliberate relation design; do not invent a foreign key that cannot identify the account type.
- Existing fixture scripts may delete routes/progress on re-seed. New repeatable seeds must preserve user activity by default.

## Tracking and Rendering

- `client/src/pages/PathfinderPage.tsx`: app GPS watch and AR.js camera GPS watch can disagree.
- Navigation depends on server distance/bearing responses; `server/src/lib/proximity.ts` rereads multiple records per fix.
- Camera smoothing is 0.8; compass HUD uses another filter and listens to both absolute/relative event streams.
- `setHeadingDisplay` is called on orientation updates despite comments about avoiding frequent rerenders.
- Model position is fixed but camera translation remains GPS-driven; this is not a visually tracked ground anchor.
- Root `index.html` averages up to six fixes/eight seconds, but reports best raw accuracy as filtered accuracy. This can lag walking and overstate confidence.

## Arrival and Transport

- `server/src/ws/pathfinder.ts` ignores accuracy and lacks location timestamps; confirmation may use an old fix.
- Async socket handlers can overlap and send obsolete results after newer ones; sequence/session state needs explicit control.
- Single distance cutoff in `proximity.ts` permits arrival chatter near the boundary. Add quality gating, dwell and separate exit threshold.
- Client ignores geolocation errors and some WS error frames; disconnection should not silently freeze guidance.

## Quality and Incomplete Features

- Current client lint baseline: 9 errors and 2 warnings; no app tests found.
- 2FA, session management, password-change, settings, some admin endpoints and exports include TODO/placeholder responses. Do not count these as implemented during migration acceptance.
- SMTP is not running locally; email-dependent flows need a test transport.
- Legacy tunnel fallback in `client/src/store/api/baseQuery.ts` makes configuration omissions point outside localhost.

## Scope and Evidence Limits

- EFC has been updated to 0.12.1 and both builds passed before GSD initialization; do not label the earlier schema build failure as still open.
- PostgreSQL server operation, data conversion, phone GPS performance and visual-anchor quality remain unverified.
- No measured production load, tracking accuracy or frame-rate baseline exists.

*Concerns audit: 2026-12-10*
