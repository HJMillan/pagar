import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { IncomesPage } from "@/features/incomes/IncomesPage";
import { server } from "@/test/server";

function renderIncomes() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <IncomesPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("IncomesPage", () => {
  it("renders balance KPIs, previews USD income without taxes, and submits with CSRF", async () => {
    let capturedCsrf: string | null = null;
    let capturedPayload: Record<string, unknown> | null = null;

    server.use(
      http.get("*/api/v1/incomes/balance", () =>
        HttpResponse.json({
          period_year: 2026,
          period_month: 12,
          view_mode: "accrual",
          total_income_ars: "1000000.00",
          ars_income_ars: "600000.00",
          usd_income_usd: "400.00",
          usd_income_ars: "400000.00",
          income_count: 2,
          total_expenses_ars: "250000.00",
          net_balance_ars: "750000.00",
          savings_rate_pct: "75.00",
        }),
      ),
      http.get("*/api/v1/incomes", () =>
        HttpResponse.json({
          items: [
            {
              id: "inc-1",
              concept: "Sueldo diciembre",
              source_type: "salary",
              amount: "600000.00",
              currency: "ARS",
              income_date: "2026-12-01",
              exchange_rate: null,
              quote_kind: null,
              rate_side: null,
              rate_source: null,
              rate_date: null,
              is_manual_rate: false,
              amount_ars: "600000.00",
              notes: null,
              created_at: "2026-12-01T12:00:00Z",
              updated_at: "2026-12-01T12:00:00Z",
            },
          ],
          page: 1,
          page_size: 20,
          total: 1,
          total_pages: 1,
        }),
      ),
      http.post("*/api/v1/incomes/preview", () =>
        HttpResponse.json({
          amount: "500.00",
          currency: "USD",
          exchange_rate: "1000.0000",
          quote_kind: "billete",
          rate_side: "buy",
          rate_source: "bna_scraper",
          rate_date: "2026-12-01",
          is_fallback_date: true,
          is_manual_rate: false,
          amount_ars: "500000.00",
        }),
      ),
      http.post("*/api/v1/incomes", async ({ request }) => {
        capturedCsrf = request.headers.get("X-CSRF-Token");
        capturedPayload = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(
          {
            id: "inc-2",
            concept: "Freelance USD",
            source_type: "freelance",
            amount: "500.00",
            currency: "USD",
            income_date: "2026-12-05",
            exchange_rate: "1000.0000",
            quote_kind: "billete",
            rate_side: "buy",
            rate_source: "bna_scraper",
            rate_date: "2026-12-01",
            is_manual_rate: false,
            amount_ars: "500000.00",
            notes: null,
            created_at: "2026-12-05T12:00:00Z",
            updated_at: "2026-12-05T12:00:00Z",
          },
          { status: 201 },
        );
      }),
    );

    document.cookie = "csrf_token=csrf-income-test; path=/";
    const user = userEvent.setup();
    renderIncomes();

    expect(await screen.findByText("$ 1.000.000,00")).toBeInTheDocument();
    expect(screen.getByText("$ 750.000,00")).toBeInTheDocument();
    expect(screen.getByText("75,00%")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /nuevo ingreso/i }));
    await user.type(screen.getByLabelText("Concepto"), "Freelance USD");
    await user.selectOptions(screen.getByLabelText("Tipo"), "freelance");
    await user.selectOptions(screen.getByLabelText("Moneda"), "USD");
    await user.type(screen.getByLabelText("Monto"), "500");

    await user.click(screen.getByRole("button", { name: /calcular vista previa/i }));
    expect(
      await screen.findByText("Vista previa sin impuestos: $ 500.000,00"),
    ).toBeInTheDocument();
    expect(screen.getByText(/Última hábil/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /registrar ingreso/i }));
    await waitFor(() => {
      expect(capturedCsrf).toBe("csrf-income-test");
      expect(capturedPayload).toMatchObject({
        concept: "Freelance USD",
        source_type: "freelance",
        currency: "USD",
        amount: "500",
      });
    });
  });
});
