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

describe("HomePage", () => {
  it("shows API and database connected badges and hides register when disabled", async () => {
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

  it("shows disconnected badges when API calls fail", async () => {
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
