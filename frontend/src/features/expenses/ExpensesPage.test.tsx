import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { ExpensesPage } from "@/features/expenses/ExpensesPage";
import { server } from "@/test/server";

const SAMPLE_CATEGORY = {
  id: "11111111-1111-1111-1111-111111111111",
  name: "Alimentación",
  color_token: "category-1",
  icon: "utensils",
  created_at: "2026-12-29T00:00:00Z",
  updated_at: "2026-12-29T00:00:00Z",
};

const SAMPLE_TAG = {
  id: "22222222-2222-2222-2222-222222222222",
  name: "Mensual",
  color_token: "category-5",
  icon: null,
  created_at: "2026-12-29T00:00:00Z",
  updated_at: "2026-12-29T00:00:00Z",
};

const SAMPLE_EXPENSE = {
  id: "33333333-3333-3333-3333-333333333333",
  concept: "Supermercado Día",
  amount: "12500.50",
  currency: "ARS",
  payment_method: "debit",
  category: {
    id: SAMPLE_CATEGORY.id,
    name: SAMPLE_CATEGORY.name,
    color_token: SAMPLE_CATEGORY.color_token,
    icon: SAMPLE_CATEGORY.icon,
    is_deleted: false,
  },
  tags: [
    {
      id: SAMPLE_TAG.id,
      name: SAMPLE_TAG.name,
      color_token: SAMPLE_TAG.color_token,
      icon: null,
    },
  ],
  card_id: null,
  statement_id: null,
  installment_plan_id: null,
  installment_number: null,
  expense_origin: null,
  usd_settlement: null,
  expense_date: "2026-12-10",
  exchange_rate: null,
  quote_kind: null,
  rate_side: null,
  rate_source: null,
  rate_date: null,
  is_manual_rate: false,
  base_amount_ars: "12500.50",
  charges_ars: "0.00",
  total_ars: "12500.50",
  charges: [],
  status: "confirmed",
  notes: null,
  created_at: "2026-12-10T12:00:00Z",
  updated_at: "2026-12-10T12:00:00Z",
};

function renderExpenses() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ExpensesPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("ExpensesPage", () => {
  it("lists expenses formatted in es-AR and triggers preview + create with CSRF header", async () => {
    document.cookie = "csrf_token=exp-csrf-token; path=/";
    let capturedCreateCsrf: string | null = null;
    let capturedCreateBody: Record<string, unknown> | null = null;

    server.use(
      http.get("*/api/v1/categories", () => HttpResponse.json([SAMPLE_CATEGORY])),
      http.get("*/api/v1/tags", () => HttpResponse.json([SAMPLE_TAG])),
      http.get("*/api/v1/expense-templates", () => HttpResponse.json([])),
      http.get("*/api/v1/expenses", () =>
        HttpResponse.json({
          items: [SAMPLE_EXPENSE],
          page: 1,
          page_size: 10,
          total: 1,
          total_pages: 1,
        }),
      ),
      http.post("*/api/v1/expenses/preview", () =>
        HttpResponse.json({
          amount: "5000.00",
          currency: "ARS",
          exchange_rate: null,
          quote_kind: null,
          rate_side: null,
          rate_source: null,
          rate_date: null,
          is_fallback_date: false,
          is_manual_rate: false,
          base_amount_ars: "5000.00",
          charges: [],
          charges_ars: "0.00",
          total_ars: "5000.00",
          real_cashflow: {
            capital_amount: "5000.00",
            capital_currency: "ARS",
            taxes_ars: "0.00",
          },
        }),
      ),
      http.post("*/api/v1/expenses", async ({ request }) => {
        capturedCreateCsrf = request.headers.get("X-CSRF-Token");
        capturedCreateBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(
          { ...SAMPLE_EXPENSE, id: "44444444-4444-4444-4444-444444444444", concept: "Panadería", amount: "5000.00", base_amount_ars: "5000.00", total_ars: "5000.00" },
          { status: 201 },
        );
      }),
    );

    const user = userEvent.setup();
    renderExpenses();

    expect(await screen.findByText("Supermercado Día")).toBeInTheDocument();
    expect(screen.getByText("$ 12.500,50")).toBeInTheDocument();
    expect(screen.getByText("10/12/2026")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /nuevo gasto/i }));
    await user.type(screen.getByLabelText("Concepto"), "Panadería");
    await user.type(screen.getByLabelText("Monto (ARS)"), "5000.00");
    await user.click(screen.getByRole("button", { name: /vista previa/i }));

    expect(await screen.findByText("Total $ 5.000,00")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /guardar gasto/i }));

    await waitFor(() => {
      expect(capturedCreateCsrf).toBe("exp-csrf-token");
      expect(capturedCreateBody).toMatchObject({
        concept: "Panadería",
        amount: "5000.00",
        currency: "ARS",
      });
    });
  });

  it("applies a template to prefill the new expense form", async () => {
    const template = {
      id: "55555555-5555-5555-5555-555555555555",
      name: "Café oficina",
      concept: "Café espresso",
      amount: "3500.00",
      currency: "ARS",
      category_id: SAMPLE_CATEGORY.id,
      card_id: null,
      payment_method: "cash",
      expense_origin: null,
      usd_settlement: null,
      tag_ids: [],
      notes: null,
      created_at: "2026-12-29T00:00:00Z",
      updated_at: "2026-12-29T00:00:00Z",
    };

    server.use(
      http.get("*/api/v1/categories", () => HttpResponse.json([SAMPLE_CATEGORY])),
      http.get("*/api/v1/tags", () => HttpResponse.json([])),
      http.get("*/api/v1/expense-templates", () => HttpResponse.json([template])),
      http.get("*/api/v1/expenses", () =>
        HttpResponse.json({ items: [], page: 1, page_size: 10, total: 0, total_pages: 0 }),
      ),
    );

    const user = userEvent.setup();
    renderExpenses();

    await user.click(await screen.findByRole("button", { name: /plantillas/i }));
    await user.click(await screen.findByRole("button", { name: /^usar$/i }));

    expect(await screen.findByLabelText("Concepto")).toHaveValue("Café espresso");
    expect(screen.getByLabelText("Monto (ARS)")).toHaveValue("3500.00");
  });
});
