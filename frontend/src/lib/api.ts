"use client";

// Client-side API helpers for PROCHECK backend.
// Reads JWT from localStorage under `procheck_token`.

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
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem("procheck_token");
}

function authHeaders(): Record<string, string> {
  const token = getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function handle(res: Response) {
  if (!res.ok) {
    // Session expired / invalid token: clear it and send the user to login.
    // Keyed off the real backend auth response, so it fires exactly when the
    // JWT has expired — no guessing with client timers.
    if (res.status === 401) {
      handleSessionExpired();
    }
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

export async function apiGet<T = unknown>(path: string): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method: "GET",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    cache: "no-store",
  });
  return handle(res) as Promise<T>;
}

export async function apiPost<T = unknown>(
  path: string,
  body?: unknown,
): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: body ? JSON.stringify(body) : undefined,
  });
  return handle(res) as Promise<T>;
}

export async function apiPatch<T = unknown>(
  path: string,
  body?: unknown,
): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: body ? JSON.stringify(body) : undefined,
  });
  return handle(res) as Promise<T>;
}

export async function apiPut<T = unknown>(
  path: string,
  body?: unknown,
): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: body ? JSON.stringify(body) : undefined,
  });
  return handle(res) as Promise<T>;
}

export async function apiDelete<T = unknown>(path: string): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json", ...authHeaders() },
  });
  return handle(res) as Promise<T>;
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
    window.localStorage.setItem("procheck_token", token);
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
    window.localStorage.setItem("procheck_token", token);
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
  window.localStorage.removeItem("procheck_token");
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
