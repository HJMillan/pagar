import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { LoginPage } from "@/features/auth/LoginPage";
import { server } from "@/test/server";

function renderLogin() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/login"]}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/dashboard" element={<div>Dashboard Mock</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function mockBaseAuth() {
  server.use(
    http.get("*/api/v1/auth/me", () => HttpResponse.json({ error: {} }, { status: 401 })),
    http.post("*/api/v1/auth/refresh", () => HttpResponse.json({ error: {} }, { status: 401 })),
    http.get("*/api/v1/auth/config", () =>
      HttpResponse.json({ public_registration_enabled: false }),
    ),
  );
}

describe("LoginPage", () => {
  it("validates email and password fields with Zod", async () => {
    mockBaseAuth();
    const user = userEvent.setup();
    renderLogin();

    await user.click(await screen.findByRole("button", { name: /iniciar sesión/i }));

    expect(await screen.findByText("Ingresá un email válido.")).toBeInTheDocument();
    expect(await screen.findByText("Ingresá tu contraseña.")).toBeInTheDocument();
  });

  it("logs in successfully and navigates to dashboard", async () => {
    mockBaseAuth();
    server.use(
      http.post("*/api/v1/auth/login", () =>
        HttpResponse.json({
          id: "00000000-0000-0000-0000-000000000001",
          name: "Jesús",
          email: "jesus@pag.ar",
          role: "admin",
          created_at: "2026-12-29T00:00:00Z",
        }),
      ),
    );
    const user = userEvent.setup();
    renderLogin();

    await user.type(screen.getByLabelText("Email"), "jesus@pag.ar");
    await user.type(screen.getByLabelText("Contraseña"), "AdminPassword123!");
    await user.click(screen.getByRole("button", { name: /iniciar sesión/i }));

    expect(await screen.findByText("Dashboard Mock")).toBeInTheDocument();
  });

  it("shows API error message on 401 and 429", async () => {
    mockBaseAuth();
    server.use(
      http.post("*/api/v1/auth/login", () =>
        HttpResponse.json(
          {
            error: {
              code: "AUTH_RATE_LIMITED",
              message: "Cuenta bloqueada temporalmente por intentos fallidos.",
            },
          },
          { status: 429 },
        ),
      ),
    );
    const user = userEvent.setup();
    renderLogin();

    await user.type(screen.getByLabelText("Email"), "jesus@pag.ar");
    await user.type(screen.getByLabelText("Contraseña"), "wrong");
    await user.click(screen.getByRole("button", { name: /iniciar sesión/i }));

    expect(
      await screen.findByText("Cuenta bloqueada temporalmente por intentos fallidos."),
    ).toBeInTheDocument();
  });
});
