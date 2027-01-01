import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import type { ComponentType } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";

import { BudgetsPage } from "@/features/budgets/BudgetsPage";
import { DashboardPage } from "@/features/dashboard/DashboardPage";
import { IncomesPage } from "@/features/incomes/IncomesPage";
import { StatisticsPage } from "@/features/statistics/StatisticsPage";
import { server } from "@/test/server";

const SCREENS: [string, ComponentType, string][] = [
  ["Dashboard", DashboardPage, "dashboard/summary"],
  ["Presupuestos", BudgetsPage, "budgets"],
  ["Ingresos", IncomesPage, "incomes/balance"],
  ["Estadísticas", StatisticsPage, "statistics"],
];

let askedModes: (string | null)[];

function renderScreen(Screen: ComponentType, path: string) {
  askedModes = [];
  server.use(
    http.get(`*/api/v1/${path}`, ({ request }) => {
      askedModes.push(new URL(request.url).searchParams.get("view_mode"));
      return HttpResponse.json({ error: { message: "fin" } }, { status: 400 });
    }),
  );
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <Screen />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("default view mode", () => {
  beforeEach(() => {
    server.use(
      http.get("*/api/v1/settings", () =>
        HttpResponse.json({ default_dashboard_view: "cash", default_currency: "ARS" }),
      ),
      http.get("*/api/v1/*", () => HttpResponse.json([])),
    );
  });

  it.each(SCREENS)("%s asks only for the view chosen in settings", async (_name, Screen, path) => {
    renderScreen(Screen, path);
    await waitFor(() => expect(askedModes).toContain("cash"));
    expect(askedModes).toEqual(["cash"]);
    expect(screen.getByRole("tab", { name: "Caja" })).toHaveAttribute("aria-selected", "true");
  });

  it("shows the accrual view when settings cannot be loaded", async () => {
    server.use(http.get("*/api/v1/settings", () => new HttpResponse(null, { status: 500 })));
    renderScreen(DashboardPage, "dashboard/summary");
    await waitFor(() => expect(askedModes).toEqual(["accrual"]));
  });
});
