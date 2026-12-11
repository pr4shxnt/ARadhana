import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import type { CookieOptions, Request, Response } from 'express';
import { issueAccessCookie, setRefreshCookie } from './authCookies.js';
import { pgPool } from './pgTx.js';
import { User } from '../model/Identity.js';
import { OAuthAccount } from '../model/OAuthAccount.js';

const STATE_COOKIE_NAME = 'efc_oauth_google';
const STATE_TTL_MS = 10 * 60 * 1000;
const REFRESH_TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 30;

export type OAuthReturnPage = 'login' | 'register';

export type OAuthErrorCode =
  | 'not_configured'
  | 'cancelled'
  | 'invalid_state'
  | 'unverified_email'
  | 'suspended'
  | 'failed';

export class OAuthFlowError extends Error {
  readonly code: OAuthErrorCode;
  readonly status: number;

  constructor(code: OAuthErrorCode, status: number, message: string) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export interface GoogleOAuthState {
  state: string;
  nonce: string;
  verifier: string;
  from: OAuthReturnPage;
}

export interface GoogleOAuthProfile {
  providerId: string;
  email?: string;
  emailVerified: boolean;
  name?: string;
  avatar?: string;
}

function stateCookieOptions(): CookieOptions {
  const crossSite = process.env.CROSS_SITE_COOKIES === 'true';
  return {
    httpOnly: true,
    secure: crossSite || process.env.NODE_ENV === 'production',
    sameSite: crossSite ? 'none' : 'lax',
    path: '/',
  };
}

export function randomToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function pkceChallenge(verifier: string): string {
  return crypto.createHash('sha256').update(verifier).digest('base64url');
}

export function parseReturnPage(raw: unknown): OAuthReturnPage {
  return raw === 'register' ? 'register' : 'login';
}

export function timingSafeMatch(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function getGoogleOAuthConfig(req: Request): {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
} | null {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim() ?? '';
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() ?? '';
  if (!clientId || !clientSecret) return null;

  const configuredRedirect = process.env.GOOGLE_REDIRECT_URI?.trim();
  const host = req.get('host');
  const redirectUri = configuredRedirect || `${req.protocol}://${host}/v1/api/auth/google/callback`;
  return { clientId, clientSecret, redirectUri };
}

export function resolveFrontendOrigin(): string {
  const configuredSuccess = process.env.OAUTH_SUCCESS_REDIRECT?.trim();
  if (configuredSuccess) {
    try {
      return new URL(configuredSuccess).origin;
    } catch {
      // fall through to CORS_ORIGINS / localhost default
    }
  }
  const corsOrigins = (process.env.CORS_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  for (const origin of corsOrigins) {
    try {
      return new URL(origin).origin;
    } catch {
      continue;
    }
  }
  return 'http://localhost:5173';
}

export function resolveSuccessRedirect(): string {
  const configured = process.env.OAUTH_SUCCESS_REDIRECT?.trim();
  if (configured) return configured;
  return `${resolveFrontendOrigin()}/dashboard`;
}

export function resolveErrorRedirect(from: OAuthReturnPage, code: OAuthErrorCode): string {
  return `${resolveFrontendOrigin()}/${from}?oauth_error=${encodeURIComponent(code)}`;
}

export function rememberGoogleState(res: Response, data: GoogleOAuthState): void {
  res.cookie(STATE_COOKIE_NAME, JSON.stringify(data), {
    ...stateCookieOptions(),
    maxAge: STATE_TTL_MS,
  });
}

export function peekReturnPage(req: Request): OAuthReturnPage {
  const raw = (req as Request & { cookies?: Record<string, string> }).cookies?.[STATE_COOKIE_NAME];
  if (!raw) return 'login';
  try {
    const parsed = JSON.parse(raw) as Partial<GoogleOAuthState>;
    return parseReturnPage(parsed.from);
  } catch {
    return 'login';
  }
}

export function takeGoogleState(req: Request, res: Response, state: unknown): GoogleOAuthState | undefined {
  const raw = (req as Request & { cookies?: Record<string, string> }).cookies?.[STATE_COOKIE_NAME];
  res.clearCookie(STATE_COOKIE_NAME, stateCookieOptions());
  if (!raw || typeof state !== 'string' || !state) return undefined;
  try {
    const saved = JSON.parse(raw) as Partial<GoogleOAuthState>;
    if (
      typeof saved.state !== 'string' ||
      typeof saved.nonce !== 'string' ||
      typeof saved.verifier !== 'string'
    ) {
      return undefined;
    }
    if (!timingSafeMatch(saved.state, state)) return undefined;
    return {
      state: saved.state,
      nonce: saved.nonce,
      verifier: saved.verifier,
      from: parseReturnPage(saved.from),
    };
  } catch {
    return undefined;
  }
}

async function findUserByEmailInsensitive(email: string): Promise<User | null> {
  const exact = await User.findFirst({ where: { email } });
  if (exact) return exact;
  const { rows } = await pgPool().query<{ id: string }>(
    'SELECT "id" FROM "users" WHERE lower("email") = lower($1) LIMIT 1',
    [email],
  );
  const id = rows[0]?.id;
  if (!id) return null;
  return await User.findUnique({ where: { id } });
}

export async function signInWithGoogleProfile(res: Response, profile: GoogleOAuthProfile): Promise<User> {
  const key = `google:${profile.providerId}`;
  const existingAccount = await OAuthAccount.findFirst({ where: { key } });
  let user = existingAccount ? await User.findUnique({ where: { id: existingAccount.user } }) : null;

  if (!user) {
    const normalizedEmail = profile.email?.trim().toLowerCase();
    if (!normalizedEmail || !profile.emailVerified) {
      throw new OAuthFlowError('unverified_email', 400, 'Google did not return a verified email address');
    }

    user = await findUserByEmailInsensitive(normalizedEmail);
    if (!user) {
      const displayName = profile.name?.trim() || normalizedEmail.split('@')[0] || 'ARadhana Explorer';
      const randomPasswordHash = await bcrypt.hash(randomToken(), 10);
      user = await User.create({
        data: {
          name: displayName,
          email: normalizedEmail,
          password: randomPasswordHash,
          isVerified: true,
          ...(profile.avatar ? { avatar: profile.avatar } : {}),
        },
      });
    } else {
      const updates: Partial<{ isVerified: boolean; avatar: string }> = {};
      if (!user.isVerified) updates.isVerified = true;
      if (!user.avatar && profile.avatar) updates.avatar = profile.avatar;
      if (Object.keys(updates).length > 0) {
        user = (await User.update({ where: { id: user.id }, data: updates })) ?? user;
      }
    }

    if (existingAccount) {
      await OAuthAccount.update({
        where: { id: existingAccount.id },
        data: { user: user.id, email: normalizedEmail },
      });
    } else {
      await OAuthAccount.create({
        data: {
          key,
          provider: 'google',
          providerId: profile.providerId,
          email: normalizedEmail,
          user: user.id,
        },
      });
    }
  }

  if (!user.isActive) {
    throw new OAuthFlowError('suspended', 403, 'Account suspended');
  }

  const refreshToken = crypto.randomBytes(40).toString('hex');
  await User.update({
    where: { id: user.id },
    data: {
      refreshToken,
      refreshTokenExpiry: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
    },
  });
  setRefreshCookie(res, refreshToken, REFRESH_TOKEN_TTL_MS);
  await issueAccessCookie(res, { id: user.id, role: user.role, email: user.email });
  return user;
}
