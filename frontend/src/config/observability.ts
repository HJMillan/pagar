import * as Sentry from "@sentry/react";

import { env } from "@/config/env";

export function initFrontendSentry(
  dsn: string = env.sentryDsn,
  environment: string = env.mode,
): boolean {
  const normalizedDsn = dsn.trim();
  if (!normalizedDsn) {
    return false;
  }

  Sentry.init({
    dsn: normalizedDsn,
    environment,
    tracesSampleRate: 0,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    },
  });
  return true;
}

export function captureFrontendException(error: unknown): void {
  if (!Sentry.getClient()) {
    return;
  }
  Sentry.captureException(error);
}
