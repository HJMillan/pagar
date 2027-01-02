import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { Toaster } from "@/components/ui/toast";
import { SettingsPage } from "@/features/settings/SettingsPage";
import { server } from "@/test/server";

describe("SettingsPage", () => {
  it("loads preferences and sends PATCH with X-CSRF-Token header", async () => {
    document.cookie = "csrf_token=test-csrf-token-123; path=/";
    let capturedCsrf: string | null = null;
    let capturedBody: Record<string, unknown> | null = null;

    server.use(
      http.get("*/api/v1/settings", () =>
        HttpResponse.json({
          user_id: "00000000-0000-0000-0000-000000000001",
          name: "Jesús",
          email: "jesus@pag.ar",
          default_currency: "ARS",
          default_quote_kind: "billete",
          default_rate_side: "sell",
          province_code: "AR-C",
          theme: "dark",
          default_dashboard_view: "accrual",
          updated_at: "2026-12-29T00:00:00Z",
        }),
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
      http.get("*/api/v1/charge-rules", () => HttpResponse.json([])),
      http.patch("*/api/v1/settings", async ({ request }) => {
        capturedCsrf = request.headers.get("X-CSRF-Token");
        capturedBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({
          user_id: "00000000-0000-0000-0000-000000000001",
          name: "Jesús",
          email: "jesus@pag.ar",
          default_currency: "USD",
          default_quote_kind: "billete",
          default_rate_side: "sell",
          province_code: "AR-S",
          theme: "dark",
          default_dashboard_view: "cash",
          updated_at: "2026-12-29T00:05:00Z",
        });
      }),
    );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const user = userEvent.setup();

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <SettingsPage />
          <Toaster />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const currencySelect = await screen.findByLabelText("Moneda por defecto");
    await waitFor(() => {
      expect(screen.getByLabelText("Nombre visible")).toHaveValue("Jesús");
    });

    await user.selectOptions(currencySelect, "USD");
    const taxNotice = /no cambia el porcentaje de Ingresos Brutos/;
    expect(screen.queryByText(taxNotice)).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Provincia (referencia IIBB)"), "AR-S");
    expect(screen.getByText(taxNotice)).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Vista del dashboard"), "cash");
    await user.click(screen.getByRole("button", { name: /guardar cambios/i }));

    expect(await screen.findByText(/^Ajustes guardados\. Revisá/)).toBeInTheDocument();
    expect(capturedCsrf).toBe("test-csrf-token-123");
    expect(capturedBody).toMatchObject({
      default_currency: "USD",
      province_code: "AR-S",
      default_dashboard_view: "cash",
    });

    await user.click(screen.getByRole("button", { name: "Ver reglas" }));
    expect(screen.getByRole("tab", { name: "Reglas fiscales" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("allows creating a category from the Categories tab", async () => {
    document.cookie = "csrf_token=cat-csrf-token; path=/";
    let capturedBody: Record<string, unknown> | null = null;

    server.use(
      http.get("*/api/v1/settings", () =>
        HttpResponse.json({
          user_id: "00000000-0000-0000-0000-000000000001",
          name: "Jesús",
          email: "jesus@pag.ar",
          default_currency: "ARS",
          default_quote_kind: "billete",
          default_rate_side: "sell",
          province_code: "AR-C",
          theme: "dark",
          default_dashboard_view: "accrual",
          updated_at: "2026-12-29T00:00:00Z",
        }),
      ),
      http.get("*/api/v1/charge-rules/provinces", () => HttpResponse.json([])),
      http.get("*/api/v1/categories", () => HttpResponse.json([])),
      http.post("*/api/v1/categories", async ({ request }) => {
        capturedBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(
          {
            id: "11111111-1111-1111-1111-111111111111",
            name: "Mascotas",
            color_token: "category-3",
            icon: "tag",
            created_at: "2026-12-29T00:00:00Z",
            updated_at: "2026-12-29T00:00:00Z",
          },
          { status: 201 },
        );
      }),
    );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const user = userEvent.setup();

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <SettingsPage />
          <Toaster />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await user.click(screen.getByRole("tab", { name: /categorías/i }));
    await user.type(screen.getByLabelText("Nombre"), "Mascotas");
    await user.selectOptions(screen.getByLabelText("Color"), "category-3");
    await user.click(screen.getByRole("button", { name: /agregar categoría/i }));

    await waitFor(() => {
      expect(capturedBody).toMatchObject({
        name: "Mascotas",
        color_token: "category-3",
      });
    });
  });

  it("allows editing a fiscal rule percentage in the Reglas fiscales tab", async () => {
    document.cookie = "csrf_token=rule-csrf-token; path=/";
    let capturedRuleBody: Record<string, unknown> | null = null;
    const ruleId = "77777777-7777-7777-7777-777777777777";

    server.use(
      http.get("*/api/v1/settings", () =>
        HttpResponse.json({
          user_id: "00000000-0000-0000-0000-000000000001",
          name: "Jesús",
          email: "jesus@pag.ar",
          default_currency: "ARS",
          default_quote_kind: "billete",
          default_rate_side: "sell",
          province_code: "AR-C",
          theme: "dark",
          default_dashboard_view: "accrual",
          updated_at: "2026-12-29T00:00:00Z",
        }),
      ),
      http.get("*/api/v1/charge-rules/provinces", () => HttpResponse.json([])),
      http.get("*/api/v1/charge-rules", () =>
        HttpResponse.json([
          {
            id: ruleId,
            code: "IIBB_DIGITAL",
            name: "IIBB Servicios Digitales (AR-C)",
            percentage: "2.00",
            calculation_base: "BASE_AMOUNT",
            applies_to_currency: "USD",
            applies_to_origins: ["foreign_digital_service"],
            applies_to_settlements: ["ars_card", "own_usd"],
            valid_from: null,
            valid_to: null,
            sort_order: 30,
            active: true,
            created_at: "2026-12-29T00:00:00Z",
            updated_at: "2026-12-29T00:00:00Z",
          },
        ]),
      ),
      http.put(`*/api/v1/charge-rules/${ruleId}`, async ({ request }) => {
        capturedRuleBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({
          id: ruleId,
          code: "IIBB_DIGITAL",
          name: "IIBB Servicios Digitales (AR-C)",
          percentage: "5.00",
          calculation_base: "BASE_AMOUNT",
          applies_to_currency: "USD",
          applies_to_origins: ["foreign_digital_service"],
          applies_to_settlements: ["ars_card", "own_usd"],
          valid_from: null,
          valid_to: null,
          sort_order: 30,
          active: true,
          created_at: "2026-12-29T00:00:00Z",
          updated_at: "2026-12-29T00:10:00Z",
        });
      }),
    );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const user = userEvent.setup();

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <SettingsPage />
          <Toaster />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await user.click(screen.getByRole("tab", { name: /reglas fiscales/i }));
    const pctInput = await screen.findByLabelText("Porcentaje IIBB Servicios Digitales (AR-C)");
    await user.clear(pctInput);
    await user.type(pctInput, "5.00");
    await user.click(screen.getByRole("button", { name: "Guardar IIBB Servicios Digitales (AR-C)" }));

    await waitFor(() => {
      expect(capturedRuleBody).toMatchObject({ percentage: "5.00" });
    });
    expect(
      await screen.findByText(/los gastos históricos no se modifican/i),
    ).toBeInTheDocument();
  });
});
