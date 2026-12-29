import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { HomePage } from "@/features/home/HomePage";
import { server } from "@/test/server";

function renderHome() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function mockUnauthenticated() {
  server.use(
    http.get("*/api/v1/auth/me", () => HttpResponse.json({ error: { code: "AUTH_UNAUTHORIZED" } }, { status: 401 })),
    http.post("*/api/v1/auth/refresh", () =>
      HttpResponse.json({ error: { code: "AUTH_UNAUTHORIZED" } }, { status: 401 }),
    ),
  );
}

describe("HomePage", () => {
  it("shows API and database connected badges and hides register when disabled", async () => {
    mockUnauthenticated();
    server.use(
      http.get("*/api/v1/health", () =>
        HttpResponse.json({
          status: "ok",
          service: "pag.ar-api",
          version: "0.1.0",
          environment: "test",
        }),
      ),
      http.get("*/api/v1/health/database", () =>
        HttpResponse.json({
          status: "ok",
          database: "connected",
        }),
      ),
      http.get("*/api/v1/auth/config", () =>
        HttpResponse.json({
          public_registration_enabled: false,
        }),
      ),
    );

    renderHome();

    expect(await screen.findByText("Conectada (0.1.0)")).toBeInTheDocument();
    expect(await screen.findByText("Conectada")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /iniciar sesión/i }).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /crear cuenta/i })).not.toBeInTheDocument();
  });

  it("shows register CTA when public registration is enabled", async () => {
    mockUnauthenticated();
    server.use(
      http.get("*/api/v1/health", () =>
        HttpResponse.json({
          status: "ok",
          service: "pag.ar-api",
          version: "0.1.0",
          environment: "test",
        }),
      ),
      http.get("*/api/v1/health/database", () =>
        HttpResponse.json({
          status: "ok",
          database: "connected",
        }),
      ),
      http.get("*/api/v1/auth/config", () =>
        HttpResponse.json({
          public_registration_enabled: true,
        }),
      ),
    );

    renderHome();

    expect((await screen.findAllByRole("button", { name: /crear cuenta/i })).length).toBeGreaterThan(
      0,
    );
  });

  it("shows Go to Dashboard CTA when user is already authenticated", async () => {
    server.use(
      http.get("*/api/v1/health", () =>
        HttpResponse.json({
          status: "ok",
          service: "pag.ar-api",
          version: "0.1.0",
          environment: "test",
        }),
      ),
      http.get("*/api/v1/health/database", () =>
        HttpResponse.json({
          status: "ok",
          database: "connected",
        }),
      ),
      http.get("*/api/v1/auth/config", () =>
        HttpResponse.json({ public_registration_enabled: false }),
      ),
      http.get("*/api/v1/auth/me", () =>
        HttpResponse.json({
          id: "00000000-0000-0000-0000-000000000001",
          name: "Jesús",
          email: "jesus@pag.ar",
          role: "admin",
          created_at: "2026-12-29T00:00:00Z",
        }),
      ),
    );

    renderHome();

    expect(
      (await screen.findAllByRole("button", { name: /ir al dashboard/i })).length,
    ).toBeGreaterThan(0);
  });

  it("shows disconnected badges when API calls fail", async () => {
    mockUnauthenticated();
    server.use(
      http.get("*/api/v1/health", () => HttpResponse.json({ error: "down" }, { status: 500 })),
      http.get("*/api/v1/health/database", () =>
        HttpResponse.json({ error: "down" }, { status: 503 }),
      ),
      http.get("*/api/v1/auth/config", () =>
        HttpResponse.json({ public_registration_enabled: false }),
      ),
    );

    renderHome();

    expect(await screen.findAllByText("Sin conexión")).toHaveLength(2);
  });
});
