import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { RegisterPage } from "@/features/auth/RegisterPage";
import { server } from "@/test/server";

function renderRegister() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/register"]}>
        <Routes>
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/dashboard" element={<div>Dashboard destino</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("RegisterPage", () => {
  it("hides the form when public registration is disabled", async () => {
    server.use(
      http.get("*/api/v1/auth/me", () => HttpResponse.json({ error: {} }, { status: 401 })),
      http.post("*/api/v1/auth/refresh", () => HttpResponse.json({ error: {} }, { status: 401 })),
      http.get("*/api/v1/auth/config", () =>
        HttpResponse.json({ public_registration_enabled: false }),
      ),
      http.get("*/api/v1/charge-rules/provinces", () => HttpResponse.json([])),
    );

    renderRegister();

    expect(
      await screen.findByText("El registro público se encuentra deshabilitado en este momento."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /crear cuenta/i })).not.toBeInTheDocument();
  });

  it("submits selected province_code when creating an account", async () => {
    let submittedPayload: Record<string, unknown> | null = null;
    const user = userEvent.setup();

    server.use(
      http.get("*/api/v1/auth/me", () => HttpResponse.json({ error: {} }, { status: 401 })),
      http.post("*/api/v1/auth/refresh", () => HttpResponse.json({ error: {} }, { status: 401 })),
      http.get("*/api/v1/auth/config", () =>
        HttpResponse.json({ public_registration_enabled: true }),
      ),
      http.get("*/api/v1/charge-rules/provinces", () =>
        HttpResponse.json([
          {
            code: "AR-C",
            name: "Ciudad Autónoma de Buenos Aires (CABA)",
            default_iibb_percentage: "2.00",
          },
          {
            code: "AR-S",
            name: "Santa Fe",
            default_iibb_percentage: "3.00",
          },
        ]),
      ),
      http.post("*/api/v1/auth/register", async ({ request }) => {
        submittedPayload = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(
          {
            id: "u-new",
            name: "Ana",
            email: "ana@pag.ar",
            role: "user",
            created_at: "2026-12-29T12:00:00Z",
          },
          { status: 201 },
        );
      }),
    );

    renderRegister();

    await screen.findByRole("option", { name: /Santa Fe \(3\.00%\)/i });
    await user.type(screen.getByLabelText("Nombre"), "Ana");
    await user.type(screen.getByLabelText("Email"), "ana@pag.ar");
    await user.type(screen.getByLabelText("Contraseña"), "Password123!");
    await user.selectOptions(screen.getByLabelText("Provincia (referencia IIBB)"), "AR-S");
    await user.click(screen.getByRole("button", { name: /crear cuenta/i }));

    await waitFor(() => {
      expect(screen.getByText("Dashboard destino")).toBeInTheDocument();
    });

    expect(submittedPayload).toEqual({
      name: "Ana",
      email: "ana@pag.ar",
      password: "Password123!",
      province_code: "AR-S",
    });
  });
});
