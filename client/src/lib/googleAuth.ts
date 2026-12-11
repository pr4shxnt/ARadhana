import { API_URL } from "../store/api/baseQuery";

export type GoogleOAuthOriginPage = "login" | "register";

const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  not_configured:
    "Google sign-in is not configured on this server yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to server/.env.",
  cancelled: "Google sign-in was cancelled. You can try again anytime.",
  invalid_state: "Your Google sign-in session expired. Please try again.",
  unverified_email: "Your Google account must have a verified email address to sign in.",
  suspended: "This account has been suspended. Please contact support.",
  failed: "Google sign-in failed. Please try again.",
};

export function getGoogleAuthUrl(from: GoogleOAuthOriginPage): string {
  const base = API_URL.replace(/\/+$/, "");
  return `${base}/auth/google?from=${from}`;
}

export function getGoogleOAuthErrorMessage(code: string | null): string | null {
  if (!code) return null;
  return OAUTH_ERROR_MESSAGES[code] ?? OAUTH_ERROR_MESSAGES.failed;
}
