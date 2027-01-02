import * as Sentry from "@sentry/react";

import { env } from "@/config/env";

const REDACTED_BREADCRUMB_CATEGORIES = new Set(["ui.click", "ui.input", "console"]);

/** The links sent by email carry their token after "#". */
function dropFragment(url: unknown): unknown {
  return typeof url === "string" ? url.split("#")[0] : url;
}

export function sanitizeEvent(event: Sentry.ErrorEvent): Sentry.ErrorEvent {
  if (event.request?.url) {
    event.request.url = event.request.url.split("#")[0];
  }
  return event;
}

export function sanitizeBreadcrumb(breadcrumb: Sentry.Breadcrumb): Sentry.Breadcrumb {
  if (breadcrumb.category && REDACTED_BREADCRUMB_CATEGORIES.has(breadcrumb.category)) {
    return {
      category: breadcrumb.category,
      type: breadcrumb.type,
      level: breadcrumb.level,
      timestamp: breadcrumb.timestamp,
    };
  }
  if (breadcrumb.category === "navigation" && breadcrumb.data) {
    const { from, to } = breadcrumb.data;
    return {
      ...breadcrumb,
      data: { ...breadcrumb.data, from: dropFragment(from), to: dropFragment(to) },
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
    beforeSend: sanitizeEvent,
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
