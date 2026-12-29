import createClient, { type Middleware } from "openapi-fetch";

import { env } from "@/config/env";
import type { paths } from "@/services/api/schema";

const apiBaseUrl = env.apiUrl.replace(/\/api\/v1\/?$/, "");
const defaultOrigin = typeof window !== "undefined" ? window.location.origin : "";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function readCookie(name: string): string | null {
  if (typeof document === "undefined") {
    return null;
  }
  const match = document.cookie
    .split("; ")
    .find((entry) => entry.startsWith(`${name}=`));
  if (!match) {
    return null;
  }
  return decodeURIComponent(match.slice(name.length + 1));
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
  baseUrl: apiBaseUrl || defaultOrigin,
  credentials: "include",
  fetch: (request) => globalThis.fetch(request),
});

apiClient.use(csrfMiddleware);
