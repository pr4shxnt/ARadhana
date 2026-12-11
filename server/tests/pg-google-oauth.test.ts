import http from 'node:http';
import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import bcrypt from 'bcrypt';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { insert, migrated } from '../postgres/tests/helpers/schema.js';
import { CookieJar, startPgHttp } from './helpers/pgHttp.js';

interface MockTokenPlan {
  claims: Record<string, unknown>;
  expectedChallenge?: string;
}

describe('pg google oauth', () => {
  let fixture: Awaited<ReturnType<typeof migrated>>;
  let appHttp: Awaited<ReturnType<typeof startPgHttp>>;
  let unconfiguredHttp: Awaited<ReturnType<typeof startPgHttp>>;
  let mockGoogleServer: http.Server;
  let mockGoogleOrigin = '';
  let nextTokenPlan: MockTokenPlan | null = null;
  let lastCodeVerifier = '';

  const clientId = 'aradhana-test-client.apps.googleusercontent.com';
  const clientSecret = 'aradhana-test-client-secret';
  const frontendOrigin = 'http://localhost:5173';
  const redirectUri = 'http://127.0.0.1/v1/api/auth/google/callback';

  beforeAll(async () => {
    fixture = await migrated();

    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = await exportJWK(publicKey);
    jwk.kid = 'google-test-key-1';
    jwk.use = 'sig';
    jwk.alg = 'RS256';

    mockGoogleServer = http.createServer(async (req, res) => {
      if (req.url === '/certs' && req.method === 'GET') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ keys: [jwk] }));
        return;
      }

      if (req.url === '/token' && req.method === 'POST') {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk as Buffer);
        const body = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
        lastCodeVerifier = body.get('code_verifier') ?? '';

        if (
          body.get('client_id') !== clientId ||
          body.get('client_secret') !== clientSecret ||
          body.get('grant_type') !== 'authorization_code'
        ) {
          res.writeHead(400, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: 'invalid_client' }));
          return;
        }

        if (nextTokenPlan?.expectedChallenge) {
          const actualChallenge = crypto
            .createHash('sha256')
            .update(lastCodeVerifier)
            .digest('base64url');
          if (actualChallenge !== nextTokenPlan.expectedChallenge) {
            res.writeHead(400, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ error: 'invalid_grant' }));
            return;
          }
        }

        const idToken = await new SignJWT(nextTokenPlan?.claims ?? {})
          .setProtectedHeader({ alg: 'RS256', kid: 'google-test-key-1' })
          .setIssuer('https://accounts.google.com')
          .setAudience(clientId)
          .setIssuedAt()
          .setExpirationTime('5m')
          .sign(privateKey);

        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ id_token: idToken, access_token: 'stub-access-token' }));
        return;
      }

      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => {
      mockGoogleServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = mockGoogleServer.address();
    if (!addr || typeof addr === 'string') throw new Error('Mock Google server failed to bind');
    mockGoogleOrigin = `http://127.0.0.1:${addr.port}`;

    appHttp = await startPgHttp(fixture.url, {
      GOOGLE_CLIENT_ID: clientId,
      GOOGLE_CLIENT_SECRET: clientSecret,
      GOOGLE_REDIRECT_URI: redirectUri,
      OAUTH_SUCCESS_REDIRECT: `${frontendOrigin}/dashboard`,
      GOOGLE_TOKEN_URL: `${mockGoogleOrigin}/token`,
      GOOGLE_JWKS_URL: `${mockGoogleOrigin}/certs`,
    });

    unconfiguredHttp = await startPgHttp(fixture.url, {
      CORS_ORIGINS: frontendOrigin,
    });
  });

  afterAll(async () => {
    await appHttp?.close();
    await unconfiguredHttp?.close();
    if (mockGoogleServer) {
      await new Promise<void>((resolve) => mockGoogleServer.close(() => resolve()));
    }
    await fixture?.close();
  });

  async function startGoogleFlow(from: 'login' | 'register' = 'login') {
    const jar = new CookieJar();
    const start = await appHttp.request(`/auth/google?from=${from}`, {
      jar,
      redirect: 'manual',
    });
    expect(start.status).toBe(302);
    expect(start.location).toBeTruthy();
    const authUrl = new URL(start.location!);
    return { jar, authUrl };
  }

  it('redirects cleanly with oauth_error=not_configured when Google credentials are missing', async () => {
    const loginRes = await unconfiguredHttp.request('/auth/google?from=login', { redirect: 'manual' });
    expect(loginRes.status).toBe(302);
    expect(loginRes.location).toBe(`${frontendOrigin}/login?oauth_error=not_configured`);

    const registerRes = await unconfiguredHttp.request('/auth/google?from=register', { redirect: 'manual' });
    expect(registerRes.status).toBe(302);
    expect(registerRes.location).toBe(`${frontendOrigin}/register?oauth_error=not_configured`);
  });

  it('completes PKCE + RS256 Google sign-in, provisions a verified User + OAuthAccount, issues session + refresh cookies, and reuses the account on repeat sign-in', async () => {
    const { jar, authUrl } = await startGoogleFlow('login');
    expect(authUrl.origin).toBe('https://accounts.google.com');
    expect(authUrl.pathname).toBe('/o/oauth2/v2/auth');
    expect(authUrl.searchParams.get('client_id')).toBe(clientId);
    expect(authUrl.searchParams.get('redirect_uri')).toBe(redirectUri);
    expect(authUrl.searchParams.get('code_challenge_method')).toBe('S256');
    expect(authUrl.searchParams.get('scope')).toBe('openid email profile');

    const state = authUrl.searchParams.get('state')!;
    const nonce = authUrl.searchParams.get('nonce')!;
    const challenge = authUrl.searchParams.get('code_challenge')!;
    expect(state).toBeTruthy();
    expect(nonce).toBeTruthy();
    expect(challenge).toBeTruthy();

    nextTokenPlan = {
      expectedChallenge: challenge,
      claims: {
        sub: 'google-sub-new-user-101',
        email: 'Sita.Devi@Example.com',
        email_verified: true,
        name: 'Sita Devi',
        picture: 'https://lh3.googleusercontent.com/sita.png',
        nonce,
      },
    };

    const callback = await appHttp.request(
      `/auth/google/callback?code=valid-code-1&state=${encodeURIComponent(state)}`,
      { jar, redirect: 'manual' },
    );
    expect(callback.status).toBe(302);
    expect(callback.location).toBe(`${frontendOrigin}/dashboard`);
    expect(lastCodeVerifier.length).toBeGreaterThanOrEqual(43);

    const me = await appHttp.request('/auth/me', { jar });
    expect(me.status).toBe(200);
    expect(me.body.user).toMatchObject({
      role: 'user',
      email: 'sita.devi@example.com',
    });

    const refreshed = await appHttp.request('/auth/refresh', { method: 'POST', jar });
    expect(refreshed.status).toBe(200);

    const profile = await appHttp.request('/user/profile', { jar });
    expect(profile.status).toBe(200);
    expect(profile.body.user).toMatchObject({
      name: 'Sita Devi',
      email: 'sita.devi@example.com',
      avatar: 'https://lh3.googleusercontent.com/sita.png',
      isVerified: true,
      username: null, phone: null, onboardingCompletedAt: null,
    });

    const completed = await appHttp.request('/user/onboarding', { method: 'POST', jar, body: { name: 'Sita Explorer', username: 'Sita_Explorer', phone: '+977 9812345678' } });
    expect(completed.status).toBe(200);
    expect(completed.body.user.onboardingCompletedAt).toBeTruthy();

    // Returning Google sign-in reuses the exact same User and OAuthAccount rows.
    const second = await startGoogleFlow('login');
    nextTokenPlan = {
      expectedChallenge: second.authUrl.searchParams.get('code_challenge')!,
      claims: {
        sub: 'google-sub-new-user-101',
        email: 'sita.devi@example.com',
        email_verified: true,
        name: 'Sita Devi',
        nonce: second.authUrl.searchParams.get('nonce')!,
      },
    };
    const secondCb = await appHttp.request(
      `/auth/google/callback?code=valid-code-2&state=${encodeURIComponent(second.authUrl.searchParams.get('state')!)}`,
      { jar: second.jar, redirect: 'manual' },
    );
    expect(secondCb.status).toBe(302);
    expect(secondCb.location).toBe(`${frontendOrigin}/dashboard`);

    const secondMe = await appHttp.request('/auth/me', { jar: second.jar });
    expect(secondMe.body.user.id).toBe(me.body.user.id);
    expect(secondMe.body.user).toMatchObject({ name: 'Sita Explorer', username: 'sita_explorer', phone: '+9779812345678', onboardingCompletedAt: completed.body.user.onboardingCompletedAt });

    const oauthRows = await fixture.db.query(
      'SELECT * FROM "oauthaccounts" WHERE "key" = $1',
      ['google:google-sub-new-user-101'],
    );
    expect(oauthRows.rows).toHaveLength(1);
  });

  it('links an existing email/password user when Google email is verified and rejects unverified emails, bad state/nonce, cancellation, and suspended accounts', async () => {
    const existing = await insert(fixture.db, 'users', {
      name: 'Existing Visitor',
      email: 'existing.visitor@example.com',
      password: await bcrypt.hash('secret-pass', 4),
      role: 'user',
      isActive: true,
      isVerified: false,
    });

    const linkFlow = await startGoogleFlow('login');
    nextTokenPlan = {
      expectedChallenge: linkFlow.authUrl.searchParams.get('code_challenge')!,
      claims: {
        sub: 'google-sub-existing-202',
        email: 'EXISTING.VISITOR@example.com',
        email_verified: true,
        name: 'Existing Visitor',
        picture: 'https://lh3.googleusercontent.com/existing.png',
        nonce: linkFlow.authUrl.searchParams.get('nonce')!,
      },
    };
    const linked = await appHttp.request(
      `/auth/google/callback?code=link-code&state=${encodeURIComponent(linkFlow.authUrl.searchParams.get('state')!)}`,
      { jar: linkFlow.jar, redirect: 'manual' },
    );
    expect(linked.status).toBe(302);
    expect(linked.location).toBe(`${frontendOrigin}/dashboard`);

    const linkedMe = await appHttp.request('/auth/me', { jar: linkFlow.jar });
    expect(linkedMe.body.user.id).toBe(existing.id);

    // Unverified Google email rejected
    const unverifiedFlow = await startGoogleFlow('register');
    nextTokenPlan = {
      expectedChallenge: unverifiedFlow.authUrl.searchParams.get('code_challenge')!,
      claims: {
        sub: 'google-sub-unverified-303',
        email: 'unverified@example.com',
        email_verified: false,
        nonce: unverifiedFlow.authUrl.searchParams.get('nonce')!,
      },
    };
    const unverifiedRes = await appHttp.request(
      `/auth/google/callback?code=unverified-code&state=${encodeURIComponent(unverifiedFlow.authUrl.searchParams.get('state')!)}`,
      { jar: unverifiedFlow.jar, redirect: 'manual' },
    );
    expect(unverifiedRes.status).toBe(302);
    expect(unverifiedRes.location).toBe(`${frontendOrigin}/register?oauth_error=unverified_email`);

    // State mismatch rejected
    const badStateFlow = await startGoogleFlow('login');
    const badStateRes = await appHttp.request(
      '/auth/google/callback?code=any-code&state=wrong-state',
      { jar: badStateFlow.jar, redirect: 'manual' },
    );
    expect(badStateRes.status).toBe(302);
    expect(badStateRes.location).toBe(`${frontendOrigin}/login?oauth_error=invalid_state`);

    // Nonce mismatch rejected
    const badNonceFlow = await startGoogleFlow('login');
    nextTokenPlan = {
      expectedChallenge: badNonceFlow.authUrl.searchParams.get('code_challenge')!,
      claims: {
        sub: 'google-sub-bad-nonce-404',
        email: 'badnonce@example.com',
        email_verified: true,
        nonce: 'wrong-nonce',
      },
    };
    const badNonceRes = await appHttp.request(
      `/auth/google/callback?code=nonce-code&state=${encodeURIComponent(badNonceFlow.authUrl.searchParams.get('state')!)}`,
      { jar: badNonceFlow.jar, redirect: 'manual' },
    );
    expect(badNonceRes.status).toBe(302);
    expect(badNonceRes.location).toBe(`${frontendOrigin}/login?oauth_error=invalid_state`);

    // Cancelled consent screen redirected back to originating page
    const cancelFlow = await startGoogleFlow('register');
    const cancelRes = await appHttp.request(
      `/auth/google/callback?error=access_denied&state=${encodeURIComponent(cancelFlow.authUrl.searchParams.get('state')!)}`,
      { jar: cancelFlow.jar, redirect: 'manual' },
    );
    expect(cancelRes.status).toBe(302);
    expect(cancelRes.location).toBe(`${frontendOrigin}/register?oauth_error=cancelled`);

    // Suspended user rejected
    await fixture.db.query('UPDATE "users" SET "isActive" = false WHERE "id" = $1', [existing.id]);
    const suspendedFlow = await startGoogleFlow('login');
    nextTokenPlan = {
      expectedChallenge: suspendedFlow.authUrl.searchParams.get('code_challenge')!,
      claims: {
        sub: 'google-sub-existing-202',
        email: 'existing.visitor@example.com',
        email_verified: true,
        nonce: suspendedFlow.authUrl.searchParams.get('nonce')!,
      },
    };
    const suspendedRes = await appHttp.request(
      `/auth/google/callback?code=suspended-code&state=${encodeURIComponent(suspendedFlow.authUrl.searchParams.get('state')!)}`,
      { jar: suspendedFlow.jar, redirect: 'manual' },
    );
    expect(suspendedRes.status).toBe(302);
    expect(suspendedRes.location).toBe(`${frontendOrigin}/login?oauth_error=suspended`);
  });
});
