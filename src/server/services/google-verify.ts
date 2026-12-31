import type { OAuth2Client } from 'google-auth-library';

export interface VerifiedGoogleIdentity {
  sub: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
}

export type GoogleAuthInput =
  | { credential: string; accessToken?: undefined }
  | { accessToken: string; credential?: undefined };

const USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';

/**
 * Verifies either a GIS ID token (`credential`) or an OAuth2 access token (`accessToken`).
 * For access tokens, validates audience, subject, and expiration via `getTokenInfo`, then
 * fetches profile claims from Google's OpenID userinfo endpoint and checks subject parity.
 */
export async function verifyGoogleAuth(
  client: OAuth2Client,
  input: GoogleAuthInput,
  audience: string,
  nowMs: number,
): Promise<VerifiedGoogleIdentity | null> {
  if (input.credential) {
    const ticket = await client.verifyIdToken({ idToken: input.credential, audience }).catch(() => null);
    const payload = ticket?.getPayload();
    if (!payload?.sub) return null;
    return {
      sub: payload.sub,
      email: payload.email,
      email_verified: payload.email_verified,
      name: payload.name,
    };
  }

  if (!input.accessToken) return null;
  const info = await client.getTokenInfo(input.accessToken).catch(() => null);
  if (!info || info.aud !== audience || !info.sub) return null;
  if (Number.isFinite(info.expiry_date) && info.expiry_date <= nowMs) return null;

  let name: string | undefined;
  let email = info.email;
  let emailVerified = info.email_verified;

  try {
    const res = await fetch(USERINFO_URL, {
      headers: { Authorization: `Bearer ${input.accessToken}` },
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) {
      const profile = (await res.json()) as {
        sub?: unknown;
        name?: unknown;
        email?: unknown;
        email_verified?: unknown;
      };
      if (profile.sub !== info.sub) return null;
      if (typeof profile.name === 'string') name = profile.name;
      if (typeof profile.email === 'string') email = profile.email;
      if (typeof profile.email_verified === 'boolean') emailVerified = profile.email_verified;
    }
  } catch {
    // Keep validated tokenInfo identity if userinfo network lookup transiently fails.
  }

  return {
    sub: info.sub,
    email,
    email_verified: emailVerified,
    name,
  };
}
