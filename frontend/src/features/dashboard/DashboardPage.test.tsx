import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { DashboardPage } from "@/features/dashboard/DashboardPage";
import { server } from "@/test/server";

function renderDashboard() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("DashboardPage", () => {
  it("renders KPIs and switches between Devengado and Caja views", async () => {
    server.use(
      http.get("*/api/v1/dashboard/summary", ({ request }) => {
        const url = new URL(request.url);
        const mode = url.searchParams.get("view_mode") ?? "accrual";
        return HttpResponse.json({
          period: { year: 2026, month: 12, view_mode: mode },
          totals: {
            total_equivalent_ars: mode === "accrual" ? "173000.00" : "50000.00",
            ars_only_expenses_ars: "50000.00",
            usd_capital_usd: mode === "accrual" ? "100.00" : "0.00",
            usd_taxes_ars: mode === "accrual" ? "23000.00" : "0.00",
            usd_equivalent_ars: mode === "accrual" ? "123000.00" : "0.00",
            expense_count: mode === "accrual" ? 2 : 1,
          },
          previous_period_comparison: {
            previous_total_equivalent_ars: "100000.00",
            delta_ars: mode === "accrual" ? "73000.00" : "-50000.00",
            delta_percentage: mode === "accrual" ? "73.00" : "-50.00",
          },
          by_category: [],
          daily_evolution: [],
          monthly_evolution: [],
          recent_expenses: [],
        });
      }),
    );

    const user = userEvent.setup();
    renderDashboard();

    expect(await screen.findByText("$ 173.000,00")).toBeInTheDocument();
    expect(screen.getByText("USD 100,00")).toBeInTheDocument();
    expect(screen.getByText(/73,00% vs\. mes anterior/i)).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Caja" }));

    expect((await screen.findAllByText("$ 50.000,00")).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("USD 0,00")).toBeInTheDocument();
  });

  it("keeps the previous figures on screen, unusable, while the other view loads", async () => {
    let answerCash = () => {};
    const cashAnswered = new Promise<void>((resolve) => {
      answerCash = resolve;
    });
    server.use(
      http.get("*/api/v1/dashboard/summary", async ({ request }) => {
        const mode = new URL(request.url).searchParams.get("view_mode") ?? "accrual";
        if (mode === "cash") await cashAnswered;
        return HttpResponse.json({
          period: { year: 2026, month: 12, view_mode: mode },
          totals: {
            total_equivalent_ars: mode === "cash" ? "90000.00" : "153000.00",
            ars_only_expenses_ars: "0.00",
            usd_capital_usd: "0.00",
            usd_taxes_ars: "0.00",
            usd_equivalent_ars: "0.00",
            expense_count: 0,
          },
          previous_period_comparison: {
            previous_total_equivalent_ars: "0.00",
            delta_ars: "0.00",
            delta_percentage: null,
          },
          by_category: [],
          daily_evolution: [],
          monthly_evolution: [],
          recent_expenses: [],
        });
      }),
    );
    const user = userEvent.setup();
    renderDashboard();

    const total = await screen.findByText("$ 153.000,00");
    const region = total.closest("[aria-busy]");
    expect(region).toHaveAttribute("aria-busy", "false");

    await user.click(screen.getByRole("tab", { name: "Caja" }));
    expect(screen.getByText("Actualizando resumen...")).toBeInTheDocument();
    expect(total).toBeInTheDocument();
    expect(region).toHaveAttribute("inert");
    answerCash();

    await waitFor(() => expect(total).toHaveTextContent("$ 90.000,00"));
    expect(region).not.toHaveAttribute("inert");
  });

  describe("what is left this month", () => {
    const REMAINING = {
      income_ars: "1000000.00",
      paid_without_card_ars: "90000.00",
      card_statements_ars: "50000.00",
      pending_recurring_ars: "208000.00",
      remaining_ars: "652000.00",
      recurring_without_rate_count: 0,
    };

    function answerWith(monthRemaining: typeof REMAINING | null) {
      server.use(
        http.get("*/api/v1/dashboard/summary", () =>
          HttpResponse.json({
            period: { year: 2027, month: 1, view_mode: "accrual" },
            totals: {
              total_equivalent_ars: "90000.00",
              ars_only_expenses_ars: "90000.00",
              usd_capital_usd: "0.00",
              usd_taxes_ars: "0.00",
              usd_equivalent_ars: "0.00",
              expense_count: 1,
            },
            previous_period_comparison: {
              previous_total_equivalent_ars: "0.00",
              delta_ars: "0.00",
              delta_percentage: null,
              until_day: null,
            },
            by_category: [],
            daily_evolution: [],
            monthly_evolution: [],
            recent_expenses: [],
            month_remaining: monthRemaining,
          }),
        ),
      );
      renderDashboard();
      return screen.findByText("Movimientos del período");
    }

    it("shows the result and what it is made of", async () => {
      await answerWith({ ...REMAINING, recurring_without_rate_count: 2 });
      expect(screen.getByText("Te queda este mes")).toBeInTheDocument();
      expect(screen.getByText("$ 652.000,00")).toBeInTheDocument();
      expect(screen.getByText("Resúmenes que vencen").nextSibling).toHaveTextContent(
        "$ 50.000,00",
      );
      expect(screen.getByText(/No incluye 2 recurrentes en dólares/)).toBeInTheDocument();
    });

    it("asks for the income before showing a result", async () => {
      await answerWith({ ...REMAINING, income_ars: "0.00", remaining_ars: "-348000.00" });
      expect(screen.getByRole("link", { name: "Cargar ingresos" })).toBeInTheDocument();
      expect(screen.queryByText(/348\.000/)).not.toBeInTheDocument();
    });

    it("is not shown for other months", async () => {
      await answerWith(null);
      expect(screen.queryByText("Te queda este mes")).not.toBeInTheDocument();
    });
  });

  it("renders empty state CTA when no expenses exist", async () => {
    server.use(
      http.get("*/api/v1/dashboard/summary", () =>
        HttpResponse.json({
          period: { year: 2026, month: 12, view_mode: "accrual" },
          totals: {
            total_equivalent_ars: "0.00",
            ars_only_expenses_ars: "0.00",
            usd_capital_usd: "0.00",
            usd_taxes_ars: "0.00",
            usd_equivalent_ars: "0.00",
            expense_count: 0,
          },
          previous_period_comparison: {
            previous_total_equivalent_ars: "0.00",
            delta_ars: "0.00",
            delta_percentage: null,
          },
          by_category: [],
          daily_evolution: [],
          monthly_evolution: [],
          recent_expenses: [],
        }),
      ),
    );

    renderDashboard();

    expect(
      await screen.findByText("No hay gastos registrados en este período"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /registrar mi primer gasto/i }),
    ).toBeInTheDocument();
  });

  it("says which days it compares and links each recent expense", async () => {
    const expense = {
      id: "33333333-3333-3333-3333-333333333333",
      concept: "Farmacia",
      entry_type: "expense",
      expense_date: "2026-12-10",
      total_ars: "1200.00",
      category: null,
      status: "confirmed",
    };
    server.use(
      http.get("*/api/v1/dashboard/summary", () =>
        HttpResponse.json({
          period: { year: 2026, month: 12, view_mode: "accrual" },
          totals: {
            total_equivalent_ars: "1200.00",
            ars_only_expenses_ars: "1200.00",
            usd_capital_usd: "0.00",
            usd_taxes_ars: "0.00",
            usd_equivalent_ars: "0.00",
            expense_count: 1,
          },
          previous_period_comparison: {
            previous_total_equivalent_ars: "1000.00",
            delta_ars: "200.00",
            delta_percentage: "20.00",
            until_day: 15,
          },
          by_category: [],
          daily_evolution: [],
          monthly_evolution: [],
          recent_expenses: [expense],
        }),
      ),
    );

    renderDashboard();
    fireEvent.change(screen.getByLabelText("Seleccionar período"), {
      target: { value: "2026-12" },
    });

    expect(
      await screen.findByText("20,00% vs. mes anterior (del 1 al 15)"),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Farmacia/ })).toHaveAttribute(
      "href",
      `/expenses?month=2026-12&view=accrual&expense=${expense.id}`,
    );
    expect(screen.getByRole("link", { name: "Ver todos" })).toHaveAttribute(
      "href",
      "/expenses?month=2026-12&view=accrual",
    );
  });

  it("explains each view in plain words", async () => {
    const user = userEvent.setup();
    renderDashboard();
    expect(screen.getByText(/cada gasto cuenta en el mes en que lo hiciste/i)).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Caja" }));
    expect(screen.getByText(/cuenta en el mes en que vence el resumen/i)).toBeInTheDocument();
  });

  it("renders monthly balance and budget alerts when present", async () => {
    server.use(
      http.get("*/api/v1/dashboard/summary", () =>
        HttpResponse.json({
          period: { year: 2026, month: 12, view_mode: "accrual" },
          totals: {
            total_equivalent_ars: "105000.00",
            ars_only_expenses_ars: "105000.00",
            usd_capital_usd: "0.00",
            usd_taxes_ars: "0.00",
            usd_equivalent_ars: "0.00",
            expense_count: 1,
          },
          previous_period_comparison: {
            previous_total_equivalent_ars: "0.00",
            delta_ars: "105000.00",
            delta_percentage: null,
          },
          by_category: [],
          daily_evolution: [],
          monthly_evolution: [],
          recent_expenses: [],
          balance: {
            total_income_ars: "500000.00",
            total_expenses_ars: "105000.00",
            net_balance_ars: "395000.00",
            savings_rate_pct: "79.00",
            income_count: 1,
          },
          budget_alerts: [
            {
              id: "b-alert",
              category_id: null,
              category: null,
              period_year: 2026,
              period_month: 12,
              limit_ars: "100000.00",
              alert_threshold_pct: "80.00",
              spent_ars: "105000.00",
              remaining_ars: "-5000.00",
              spent_pct: "105.00",
              status: "exceeded",
              notes: null,
              created_at: "2026-12-01T00:00:00Z",
              updated_at: "2026-12-01T00:00:00Z",
            },
          ],
        }),
      ),
    );

    renderDashboard();

    expect(await screen.findByText("Balance mensual")).toBeInTheDocument();
    expect(screen.getByText("$ 500.000,00")).toBeInTheDocument();
    expect(screen.getByText("$ 395.000,00")).toBeInTheDocument();
    expect(screen.getByText("79,00%")).toBeInTheDocument();
    expect(screen.getByText("Alertas de presupuesto")).toBeInTheDocument();
    expect(screen.getByText("Excedido (105,00%)")).toBeInTheDocument();
  });

  it("renders upcoming due dates card when alerts exist", async () => {
    server.use(
      http.get("*/api/v1/dashboard/summary", () =>
        HttpResponse.json({
          period: { year: 2026, month: 12, view_mode: "accrual" },
          totals: {
            total_equivalent_ars: "0.00",
            ars_only_expenses_ars: "0.00",
            usd_capital_usd: "0.00",
            usd_taxes_ars: "0.00",
            usd_equivalent_ars: "0.00",
            expense_count: 0,
          },
          previous_period_comparison: {
            previous_total_equivalent_ars: "0.00",
            delta_ars: "0.00",
            delta_percentage: null,
          },
          by_category: [],
          daily_evolution: [],
          monthly_evolution: [],
          recent_expenses: [],
          upcoming_due_dates: [
            {
              id: "subscription:s1:2026-12-30",
              source_type: "subscription",
              entity_id: "s1",
              title: "Netflix",
              due_date: "2026-12-30",
              amount: "15.00",
              currency: "USD",
              due_status: "due_today",
              days_until_due: 0,
              remind_days_before: 3,
              auto_create: false,
              can_action: true,
              category: null,
              card_id: null,
              card_name: null,
              notes: null,
            },
          ],
          due_alerts_count: 1,
        }),
      ),
    );

    renderDashboard();

    expect(await screen.findByText("Próximos vencimientos")).toBeInTheDocument();
    expect(screen.getByText("Netflix")).toBeInTheDocument();
    expect(screen.getByText("Vence hoy")).toBeInTheDocument();
    expect(screen.getByText("USD 15,00")).toBeInTheDocument();
    expect(screen.getByText("30/12/2026")).toBeInTheDocument();
  });
});
