import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { ExchangeRatesPage } from "@/features/exchange-rates/ExchangeRatesPage";
import { server } from "@/test/server";

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ExchangeRatesPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("ExchangeRatesPage", () => {
  it("shows fallback badge and hides manual form for regular users", async () => {
    server.use(
      http.get("*/api/v1/auth/me", () =>
        HttpResponse.json({
          id: "00000000-0000-0000-0000-000000000002",
          name: "User",
          email: "user@pag.ar",
          role: "user",
          created_at: "2026-12-29T00:00:00Z",
        }),
      ),
      http.get("*/api/v1/exchange-rates/latest", ({ request }) => {
        const url = new URL(request.url);
        const kind = url.searchParams.get("quote_kind") ?? "billete";
        if (kind === "divisa") {
          return HttpResponse.json({ error: { code: "RATE_NOT_AVAILABLE" } }, { status: 404 });
        }
        return HttpResponse.json({
          id: "11111111-1111-1111-1111-111111111111",
          source: "bna_scraper",
          quote_kind: "billete",
          rate_side: "sell",
          buy: "980.0000",
          sell: "1000.0000",
          selected_rate: "1000.0000",
          requested_date: "2026-12-28",
          rate_date: "2026-12-26",
          is_fallback_date: true,
          fetched_at: "2026-12-26T20:00:00Z",
        });
      }),
      http.get("*/api/v1/exchange-rates", () =>
        HttpResponse.json({
          items: [
            {
              id: "11111111-1111-1111-1111-111111111111",
              source: "bna_scraper",
              quote_kind: "billete",
              buy: "980.0000",
              sell: "1000.0000",
              rate_date: "2026-12-26",
              fetched_at: "2026-12-26T20:00:00Z",
            },
          ],
          page: 1,
          page_size: 10,
          total: 1,
          total_pages: 1,
        }),
      ),
    );

    renderPage();

    expect(await screen.findByText("Última hábil")).toBeInTheDocument();
    expect(screen.getAllByText("$ 1.000,00").length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText("Carga manual de cotización oficial")).not.toBeInTheDocument();

    // Wider than a phone: the keyboard has to be able to reach it to scroll it
    const history = await screen.findByRole("region", { name: "Historial de cotizaciones" });
    expect(within(history).getByRole("table")).toBeInTheDocument();
    expect(history).toHaveAttribute("tabindex", "0");
  });

  it("shows manual rate form for admin and submits with X-CSRF-Token", async () => {
    document.cookie = "csrf_token=admin-rate-csrf; path=/";
    let capturedCsrf: string | null = null;
    let capturedBody: Record<string, unknown> | null = null;

    server.use(
      http.get("*/api/v1/auth/me", () =>
        HttpResponse.json({
          id: "00000000-0000-0000-0000-000000000001",
          name: "Admin",
          email: "admin@pag.ar",
          role: "admin",
          created_at: "2026-12-29T00:00:00Z",
        }),
      ),
      http.get("*/api/v1/exchange-rates/latest", () =>
        HttpResponse.json({ error: { code: "RATE_NOT_AVAILABLE" } }, { status: 404 }),
      ),
      http.get("*/api/v1/exchange-rates", () =>
        HttpResponse.json({ items: [], page: 1, page_size: 10, total: 0, total_pages: 0 }),
      ),
      http.post("*/api/v1/exchange-rates", async ({ request }) => {
        capturedCsrf = request.headers.get("X-CSRF-Token");
        capturedBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(
          {
            id: "22222222-2222-2222-2222-222222222222",
            source: "manual_admin",
            quote_kind: "billete",
            buy: "980.0000",
            sell: "1000.0000",
            rate_date: "2026-12-28",
            fetched_at: "2026-12-28T15:00:00Z",
          },
          { status: 201 },
        );
      }),
    );

    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText("Carga manual de cotización oficial")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Compra"), "980.0000");
    await user.type(screen.getByLabelText("Venta"), "1000.0000");
    await user.click(screen.getByRole("button", { name: /guardar cotización/i }));

    await waitFor(() => {
      expect(capturedCsrf).toBe("admin-rate-csrf");
      expect(capturedBody).toMatchObject({
        quote_kind: "billete",
        buy: "980.0000",
        sell: "1000.0000",
      });
    });
  });
});
