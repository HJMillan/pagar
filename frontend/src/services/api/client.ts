import createClient, { type Middleware } from "openapi-fetch";

import { env } from "@/config/env";
import type { paths } from "@/services/api/schema";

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

let inflightRefresh: Promise<boolean> | null = null;

function isAuthEndpoint(url: string): boolean {
  try {
    const parsed = new URL(url, resolvedBaseUrl || "http://localhost");
    return parsed.pathname.startsWith("/api/v1/auth/");
  } catch {
    return false;
  }
}

async function performTokenRefresh(): Promise<boolean> {
  if (!inflightRefresh) {
    const refreshUrl = `${resolvedBaseUrl}/api/v1/auth/refresh`;
    const headers = new Headers();
    const csrfToken = readCookie("csrf_token");
    if (csrfToken) {
      headers.set("X-CSRF-Token", csrfToken);
    }
    inflightRefresh = globalThis
      .fetch(refreshUrl, {
        method: "POST",
        credentials: "include",
        headers,
      })
      .then((res) => res.ok)
      .catch(() => false)
      .finally(() => {
        inflightRefresh = null;
      });
  }
  return inflightRefresh;
}

async function fetchWithAuthRefresh(request: Request): Promise<Response> {
  if (isAuthEndpoint(request.url)) {
    return globalThis.fetch(request);
  }

  const retryRequest = request.clone();
  const response = await globalThis.fetch(request);
  if (response.status !== 401) {
    return response;
  }

  const refreshed = await performTokenRefresh();
  if (!refreshed) {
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
