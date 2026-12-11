---
quick_task: 20261211-google-oauth
title: Implement end-to-end Continue with Google OAuth 2.0 + OIDC sign-in
date: 2026-12-11
status: executing
---

# Quick Plan: Continue with Google OAuth Sign-In

## Goal

Make the existing **"Continue with Google"** (`client/src/components/LoginComponent.tsx`) and **"Sign up with Google"** (`client/src/pages/RegisterPage.tsx`) buttons work end-to-end with ARadhana's PostgreSQL + EFC 0.12.1 backend using Authorization Code + PKCE (`S256`) + OIDC ID-token verification (`jose`) and existing httpOnly session + refresh cookies.

## Tasks

1. **PostgreSQL `OAuthAccount` model & migration:**
   - Add `OAuthAccount` (`defineTable`) in `server/src/model/OAuthAccount.ts` and `server/postgres/src/model/OAuthAccount.ts`.
   - Generate and validate migration `20261211000400_oauth_accounts.ts` in `server/postgres/src/migrations/` and mirror to `server/src/migrations/`.
   - Update `server/postgres/src/lib/catalog.ts` and `server/postgres/tests/migrations.test.ts` so EFC drift/verify checks and all `test:postgres` cases remain green.
2. **Server Google OAuth routes & library:**
   - Implement `server/src/lib/oauth.ts` (PKCE/state/nonce helpers, short-lived `efc_oauth_google` httpOnly state cookie with `SameSite=Lax` / `None; Secure`, `signInWithGoogleProfile` find/link/create `User` + `OAuthAccount` + issue `efc_token` and `efc_refresh_token` via `authCookies.ts`, safe frontend redirect resolution).
   - Implement `GET /v1/api/auth/google` (`server/src/api/auth/google/index.ts`) and `GET /v1/api/auth/google/callback` (`server/src/api/auth/google/callback.ts`) with cryptographic RS256 `id_token` verification via `jose` and graceful redirect errors (`not_configured`, `cancelled`, `invalid_state`, `unverified_email`, `suspended`, `failed`).
   - Document `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, and `OAUTH_SUCCESS_REDIRECT` in `server/.env.example`.
3. **Client wiring:**
   - Add `client/src/lib/googleAuth.ts` for Google OAuth start URL construction and friendly `?oauth_error=` messages.
   - Wire **"Continue with Google"** in `client/src/components/LoginComponent.tsx` and **"Sign up with Google"** in `client/src/pages/RegisterPage.tsx`, including loading state and OAuth error banner display.
4. **Automated verification & inventory:**
   - Add `server/tests/pg-google-oauth.test.ts` testing full OAuth start, PKCE + RS256 JWKS callback, new user provisioning, returning login, existing email account linking, unverified email rejection, state/nonce mismatch, cancellation, suspended user, and missing config.
   - Add `client/tests/google-oauth.spec.ts` verifying both Google buttons and OAuth error banners in Playwright.
   - Register the 2 new API endpoints in `docs/baseline-inventory.json`.
   - Run `server:build`, `test:postgres`, `test:pg`, `client:lint --max-warnings 0`, `client:build`, `test:baseline`, and `node scripts/verify-baseline-inventory.mjs`.
