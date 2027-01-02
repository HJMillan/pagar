/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_SITE_URL?: string;
  readonly VITE_SENTRY_DSN?: string;
  readonly VITE_LEGAL_NAME?: string;
  readonly VITE_LEGAL_ADDRESS?: string;
  readonly VITE_LEGAL_EMAIL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
