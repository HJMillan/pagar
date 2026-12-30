import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { BudgetsPage } from "@/features/budgets/BudgetsPage";
import { server } from "@/test/server";

function renderBudgets() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <BudgetsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("BudgetsPage", () => {
  it("renders progress & alerts, switches Devengado/Caja, and creates budget with CSRF", async () => {
    let capturedCsrf: string | null = null;
    let capturedBody: Record<string, unknown> | null = null;
    let copyCalled = false;

    server.use(
      http.get("*/api/v1/categories", () =>
        HttpResponse.json([
          {
            id: "cat-food",
            name: "Alimentación",
            color_token: "category-1",
            icon: "utensils",
            created_at: "2026-12-01T00:00:00Z",
            updated_at: "2026-12-01T00:00:00Z",
          },
        ]),
      ),
      http.get("*/api/v1/budgets", ({ request }) => {
        const url = new URL(request.url);
        const mode = url.searchParams.get("view_mode") ?? "accrual";
        return HttpResponse.json({
          period_year: 2026,
          period_month: 12,
          view_mode: mode,
          general_budget: {
            id: "b-gen",
            category_id: null,
            category: null,
            period_year: 2026,
            period_month: 12,
            limit_ars: "100000.00",
            alert_threshold_pct: "80.00",
            spent_ars: mode === "accrual" ? "105000.00" : "45000.00",
            remaining_ars: mode === "accrual" ? "-5000.00" : "55000.00",
            spent_pct: mode === "accrual" ? "105.00" : "45.00",
            status: mode === "accrual" ? "exceeded" : "ok",
            notes: null,
            created_at: "2026-12-01T00:00:00Z",
            updated_at: "2026-12-01T00:00:00Z",
          },
          category_budgets: [],
          alerts_count: mode === "accrual" ? 1 : 0,
        });
      }),
      http.post("*/api/v1/budgets", async ({ request }) => {
        capturedCsrf = request.headers.get("X-CSRF-Token");
        capturedBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(
          {
            id: "b-cat",
            category_id: "cat-food",
            category: {
              id: "cat-food",
              name: "Alimentación",
              color_token: "category-1",
              icon: "utensils",
              is_deleted: false,
            },
            period_year: 2026,
            period_month: 12,
            limit_ars: "50000.00",
            alert_threshold_pct: "85.00",
            spent_ars: "0.00",
            remaining_ars: "50000.00",
            spent_pct: "0.00",
            status: "ok",
            notes: null,
            created_at: "2026-12-01T00:00:00Z",
            updated_at: "2026-12-01T00:00:00Z",
          },
          { status: 201 },
        );
      }),
      http.post("*/api/v1/budgets/copy-previous", () => {
        copyCalled = true;
        return HttpResponse.json({ copied_count: 2, skipped_count: 1 });
      }),
    );

    document.cookie = "csrf_token=csrf-budget-test; path=/";
    const user = userEvent.setup();
    renderBudgets();

    expect(await screen.findByText("Presupuesto general")).toBeInTheDocument();
    expect(screen.getByText("Excedido")).toBeInTheDocument();

    // Switch to Caja
    await user.click(screen.getByRole("tab", { name: "Caja" }));
    expect(await screen.findByText("En regla")).toBeInTheDocument();

    // Copy previous month
    await user.click(screen.getByRole("button", { name: /copiar mes anterior/i }));
    await waitFor(() => expect(copyCalled).toBe(true));

    // Create category budget
    await user.click(screen.getByRole("button", { name: /nuevo presupuesto/i }));
    await user.selectOptions(screen.getByLabelText("Alcance / Categoría"), "cat-food");
    await user.type(screen.getByLabelText("Límite mensual (ARS)"), "50000");
    await user.clear(screen.getByLabelText("Alerta al (%)"));
    await user.type(screen.getByLabelText("Alerta al (%)"), "85");
    await user.click(screen.getByRole("button", { name: /crear presupuesto/i }));

    await waitFor(() => {
      expect(capturedCsrf).toBe("csrf-budget-test");
      expect(capturedBody).toMatchObject({
        category_id: "cat-food",
        limit_ars: "50000",
        alert_threshold_pct: "85",
      });
    });
  });
});
