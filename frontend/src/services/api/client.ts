import createClient, { type Middleware } from "openapi-fetch";

import { env } from "@/config/env";
import type { components, paths } from "@/services/api/schema";

const apiBaseUrl = env.apiUrl.replace(/\/api\/v1\/?$/, "");
const defaultOrigin = typeof window !== "undefined" ? window.location.origin : "";
const resolvedBaseUrl = apiBaseUrl || defaultOrigin;

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function readCookie(name: string): string | null {
  if (typeof document === "undefined") {
    return null;
  }
  const match = document.cookie
    .split(/;\s*/)
    .find((entry) => entry.startsWith(`${name}=`));
  if (!match) {
    return null;
  }
  try {
    return decodeURIComponent(match.slice(name.length + 1));
  } catch {
    return null;
  }
}

/** They open, read or close the session: their 401 is an answer, not an expired access token. */
const SESSION_ENDPOINTS = new Set(
  ["login", "register", "refresh", "logout", "me"].map((name) => `/api/v1/auth/${name}`),
);

function isSessionEndpoint(url: string): boolean {
  try {
    const parsed = new URL(url, resolvedBaseUrl || "http://localhost");
    return SESSION_ENDPOINTS.has(parsed.pathname);
  } catch {
    return false;
  }
}

export interface SessionRefresh {
  /** "expired" means the server rejected the session; "unavailable", that it could not answer. */
  outcome: "renewed" | "expired" | "unavailable";
  user?: components["schemas"]["UserResponse"];
}

let inflightRefresh: Promise<SessionRefresh> | null = null;

async function requestRefresh(csrfBeforeWaiting: string | null): Promise<SessionRefresh> {
  const csrfToken = readCookie("csrf_token");
  // Every renewal rotates this cookie: another tab did it while this one waited.
  if (csrfToken !== csrfBeforeWaiting) {
    return { outcome: "renewed" };
  }
  const headers = new Headers();
  if (csrfToken) {
    headers.set("X-CSRF-Token", csrfToken);
  }
  try {
    const response = await globalThis.fetch(`${resolvedBaseUrl}/api/v1/auth/refresh`, {
      method: "POST",
      credentials: "include",
      headers,
      // Closing the page must not lose the new cookies: the old token no longer works.
      keepalive: true,
    });
    if (response.ok) {
      return { outcome: "renewed", user: await response.json() };
    }
    const rejected = response.status === 401 || response.status === 403;
    return { outcome: rejected ? "expired" : "unavailable" };
  } catch {
    return { outcome: "unavailable" };
  }
}

async function refreshOneTabAtATime(): Promise<SessionRefresh> {
  const csrfToken = readCookie("csrf_token");
  // Browsers only offer locks over HTTPS or localhost.
  if (!("locks" in navigator)) return requestRefresh(csrfToken);
  return await navigator.locks.request("pagar-session-refresh", () => requestRefresh(csrfToken));
}

/**
 * The only way to renew the session. Each refresh token works once and the server treats a
 * second use as theft, so requests and tabs must share a single renewal.
 */
export function refreshSession(): Promise<SessionRefresh> {
  if (!inflightRefresh) {
    inflightRefresh = refreshOneTabAtATime().finally(() => {
      inflightRefresh = null;
    });
  }
  return inflightRefresh;
}

async function fetchWithAuthRefresh(request: Request): Promise<Response> {
  if (isSessionEndpoint(request.url)) {
    return globalThis.fetch(request);
  }

  const retryRequest = request.clone();
  const response = await globalThis.fetch(request);
  if (response.status !== 401) {
    return response;
  }

  const { outcome } = await refreshSession();
  if (outcome !== "renewed") {
    return response;
  }

  if (MUTATING_METHODS.has(retryRequest.method.toUpperCase())) {
    const updatedCsrf = readCookie("csrf_token");
    if (updatedCsrf) {
      retryRequest.headers.set("X-CSRF-Token", updatedCsrf);
    }
  }
  return globalThis.fetch(retryRequest);
}

const csrfMiddleware: Middleware = {
  onRequest({ request }) {
    if (MUTATING_METHODS.has(request.method.toUpperCase())) {
      const csrfToken = readCookie("csrf_token");
      if (csrfToken) {
        request.headers.set("X-CSRF-Token", csrfToken);
      }
    }
    return request;
  },
};

export interface ApiErrorEnvelope {
  error?: {
    code?: string;
    message?: string;
    details?: Record<string, unknown>;
    request_id?: string;
  };
}

export function extractApiErrorMessage(error: unknown, fallback: string): string {
  const envelope = error as ApiErrorEnvelope | undefined;
  return envelope?.error?.message ?? fallback;
}

export const apiClient = createClient<paths>({
  baseUrl: resolvedBaseUrl,
  credentials: "include",
  fetch: fetchWithAuthRefresh,
});

apiClient.use(csrfMiddleware);
