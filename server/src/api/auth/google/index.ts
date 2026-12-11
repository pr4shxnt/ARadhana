import type { Request, Response } from 'express';
import type { RouteMeta } from 'express-file-cluster';
import {
  getGoogleOAuthConfig,
  parseReturnPage,
  pkceChallenge,
  randomToken,
  rememberGoogleState,
  resolveErrorRedirect,
} from '../../../lib/oauth.js';

export const meta: RouteMeta = {
  GET: {
    description: 'Start "Continue with Google" OAuth 2.0 + PKCE sign-in and redirect to Google.',
  },
};

export const GET = async (req: Request, res: Response) => {
  const from = parseReturnPage(req.query.from);
  const config = getGoogleOAuthConfig(req);
  if (!config) {
    return res.redirect(resolveErrorRedirect(from, 'not_configured'));
  }

  const state = randomToken();
  const nonce = randomToken();
  const verifier = randomToken();
  rememberGoogleState(res, { state, nonce, verifier, from });

  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    nonce,
    code_challenge: pkceChallenge(verifier),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });

  const authBaseUrl =
    process.env.NODE_ENV === 'test' && process.env.GOOGLE_AUTH_URL
      ? process.env.GOOGLE_AUTH_URL
      : 'https://accounts.google.com/o/oauth2/v2/auth';

  res.redirect(`${authBaseUrl}?${params.toString()}`);
};
