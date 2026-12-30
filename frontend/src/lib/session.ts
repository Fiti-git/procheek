"use client";

/**
 * Session token storage and silent renewal.
 *
 * The backend issues a SHORT-LIVED access token (15 minutes) plus a long-lived
 * refresh token. Before BUG-059 the frontend stored only the access token and
 * treated every 401 as "session over", so an actively-working user was thrown
 * back to the login screen exactly 15 minutes after logging in — which is what
 * the client reported on 28/12.
 *
 * The fix is here rather than in a longer access token: the access token stays
 * short (so a stolen one dies quickly and `logout` / `change-password` take
 * effect fast), and the client quietly exchanges the refresh token for a new
 * access token whenever the old one runs out. The user only returns to the
 * login screen when the REFRESH token is gone — i.e. after real, prolonged
 * inactivity, or after the session was deliberately revoked.
 */

const ACCESS_KEY = "procheck_token";
const REFRESH_KEY = "procheck_refresh_token";

/**
 * Renew this many milliseconds before the access token's own expiry, so a
 * request that is already in flight when the clock ticks over does not have to
 * fail and retry. Also absorbs modest clock skew between browser and server.
 */
const RENEW_SKEW_MS = 60 * 1000;

export function getAccessToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(ACCESS_KEY);
  } catch {
    return null;
  }
}

export function getRefreshToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(REFRESH_KEY);
  } catch {
    return null;
  }
}

/** Persist a freshly issued token pair. A missing refresh token leaves any
 *  existing one untouched, so a partial response cannot silently downgrade a
 *  working session into one that cannot renew. */
export function storeTokens(tokens: {
  accessToken?: string | null;
  refreshToken?: string | null;
}) {
  if (typeof window === "undefined") return;
  try {
    if (tokens.accessToken) {
      window.localStorage.setItem(ACCESS_KEY, tokens.accessToken);
    }
    if (tokens.refreshToken) {
      window.localStorage.setItem(REFRESH_KEY, tokens.refreshToken);
    }
  } catch {
    /* storage unavailable (private mode / quota) — requests still work until
       the access token expires, they just cannot be renewed. */
  }
}

export function clearTokens() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(ACCESS_KEY);
    window.localStorage.removeItem(REFRESH_KEY);
  } catch {
    /* nothing to clear */
  }
}

/**
 * Seconds-since-epoch expiry encoded in a JWT, or null when the token is
 * absent or not readable. Decoding only — the signature is verified by the
 * backend on every request; this is used purely to decide *when* to renew.
 */
export function getAccessTokenExpiry(token: string | null = getAccessToken()): number | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length < 2) return null;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded)) as { exp?: number };
    return typeof payload.exp === "number" ? payload.exp : null;
  } catch {
    return null;
  }
}

/** True when the access token is missing, unreadable, or close enough to its
 *  expiry that the next request would very likely be rejected. */
export function accessTokenNeedsRenewal(): boolean {
  const token = getAccessToken();
  if (!token) return false; // nothing to renew — caller is simply logged out
  const exp = getAccessTokenExpiry(token);
  if (exp === null) return false; // cannot tell; let the backend decide
  return exp * 1000 - Date.now() <= RENEW_SKEW_MS;
}

// --- single-flight renewal -------------------------------------------------

/**
 * While a renewal is in flight every other caller awaits THIS promise instead
 * of starting its own. A dashboard screen fires a dozen requests at once; with
 * one call per request they would each rotate the refresh token, invalidate
 * each other, and log the user out — the opposite of the fix.
 */
let inFlight: Promise<string | null> | null = null;

type RefreshResponse = {
  accessToken?: string;
  refreshToken?: string;
};

/**
 * Exchange the stored refresh token for a new access token.
 *
 * Returns the new access token, or null when the session genuinely cannot be
 * renewed (no refresh token, or the backend rejected it because it expired or
 * was revoked). A null result is the caller's signal to send the user to the
 * login screen; anything else must NOT end the session.
 *
 * Network failures reject rather than returning null, so a flaky connection is
 * never mistaken for an expired session.
 */
export function renewSession(apiUrl: string): Promise<string | null> {
  if (inFlight) return inFlight;

  inFlight = (async () => {
    const refreshToken = getRefreshToken();
    if (!refreshToken) return null;

    const res = await fetch(`${apiUrl}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
      cache: "no-store",
    });

    if (res.status === 401 || res.status === 403) {
      // The refresh token itself is expired or revoked: this session is over.
      return null;
    }
    if (!res.ok) {
      // Server trouble (500, 502, offline proxy...). Not an expired session —
      // surface it so the original request fails loudly instead of silently
      // signing the user out.
      throw new Error("No pudimos renovar tu sesión en este momento.");
    }

    const body = (await res.json()) as RefreshResponse;
    if (!body?.accessToken) {
      throw new Error("No pudimos renovar tu sesión en este momento.");
    }
    storeTokens(body);
    return body.accessToken;
  })();

  // Clear the shared slot however it settles, so the NEXT expiry can renew
  // again. Without this a single failure would wedge renewal forever.
  const settled = inFlight;
  settled
    .catch(() => undefined)
    .finally(() => {
      if (inFlight === settled) inFlight = null;
    });

  return inFlight;
}

/** Test seam: forget any in-flight renewal. */
export function resetRenewalForTests() {
  inFlight = null;
}
