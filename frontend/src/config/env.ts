const rawApiUrl = import.meta.env.VITE_API_URL?.trim();
const rawSentryDsn = import.meta.env.VITE_SENTRY_DSN?.trim();

export const env = {
  apiUrl: rawApiUrl && rawApiUrl.length > 0 ? rawApiUrl : "/api/v1",
  sentryDsn: rawSentryDsn && rawSentryDsn.length > 0 ? rawSentryDsn : "",
  mode: import.meta.env.MODE,
} as const;
