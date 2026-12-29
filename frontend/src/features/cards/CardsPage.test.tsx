import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { Toaster } from "@/components/ui/toast";
import { CardsPage } from "@/features/cards/CardsPage";
import { server } from "@/test/server";

const SAMPLE_CARD = {
  id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
  name: "Visa Galicia",
  closing_day: 24,
  due_day: 5,
  color_token: "card-neutral",
  created_at: "2026-12-29T00:00:00Z",
  updated_at: "2026-12-29T00:00:00Z",
};

const SAMPLE_CARD_SUMMARY = {
  id: SAMPLE_CARD.id,
  name: SAMPLE_CARD.name,
  closing_day: SAMPLE_CARD.closing_day,
  due_day: SAMPLE_CARD.due_day,
  color_token: SAMPLE_CARD.color_token,
  is_deleted: false,
};

function renderCardsPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <CardsPage />
        <Toaster />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("CardsPage", () => {
  it("creates a card with CSRF header", async () => {
    document.cookie = "csrf_token=cards-csrf-token; path=/";
    let capturedBody: Record<string, unknown> | null = null;

    server.use(
      http.get("*/api/v1/cards", () => HttpResponse.json([])),
      http.post("*/api/v1/cards", async ({ request }) => {
        capturedBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(SAMPLE_CARD, { status: 201 });
      }),
    );

    const user = userEvent.setup();
    renderCardsPage();

    await user.type(screen.getByLabelText("Nombre"), "Visa Galicia");
    await user.click(screen.getByRole("button", { name: /agregar tarjeta/i }));

    await waitFor(() => {
      expect(capturedBody).toMatchObject({
        name: "Visa Galicia",
        closing_day: 24,
        due_day: 5,
      });
    });
    expect(await screen.findByText(/Visa Galicia.*agregada/i)).toBeInTheDocument();
  });

  it("confirms a USD statement and toggles mark-paid / reopen", async () => {
    document.cookie = "csrf_token=stmt-csrf-token; path=/";
    const stmtId = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
    let currentStatus: "open" | "closed" | "paid" = "open";
    let confirmedRate: string | null = null;

    server.use(
      http.get("*/api/v1/cards", () => HttpResponse.json([SAMPLE_CARD])),
      http.get("*/api/v1/card-statements", () =>
        HttpResponse.json([
          {
            id: stmtId,
            card: SAMPLE_CARD_SUMMARY,
            statement_year: 2026,
            statement_month: 12,
            closing_date: "2026-12-24",
            due_date: "2027-01-05",
            official_exchange_rate: confirmedRate,
            status: currentStatus,
            total_ars: confirmedRate ? "160650.00" : "153000.00",
            total_usd_capital: "100.00",
            pending_usd_count: currentStatus === "open" ? 1 : 0,
            expense_count: 1,
            confirmed_at: currentStatus === "open" ? null : "2026-12-29T12:00:00Z",
            paid_at: currentStatus === "paid" ? "2026-12-29T12:05:00Z" : null,
            created_at: "2026-12-29T00:00:00Z",
            updated_at: "2026-12-29T00:00:00Z",
          },
        ]),
      ),
      http.post(`*/api/v1/card-statements/${stmtId}/confirm`, async ({ request }) => {
        const body = (await request.json()) as { official_exchange_rate: string };
        confirmedRate = body.official_exchange_rate;
        currentStatus = "closed";
        return HttpResponse.json({
          id: stmtId,
          card: SAMPLE_CARD_SUMMARY,
          statement_year: 2026,
          statement_month: 12,
          closing_date: "2026-12-24",
          due_date: "2027-01-05",
          official_exchange_rate: confirmedRate,
          status: currentStatus,
          total_ars: "160650.00",
          total_usd_capital: "100.00",
          pending_usd_count: 0,
          expense_count: 1,
          confirmed_at: "2026-12-29T12:00:00Z",
          paid_at: null,
          created_at: "2026-12-29T00:00:00Z",
          updated_at: "2026-12-29T12:00:00Z",
          expenses: [],
        });
      }),
      http.post(`*/api/v1/card-statements/${stmtId}/mark-paid`, () => {
        currentStatus = "paid";
        return HttpResponse.json({
          id: stmtId,
          card: SAMPLE_CARD_SUMMARY,
          statement_year: 2026,
          statement_month: 12,
          closing_date: "2026-12-24",
          due_date: "2027-01-05",
          official_exchange_rate: confirmedRate,
          status: currentStatus,
          total_ars: "160650.00",
          total_usd_capital: "100.00",
          pending_usd_count: 0,
          expense_count: 1,
          confirmed_at: "2026-12-29T12:00:00Z",
          paid_at: "2026-12-29T12:05:00Z",
          created_at: "2026-12-29T00:00:00Z",
          updated_at: "2026-12-29T12:05:00Z",
          expenses: [],
        });
      }),
    );

    const user = userEvent.setup();
    renderCardsPage();

    await user.click(screen.getByRole("tab", { name: "Resúmenes" }));
    expect(await screen.findByText("Visa Galicia · 12/2026")).toBeInTheDocument();

    await user.type(screen.getByLabelText(/Cotización oficial resumen/i), "1050.0000");
    await user.click(screen.getByRole("button", { name: /confirmar cotización usd/i }));
    expect(await screen.findByText("Resumen 12/2026 confirmado.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /marcar pagado/i }));
    expect(await screen.findByText("Resumen 12/2026 marcado como pagado.")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /reabrir/i })).toBeInTheDocument();
  });

  it("creates an in-progress 5/12 installment plan", async () => {
    document.cookie = "csrf_token=plan-csrf-token; path=/";
    let capturedPlanBody: Record<string, unknown> | null = null;

    server.use(
      http.get("*/api/v1/cards", () => HttpResponse.json([SAMPLE_CARD])),
      http.get("*/api/v1/installment-plans", () => HttpResponse.json([])),
      http.get("*/api/v1/installment-plans/commitments", () => HttpResponse.json([])),
      http.post("*/api/v1/installment-plans", async ({ request }) => {
        capturedPlanBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(
          {
            id: "cccccccc-cccc-cccc-cccc-cccccccccccc",
            card: SAMPLE_CARD_SUMMARY,
            category: null,
            concept: "Notebook",
            purchase_date: "2026-12-10",
            currency: "ARS",
            input_mode: "total",
            total_amount: "1200000.00",
            installment_amount: "100000.00",
            total_installments: 12,
            starting_installment: 5,
            first_statement_year: 2026,
            first_statement_month: 12,
            expense_origin: null,
            usd_settlement: null,
            status: "active",
            paid_count: 0,
            pending_count: 8,
            cancelled_count: 0,
            remaining_amount: "800000.00",
            remaining_ars_equivalent: "800000.00",
            notes: null,
            created_at: "2026-12-29T00:00:00Z",
            updated_at: "2026-12-29T00:00:00Z",
            installments: [],
          },
          { status: 201 },
        );
      }),
    );

    const user = userEvent.setup();
    renderCardsPage();

    await user.click(screen.getByRole("tab", { name: "Cuotas y compromisos" }));
    await user.type(await screen.findByLabelText("Concepto"), "Notebook");
    await user.type(screen.getByLabelText(/Total \(ARS\)/i), "1200000.00");
    await user.clear(screen.getByLabelText("Cuota inicial"));
    await user.type(screen.getByLabelText("Cuota inicial"), "5");
    await user.click(screen.getByRole("button", { name: /crear plan de cuotas/i }));

    await waitFor(() => {
      expect(capturedPlanBody).toMatchObject({
        card_id: SAMPLE_CARD.id,
        concept: "Notebook",
        total_installments: 12,
        starting_installment: 5,
      });
    });
  });
});
