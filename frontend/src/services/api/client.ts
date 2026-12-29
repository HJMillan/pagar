import createClient from "openapi-fetch";

import { env } from "@/config/env";
import type { paths } from "@/services/api/schema";

const apiBaseUrl = env.apiUrl.replace(/\/api\/v1\/?$/, "");
const defaultOrigin = typeof window !== "undefined" ? window.location.origin : "";

export const apiClient = createClient<paths>({
  baseUrl: apiBaseUrl || defaultOrigin,
  credentials: "include",
  fetch: (request) => globalThis.fetch(request),
});
