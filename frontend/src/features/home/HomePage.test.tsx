import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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

function mockPublicApi() {
  mockUnauthenticated();
  server.use(
    http.get("*/api/v1/health", () =>
      HttpResponse.json({ status: "ok", service: "pag.ar-api", version: "0.1.0", environment: "test" }),
    ),
    http.get("*/api/v1/health/database", () =>
      HttpResponse.json({ status: "ok", database: "connected" }),
    ),
    http.get("*/api/v1/auth/config", () =>
      HttpResponse.json({ public_registration_enabled: false }),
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
    expect(screen.getAllByRole("link", { name: /iniciar sesión/i }).length).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: /crear cuenta/i })).not.toBeInTheDocument();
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

    expect((await screen.findAllByRole("link", { name: /crear cuenta/i })).length).toBeGreaterThan(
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
      (await screen.findAllByRole("link", { name: /ir al dashboard/i })).length,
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

  it("switches hero showcase between Dólares propios and Dólar tarjeta presets", async () => {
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
        HttpResponse.json({ status: "ok", database: "connected" }),
      ),
      http.get("*/api/v1/auth/config", () =>
        HttpResponse.json({ public_registration_enabled: false }),
      ),
    );

    const user = userEvent.setup();
    renderHome();

    expect(screen.getAllByText("$ 123.000,00").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("$ 23.000,00").length).toBeGreaterThanOrEqual(1);

    await user.click(screen.getByRole("tab", { name: "Dólar tarjeta" }));

    expect(screen.getByText("$ 153.000,00")).toBeInTheDocument();
    expect(screen.getByText("$ 53.000,00")).toBeInTheDocument();
    expect(screen.queryByText("no aplica")).not.toBeInTheDocument();
    expect(screen.getByText("Impuestos con dólar tarjeta")).toBeInTheDocument();
  });

  it("toggles Devengado and Caja explanation on the ticket", async () => {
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
        HttpResponse.json({ status: "ok", database: "connected" }),
      ),
      http.get("*/api/v1/auth/config", () =>
        HttpResponse.json({ public_registration_enabled: false }),
      ),
    );

    const user = userEvent.setup();
    renderHome();

    expect(
      screen.getByText(/Imputa cada gasto y cada cuota en su mes de compra o período de resumen/i),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Caja" }));

    expect(
      screen.getByText(/Muestra el impacto en el mes de vencimiento real del resumen/i),
    ).toBeInTheDocument();
  });

  it("toggles accessible FAQ disclosures and renders theme wipe button", async () => {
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
        HttpResponse.json({ status: "ok", database: "connected" }),
      ),
      http.get("*/api/v1/auth/config", () =>
        HttpResponse.json({ public_registration_enabled: false }),
      ),
    );

    const user = userEvent.setup();
    renderHome();

    expect(
      screen.getByRole("button", { name: /cambiar a tema/i }),
    ).toBeInTheDocument();

    const faqBtn = screen.getByRole("button", {
      name: "¿Puedo cargar planes de cuotas que ya están en curso?",
    });
    expect(faqBtn).toHaveAttribute("aria-expanded", "false");

    await user.click(faqBtn);
    expect(faqBtn).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(/cuota 5 de 12/i)).toBeVisible();
  });

  it("opens dark without saving it as a preference and gives the theme back on leave", () => {
    mockPublicApi();
    localStorage.removeItem("pagar-theme");
    document.documentElement.classList.remove("dark");

    const { unmount } = renderHome();
    expect(document.documentElement).toHaveClass("dark");
    expect(localStorage.getItem("pagar-theme")).toBeNull();

    unmount();
    expect(document.documentElement).not.toHaveClass("dark");
  });

  it("respects a visitor who already picked the light theme", () => {
    mockPublicApi();
    localStorage.setItem("pagar-theme", "light");
    document.documentElement.classList.remove("dark");

    renderHome();
    expect(document.documentElement).not.toHaveClass("dark");
    expect(screen.getByRole("button", { name: "Cambiar a tema oscuro" })).toBeInTheDocument();
    localStorage.removeItem("pagar-theme");
  });
});
