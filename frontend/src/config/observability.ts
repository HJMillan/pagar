import * as Sentry from "@sentry/react";

import { env } from "@/config/env";

const REDACTED_BREADCRUMB_CATEGORIES = new Set(["ui.click", "ui.input", "console"]);

export function sanitizeBreadcrumb(breadcrumb: Sentry.Breadcrumb): Sentry.Breadcrumb {
  if (breadcrumb.category && REDACTED_BREADCRUMB_CATEGORIES.has(breadcrumb.category)) {
    return {
      category: breadcrumb.category,
      type: breadcrumb.type,
      level: breadcrumb.level,
      timestamp: breadcrumb.timestamp,
    };
  }
  return breadcrumb;
}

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
    beforeBreadcrumb: sanitizeBreadcrumb,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      stackFrameVariables: false,
    },
  });
  return true;
}
