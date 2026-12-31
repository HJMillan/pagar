import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Toaster } from "@/components/ui/toast";
import { StatisticsPage } from "@/features/statistics/StatisticsPage";
import { server } from "@/test/server";

function renderStatistics() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <StatisticsPage />
        <Toaster />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("StatisticsPage", () => {
  const createObjectUrlSpy = vi.fn(() => "blob:mock-url");
  const revokeObjectUrlSpy = vi.fn();

  beforeEach(() => {
    Object.defineProperty(URL, "createObjectURL", {
      value: createObjectUrlSpy,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      value: revokeObjectUrlSpy,
      configurable: true,
      writable: true,
    });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    createObjectUrlSpy.mockClear();
    revokeObjectUrlSpy.mockClear();
  });

  it("renders v1.5 statistics metrics and triggers CSV, Excel, and PDF downloads", async () => {
    let csvCalled = false;
    let excelCalled = false;
    let pdfCalled = false;

    server.use(
      http.get("*/api/v1/categories", () => HttpResponse.json([])),
      http.get("*/api/v1/cards", () => HttpResponse.json([])),
      http.get("*/api/v1/statistics", () =>
        HttpResponse.json({
          view_mode: "accrual",
          totals: {
            total_equivalent_ars: "150000.00",
            ars_only_expenses_ars: "150000.00",
            usd_capital_usd: "0.00",
            usd_taxes_ars: "0.00",
            usd_equivalent_ars: "0.00",
            expense_count: 5,
          },
          by_category: [
            {
              category_id: "c1",
              category_name: "Alimentación",
              color_token: "category-1",
              total_ars: "150000.00",
              percentage: "100.00",
              expense_count: 5,
            },
          ],
          top_categories: [
            {
              category_id: "c1",
              category_name: "Alimentación",
              color_token: "category-1",
              total_ars: "150000.00",
              percentage: "100.00",
              expense_count: 5,
            },
          ],
          by_origin: [],
          monthly_evolution: [],
          daily_average_ars: "5000.00",
          active_days: 30,
          year_over_year: {
            current_period_label: "12/2026",
            previous_period_label: "12/2025",
            current_total_ars: "150000.00",
            previous_year_total_ars: "100000.00",
            delta_ars: "50000.00",
            delta_percentage: "50.00",
          },
          unusual_increases: [
            {
              category_id: "c1",
              category_name: "Alimentación",
              color_token: "category-1",
              current_ars: "150000.00",
              baseline_avg_ars: "100000.00",
              delta_ars: "50000.00",
              increase_pct: "50.00",
            },
          ],
        }),
      ),
      http.get("*/api/v1/reports/expenses.csv", () => {
        csvCalled = true;
        return new HttpResponse("\ufefffecha_gasto\n2026-12-01\n", {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": 'attachment; filename="gastos.csv"',
          },
        });
      }),
      http.get("*/api/v1/reports/monthly.xlsx", () => {
        excelCalled = true;
        return new HttpResponse(new Uint8Array([80, 75, 3, 4]), {
          headers: {
            "Content-Type":
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "Content-Disposition": 'attachment; filename="informe.xlsx"',
          },
        });
      }),
      http.get("*/api/v1/reports/monthly.pdf", () => {
        pdfCalled = true;
        return new HttpResponse(new Uint8Array([37, 80, 68, 70]), {
          headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition": 'attachment; filename="informe.pdf"',
          },
        });
      }),
    );

    const user = userEvent.setup();
    renderStatistics();

    expect(await screen.findByText("Promedio diario")).toBeInTheDocument();
    expect(screen.getByText("$ 5.000,00")).toBeInTheDocument();
    expect(screen.getByText("Comparación interanual")).toBeInTheDocument();
    expect(screen.getByText("50,00%")).toBeInTheDocument();
    expect(screen.getByText("Detección de aumentos inusuales")).toBeInTheDocument();
    expect(screen.getByText("+50,00%")).toBeInTheDocument();
    expect(screen.getByText("Top 5 categorías")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /exportar csv filtrado/i }));
    await user.click(screen.getByRole("button", { name: /descargar excel/i }));
    await user.click(screen.getByRole("button", { name: /descargar pdf/i }));

    await waitFor(() => {
      expect(csvCalled).toBe(true);
      expect(excelCalled).toBe(true);
      expect(pdfCalled).toBe(true);
      expect(createObjectUrlSpy).toHaveBeenCalledTimes(3);
    });
  });
});
