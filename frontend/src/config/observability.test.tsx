import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { initMock } = vi.hoisted(() => ({
  initMock: vi.fn(),
}));

vi.mock("@sentry/react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@sentry/react")>();
  return {
    ...actual,
    init: initMock,
  };
});

import { AppErrorBoundary } from "@/components/layout/AppErrorBoundary";
import { initFrontendSentry, sanitizeBreadcrumb, sanitizeEvent } from "@/config/observability";

function Boom(): never {
  throw new Error("boom");
}

describe("frontend observability", () => {
  beforeEach(() => {
    initMock.mockReset();
  });

  it("does not initialize Sentry when DSN is empty", () => {
    expect(initFrontendSentry("")).toBe(false);
    expect(initFrontendSentry("   ")).toBe(false);
    expect(initMock).not.toHaveBeenCalled();
  });

  it("initializes Sentry with PII collection disabled when DSN is provided", () => {
    expect(initFrontendSentry("https://example@sentry.io/1", "production")).toBe(true);
    expect(initMock).toHaveBeenCalledWith({
      dsn: "https://example@sentry.io/1",
      environment: "production",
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
  });

  it("strips message and data from sensitive UI/console breadcrumbs", () => {
    const click = sanitizeBreadcrumb({
      category: "ui.click",
      type: "ui",
      level: "info",
      timestamp: 123,
      message: "button $ 150.000,00 user@pag.ar",
      data: { value: "secret" },
    });
    expect(click).toEqual({
      category: "ui.click",
      type: "ui",
      level: "info",
      timestamp: 123,
    });

    const nav = { category: "navigation", message: "/dashboard" };
    expect(sanitizeBreadcrumb(nav)).toEqual(nav);
  });

  it("never reports the token of a link sent by email", () => {
    const link = "https://pag.ar/reset-password#token=secreto";
    const event = sanitizeEvent({ type: undefined, request: { url: link } });
    const breadcrumb = sanitizeBreadcrumb({
      category: "navigation",
      data: { from: link, to: "/login" },
    });
    expect(event.request?.url).toBe("https://pag.ar/reset-password");
    expect(breadcrumb.data).toEqual({ from: "https://pag.ar/reset-password", to: "/login" });
  });

  it("renders Spanish fallback UI when a child throws", () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    render(
      <AppErrorBoundary>
        <Boom />
      </AppErrorBoundary>,
    );

    expect(screen.getByText("Algo salió mal")).toBeInTheDocument();
    expect(
      screen.getByText("Ocurrió un error inesperado al mostrar esta pantalla."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Recargar página" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ir al inicio" })).toBeInTheDocument();

    consoleSpy.mockRestore();
  });
});
