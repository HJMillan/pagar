import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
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
    expect(screen.getByText(/73\.00% vs\. mes anterior/i)).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Caja" }));

    expect((await screen.findAllByText("$ 50.000,00")).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("USD 0,00")).toBeInTheDocument();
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
      screen.getByRole("button", { name: /registrar mi primer gasto/i }),
    ).toBeInTheDocument();
  });
});
