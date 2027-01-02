const DEFAULT_SITE_URL = "https://pag.ar";

const rawApiUrl = import.meta.env.VITE_API_URL?.trim();
const rawSentryDsn = import.meta.env.VITE_SENTRY_DSN?.trim();
const rawSiteUrl = import.meta.env.VITE_SITE_URL?.trim();

function normalizeSiteUrl(value?: string): string {
  const base = value && value.length > 0 ? value : DEFAULT_SITE_URL;
  return base.replace(/\/+$/, "");
}

/** Who answers for the service on the legal pages, once all its data is set. */
function readLegalOwner(): { name: string; address: string; email: string } | null {
  const name = import.meta.env.VITE_LEGAL_NAME?.trim();
  const address = import.meta.env.VITE_LEGAL_ADDRESS?.trim();
  const email = import.meta.env.VITE_LEGAL_EMAIL?.trim();
  return name && address && email ? { name, address, email } : null;
}

export const env = {
  apiUrl: rawApiUrl && rawApiUrl.length > 0 ? rawApiUrl : "/api/v1",
  sentryDsn: rawSentryDsn && rawSentryDsn.length > 0 ? rawSentryDsn : "",
  siteUrl: normalizeSiteUrl(rawSiteUrl),
  legalOwner: readLegalOwner(),
  mode: import.meta.env.MODE,
} as const;
