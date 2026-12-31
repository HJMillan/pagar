const DEFAULT_SITE_URL = "https://pagar-eight.vercel.app";

const rawApiUrl = import.meta.env.VITE_API_URL?.trim();
const rawSentryDsn = import.meta.env.VITE_SENTRY_DSN?.trim();
const rawSiteUrl = import.meta.env.VITE_SITE_URL?.trim();

function normalizeSiteUrl(value?: string): string {
  const base = value && value.length > 0 ? value : DEFAULT_SITE_URL;
  return base.replace(/\/+$/, "");
}

export const env = {
  apiUrl: rawApiUrl && rawApiUrl.length > 0 ? rawApiUrl : "/api/v1",
  sentryDsn: rawSentryDsn && rawSentryDsn.length > 0 ? rawSentryDsn : "",
  siteUrl: normalizeSiteUrl(rawSiteUrl),
  mode: import.meta.env.MODE,
} as const;
