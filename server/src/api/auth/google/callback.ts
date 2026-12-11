import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { Request, Response } from 'express';
import type { RouteMeta } from 'express-file-cluster';
import {
  getGoogleOAuthConfig,
  OAuthFlowError,
  peekReturnPage,
  resolveErrorRedirect,
  resolveSuccessRedirect,
  signInWithGoogleProfile,
  takeGoogleState,
  timingSafeMatch,
  type OAuthReturnPage,
} from '../../../lib/oauth.js';

export const meta: RouteMeta = {
  GET: {
    description: 'Handle Google OAuth callback, verify OIDC ID token, issue session cookies, and redirect to the client.',
  },
};

const DEFAULT_GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const DEFAULT_GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const defaultGoogleKeys = createRemoteJWKSet(new URL(DEFAULT_GOOGLE_JWKS_URL));

function resolveGoogleKeys(): ReturnType<typeof createRemoteJWKSet> {
  if (process.env.NODE_ENV === 'test' && process.env.GOOGLE_JWKS_URL) {
    return createRemoteJWKSet(new URL(process.env.GOOGLE_JWKS_URL));
  }
  return defaultGoogleKeys;
}

function resolveGoogleTokenUrl(): string {
  if (process.env.NODE_ENV === 'test' && process.env.GOOGLE_TOKEN_URL) {
    return process.env.GOOGLE_TOKEN_URL;
  }
  return DEFAULT_GOOGLE_TOKEN_URL;
}

export const GET = async (req: Request, res: Response) => {
  const { code, state, error } = req.query;
  let from: OAuthReturnPage = peekReturnPage(req);

  const saved = takeGoogleState(req, res, state);
  if (saved) from = saved.from;

  if (error) {
    return res.redirect(resolveErrorRedirect(from, error === 'access_denied' ? 'cancelled' : 'failed'));
  }

  const config = getGoogleOAuthConfig(req);
  if (!config) {
    return res.redirect(resolveErrorRedirect(from, 'not_configured'));
  }

  if (!saved || typeof code !== 'string' || !code) {
    return res.redirect(resolveErrorRedirect(from, 'invalid_state'));
  }

  try {
    const tokenResponse = await fetch(resolveGoogleTokenUrl(), {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: config.redirectUri,
        grant_type: 'authorization_code',
        code_verifier: saved.verifier,
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!tokenResponse.ok) {
      return res.redirect(resolveErrorRedirect(from, 'failed'));
    }

    const tokenPayload = (await tokenResponse.json()) as { id_token?: unknown };
    if (typeof tokenPayload.id_token !== 'string' || !tokenPayload.id_token) {
      return res.redirect(resolveErrorRedirect(from, 'failed'));
    }

    const { payload } = await jwtVerify(tokenPayload.id_token, resolveGoogleKeys(), {
      issuer: ['https://accounts.google.com', 'accounts.google.com'],
      audience: config.clientId,
    });

    if (
      typeof payload.sub !== 'string' ||
      !payload.sub ||
      typeof payload.nonce !== 'string' ||
      !timingSafeMatch(payload.nonce, saved.nonce)
    ) {
      return res.redirect(resolveErrorRedirect(from, 'invalid_state'));
    }

    await signInWithGoogleProfile(res, {
      providerId: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : undefined,
      emailVerified: payload.email_verified === true,
      name: typeof payload.name === 'string' ? payload.name : undefined,
      avatar: typeof payload.picture === 'string' ? payload.picture : undefined,
    });

    return res.redirect(resolveSuccessRedirect());
  } catch (err) {
    if (err instanceof OAuthFlowError) {
      return res.redirect(resolveErrorRedirect(from, err.code));
    }
    return res.redirect(resolveErrorRedirect(from, 'failed'));
  }
};
