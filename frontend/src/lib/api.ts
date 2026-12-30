"use client";

// Client-side API helpers for PROCHECK backend.
// Tokens live in localStorage and are managed by ./session, which renews the
// short-lived access token silently so an active user is never signed out
// mid-task (BUG-059).

import {
  accessTokenNeedsRenewal,
  clearTokens,
  getAccessToken,
  getRefreshToken,
  renewSession,
  storeTokens,
} from "./session";

function getApiUrl(): string {
  const envUrl = process.env.NEXT_PUBLIC_API_URL;
  if (envUrl) return envUrl;
  if (typeof window !== "undefined") {
    const { protocol, hostname } = window.location;
    if (hostname !== "localhost" && hostname !== "127.0.0.1") {
      return `${protocol}//${hostname}:5000/api`;
    }
  }
  return "http://localhost:4000/api";
}

const API_URL = getApiUrl();

export type CurrentUser = {
  id: string;
  email: string;
  role:
    | "principal_admin"
    | "vendedor"
    | "capacitador"
    | "client"
    | "client_admin"
    | "subcontractor"
    | "employee";
  name?: string;
  isVerified?: boolean;
  [k: string]: unknown;
};

function getToken(): string | null {
  return getAccessToken();
}

function authHeaders(): Record<string, string> {
  const token = getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function handle(res: Response) {
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      // NestJS returns { statusCode, message, error } where `error` is only the
      // generic HTTP reason phrase ("Bad Request"). Always prefer `message`,
      // which carries the real, user-facing Spanish text. Validation pipes send
      // `message` as an array of strings — join those.
      const raw = body?.message ?? body?.error;
      const text = Array.isArray(raw) ? raw.filter(Boolean).join(". ") : raw;
      if (typeof text === "string" && text.trim()) {
        msg = text.trim();
      }
    } catch {
      // ignore parse errors
    }
    throw new Error(msg);
  }
  const ct = res.headers.get("content-type") || "";
  if (ct.includes("application/json")) return res.json();
  return res.text();
}

/**
 * Performs an authenticated request, renewing the access token when needed
 * (BUG-059).
 *
 * Two layers, because either one alone leaves a hole:
 *
 *  1. BEFORE sending, if the stored access token is at or past its renewal
 *     point, renew first. This is the common path for an active user and costs
 *     no failed request.
 *  2. If the request comes back 401 anyway — the token expired mid-flight, or
 *     the clock was skewed — renew ONCE and replay the request with the new
 *     token. Only if renewal reports the session is truly over do we send the
 *     user to the login screen.
 *
 * Concurrent callers share a single renewal (see `renewSession`), so a screen
 * that loads ten panels at once performs one exchange, not ten.
 */
async function authedFetch(path: string, init: RequestInit): Promise<Response> {
  const url = `${API_URL}${path}`;
  const send = () =>
    fetch(url, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(init.headers as Record<string, string> | undefined),
        ...authHeaders(),
      },
    });

  if (accessTokenNeedsRenewal()) {
    try {
      const renewed = await renewSession(API_URL);
      if (renewed === null && getRefreshToken() === null) {
        // No way to renew at all. Fall through: an endpoint that needs no
        // session still works, and one that does will 401 below.
      } else if (renewed === null) {
        handleSessionExpired();
      }
    } catch {
      // Renewal could not be reached. Try the request with the token we have —
      // it may still be inside its final seconds, and a transient network
      // problem must not log an active user out.
    }
  }

  const res = await send();
  if (res.status !== 401) return res;

  // The access token was rejected. Attempt exactly one silent renewal+replay.
  if (!getRefreshToken()) {
    handleSessionExpired();
    return res;
  }

  let renewed: string | null;
  try {
    renewed = await renewSession(API_URL);
  } catch {
    // Renewal endpoint unreachable — report the original failure rather than
    // ending a session that may well still be valid.
    return res;
  }

  if (!renewed) {
    // The refresh token is expired or revoked: this really is the end of the
    // session, which is the one case where redirecting is correct.
    handleSessionExpired();
    return res;
  }

  return send();
}

export async function apiGet<T = unknown>(path: string): Promise<T> {
  const res = await authedFetch(path, { method: "GET", cache: "no-store" });
  return handle(res) as Promise<T>;
}

export async function apiPost<T = unknown>(
  path: string,
  body?: unknown,
): Promise<T> {
  const res = await authedFetch(path, {
    method: "POST",
    body: body ? JSON.stringify(body) : undefined,
  });
  return handle(res) as Promise<T>;
}

export async function apiPatch<T = unknown>(
  path: string,
  body?: unknown,
): Promise<T> {
  const res = await authedFetch(path, {
    method: "PATCH",
    body: body ? JSON.stringify(body) : undefined,
  });
  return handle(res) as Promise<T>;
}

export async function apiPut<T = unknown>(
  path: string,
  body?: unknown,
): Promise<T> {
  const res = await authedFetch(path, {
    method: "PUT",
    body: body ? JSON.stringify(body) : undefined,
  });
  return handle(res) as Promise<T>;
}

export async function apiDelete<T = unknown>(path: string): Promise<T> {
  const res = await authedFetch(path, { method: "DELETE" });
  return handle(res) as Promise<T>;
}

/**
 * Returns a valid access token for callers that build their own `fetch` (file
 * downloads and the narration stream, which need non-JSON responses), renewing
 * first when the stored one is about to expire so those requests are covered by
 * the same silent renewal as everything else.
 */
export async function getFreshAccessToken(): Promise<string | null> {
  if (accessTokenNeedsRenewal()) {
    try {
      await renewSession(API_URL);
    } catch {
      /* keep whatever token we have */
    }
  }
  return getAccessToken();
}

export async function login(
  email: string,
  password: string,
): Promise<{ token: string; user: CurrentUser }> {
  const res = await fetch(`${API_URL}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  // Backend returns `accessToken`; older docs said `token`. Accept both.
  const raw = (await handle(res)) as {
    accessToken?: string;
    token?: string;
    refreshToken?: string;
    user: CurrentUser & { firstName?: string; lastName?: string };
  };
  const token = raw.accessToken || raw.token || "";
  const user: CurrentUser = {
    ...raw.user,
    name:
      raw.user.name ||
      [raw.user.firstName, raw.user.lastName].filter(Boolean).join(" ") ||
      raw.user.email,
  };
  if (typeof window !== "undefined") {
    // Clear any progress cached by a previous user of this browser before the
    // new session starts (BUG-031).
    purgeLegacyProgressKeys();
    // Drop the previous session's tokens before writing the new pair, so a
    // refresh token belonging to whoever used this browser last can never be
    // carried into this session.
    clearTokens();
    // Keep the refresh token alongside the access token, so an active session
    // can be renewed silently instead of dying at the 15-minute mark (BUG-059).
    storeTokens({ accessToken: token, refreshToken: raw.refreshToken });
    window.localStorage.setItem("procheck_user", JSON.stringify(user));
  }
  return { token, user };
}

export async function registerPublic(input: {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  companyName?: string;
}): Promise<{ token: string; user: CurrentUser }> {
  const res = await fetch(`${API_URL}/auth/register-public`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const raw = (await handle(res)) as {
    accessToken?: string;
    token?: string;
    refreshToken?: string;
    user: CurrentUser & { firstName?: string; lastName?: string };
  };
  const token = raw.accessToken || raw.token || "";
  const user: CurrentUser = {
    ...raw.user,
    name:
      raw.user.name ||
      [raw.user.firstName, raw.user.lastName].filter(Boolean).join(" ") ||
      raw.user.email,
  };
  if (typeof window !== "undefined") {
    purgeLegacyProgressKeys();
    clearTokens();
    storeTokens({ accessToken: token, refreshToken: raw.refreshToken });
    window.localStorage.setItem("procheck_user", JSON.stringify(user));
  }
  return { token, user };
}

/**
 * Removes every `procheck_progress_*` key.
 *
 * Those keys were scoped to the COURSE, not to the signed-in user, so on a
 * shared browser one learner's completed-module list was rendered as the next
 * learner's progress — showing "Completado 100%" and a certificate link to
 * someone who had studied nothing (BUG-031). Progress now comes from the
 * server only, but browsers that used the old build still hold these keys,
 * so both sides of a session change sweep them away.
 */
export function purgeLegacyProgressKeys() {
  if (typeof window === "undefined") return;
  try {
    const stale: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith("procheck_progress_")) stale.push(key);
    }
    stale.forEach((key) => window.localStorage.removeItem(key));
  } catch {
    /* storage unavailable — nothing to clear */
  }
}

export function logout() {
  if (typeof window === "undefined") return;
  clearTokens();
  window.localStorage.removeItem("procheck_user");
  purgeLegacyProgressKeys();
}

/**
 * Clears the session and redirects to the login page. Used both for an
 * explicit logout button and automatically when the backend returns 401
 * (session/token expired). Preserves the current locale in the path.
 */
let sessionExpiredHandled = false;
export function handleSessionExpired() {
  if (typeof window === "undefined") return;
  // Avoid redirect loops if several requests 401 at once, and don't bounce
  // a user who is already on an auth page.
  if (sessionExpiredHandled) return;
  const path = window.location.pathname;
  const locale = path.split("/")[1] === "en" ? "en" : "es";
  if (/\/(login|register|forgot-password|reset-password|change-password)(\/|$)/.test(path)) {
    return;
  }
  sessionExpiredHandled = true;
  logout();
  window.location.href = `/${locale}/login?expired=1`;
}

export function logoutAndRedirect() {
  if (typeof window === "undefined") return;
  const path = window.location.pathname;
  const locale = path.split("/")[1] === "en" ? "en" : "es";
  logout();
  window.location.href = `/${locale}/login`;
}

export function getCurrentUser(): CurrentUser | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem("procheck_user");
  if (!raw) return null;
  try {
    return JSON.parse(raw) as CurrentUser;
  } catch {
    return null;
  }
}
