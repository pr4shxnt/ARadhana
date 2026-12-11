---
quick_task: 20261211-google-oauth
title: Implement end-to-end Continue with Google OAuth 2.0 + OIDC sign-in
status: complete
completed: 2026-12-11
---

# Quick Task Summary: Continue with Google OAuth Sign-In

**Implemented full end-to-end "Continue with Google" (Login) and "Sign up with Google" (Register) using OAuth 2.0 Authorization Code + PKCE (`S256`), RS256 OIDC ID-token verification (`jose`), PostgreSQL `OAuthAccount` table (`defineTable` + EFC migration), and existing HttpOnly access + refresh cookies.**

## Changes Made

- **PostgreSQL Schema & Migration:**
  - Added `OAuthAccount` (`defineTable`) in `server/src/model/OAuthAccount.ts` and `server/postgres/src/model/OAuthAccount.ts` (`key` unique, `provider` enum `['google']`, `providerId`, `email`, `user` FK with `ON DELETE CASCADE`).
  - Generated EFC migration `20261211132653_oauth_accounts.ts` in `server/postgres/src/migrations/` and mirrored to `server/src/migrations/`.
  - Updated `server/postgres/src/lib/catalog.ts`, `server/postgres/tests/migrations.test.ts`, `server/postgres/tests/acceptance.test.ts`, and `server/postgres/tests/tracer.test.ts` so `efc generate --verify` and `efc sync --dry-run --exit-code` pass with zero drift.
- **Server OAuth Endpoints & Helper:**
  - `server/src/lib/oauth.ts`: PKCE/state/nonce generation, timing-safe state verification, short-lived `efc_oauth_google` HttpOnly cookie (`SameSite=Lax` or `None; Secure`), `signInWithGoogleProfile` (finds linked `OAuthAccount`, links verified existing `User` case-insensitively, or provisions a verified new `User` with avatar and random bcrypt password hash, rejects unverified emails and suspended users, issues 30-day `refreshToken` + `efc_refresh_token` + `efc_token` via `authCookies.ts`).
  - `server/src/api/auth/google/index.ts` (`GET /v1/api/auth/google`): initiates Google OAuth 2.0 + PKCE flow or redirects cleanly with `?oauth_error=not_configured` when credentials are absent.
  - `server/src/api/auth/google/callback.ts` (`GET /v1/api/auth/google/callback`): validates state cookie, exchanges code + PKCE verifier, verifies Google RS256 ID token via `jose` `createRemoteJWKSet` + `jwtVerify` (issuer, audience, signature, nonce), signs user in, and redirects to `OAUTH_SUCCESS_REDIRECT` (default `/dashboard`).
  - `server/.env.example`: documented `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, and `OAUTH_SUCCESS_REDIRECT`.
- **Client UI Wiring:**
  - `client/src/lib/googleAuth.ts`: builds `/auth/google?from=login|register` URLs and maps `?oauth_error=` codes to user-friendly banners.
  - `client/src/components/LoginComponent.tsx` & `client/src/pages/RegisterPage.tsx`: wired both Google buttons with redirecting state and `?oauth_error=` error banner rendering.
- **Tests & Inventory:**
  - `server/tests/pg-google-oauth.test.ts` (**3/3 PASS**): real PostgreSQL + real RS256 JWKS stub verifying missing config, PKCE + ID-token verification, new user provisioning, returning sign-in reuse, existing account linking, unverified email rejection, state/nonce mismatch, consent cancellation, and suspended user rejection.
  - `client/tests/google-oauth.spec.ts` (**2/2 PASS**): verifies both Login and Register Google buttons and error banner display in Playwright.
  - Updated `docs/baseline-inventory.json` (`verify-baseline-inventory.mjs` → `status: "OK"`).

## Verification Results

- `npm --prefix server run build` → PASS
- `npm --prefix server run test:pg` → **10/10 files, 36/36 PASS**
- `npm --prefix server run test:postgres` → **12/12 files, 44/44 PASS**
- `npm --prefix client run lint -- --max-warnings 0` → PASS
- `npm --prefix client run test:lint && test:typecheck` → PASS
- `npm --prefix client run build` → PASS
- Playwright `google-oauth.spec.ts` (**2/2 PASS**) + existing baseline (**33/33 PASS**)
- `node scripts/verify-baseline-inventory.mjs` → `status: "OK"`
