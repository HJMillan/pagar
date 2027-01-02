import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { Toaster } from "@/components/ui/toast";
import { DueDatesPage } from "@/features/due-dates/DueDatesPage";
import { server } from "@/test/server";

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <DueDatesPage />
        <Toaster />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("DueDatesPage", () => {
  it("renders unified calendar, registers recurring expense with adjusted amount, and completes reminder", async () => {
    let generatePayload: Record<string, unknown> | null = null;
    let generateCalls = 0;
    let reminderCompleted = false;

    server.use(
      http.get("*/api/v1/categories", () => HttpResponse.json([])),
      http.get("*/api/v1/cards", () => HttpResponse.json([])),
      http.get("*/api/v1/recurring-expenses", () => HttpResponse.json([])),
      http.get("*/api/v1/reminders", () => HttpResponse.json([])),
      http.get("*/api/v1/due-dates", () =>
        HttpResponse.json({
          year: 2026,
          month: 12,
          overdue_count: 1,
          due_today_count: 0,
          due_soon_count: 1,
          alert_count: 2,
          total_count: 2,
          items: [
            {
              id: "recurring_expense:rec-1:2026-12-28",
              source_type: "recurring_expense",
              entity_id: "rec-1",
              title: "Luz Edesur",
              due_date: "2026-12-28",
              amount: "25000.00",
              currency: "ARS",
              due_status: "overdue",
              days_until_due: -2,
              remind_days_before: 3,
              auto_create: false,
              can_action: true,
              category: null,
              card_id: null,
              card_name: null,
              notes: null,
            },
            {
              id: "reminder:rem-1",
              source_type: "reminder",
              entity_id: "rem-1",
              title: "Pagar patente",
              due_date: "2026-12-31",
              amount: "45000.00",
              currency: "ARS",
              due_status: "due_soon",
              days_until_due: 1,
              remind_days_before: 3,
              auto_create: false,
              can_action: true,
              category: null,
              card_id: null,
              card_name: null,
              notes: null,
            },
          ],
        }),
      ),
      http.post("*/api/v1/recurring-expenses/rec-1/generate", async ({ request }) => {
        generateCalls += 1;
        generatePayload = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(
          {
            expense: {
              id: "exp-1",
              concept: "Luz Edesur",
              total_ars: "29000.00",
            },
            recurring: {
              id: "rec-1",
              concept: "Luz Edesur",
              currency: "ARS",
              price_change: {
                previous_amount: "25000.00",
                current_amount: "29000.00",
                change_percentage: "16.00",
                due_date: "2026-12-28",
              },
            },
          },
          { status: 201 },
        );
      }),
      http.post("*/api/v1/reminders/rem-1/complete", () => {
        reminderCompleted = true;
        return HttpResponse.json({
          id: "rem-1",
          title: "Pagar patente",
          status: "completed",
          due_status: "completed",
        });
      }),
    );

    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText("Luz Edesur")).toBeInTheDocument();
    expect(screen.getByText("Pagar patente")).toBeInTheDocument();
    expect(screen.getByText("Vencido")).toBeInTheDocument();
    expect(screen.getByText("Próximo")).toBeInTheDocument();

    // Click Registrar, adjust amount, confirm
    await user.click(screen.getByRole("button", { name: "Registrar" }));
    const amountInput = screen.getByLabelText("Importe real (ARS)");
    await user.clear(amountInput);
    await user.type(amountInput, "29000");
    const confirmButton = screen.getByRole("button", { name: "Confirmar gasto" });
    await user.click(confirmButton);

    await waitFor(() => {
      expect(generatePayload).not.toBeNull();
    });
    expect(generatePayload?.["amount"]).toBe("29000");

    // A late second click, while the panel folds away, must not register the next cycle
    expect(await screen.findByText(/Gasto "Luz Edesur" registrado/)).toHaveTextContent(
      "Aumentó 16,00%: antes $ 25.000,00, ahora $ 29.000,00.",
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(confirmButton).toBeDisabled();
    confirmButton.click();
    expect(generateCalls).toBe(1);

    // Complete reminder
    await user.click(screen.getByRole("button", { name: "Completar" }));
    await waitFor(() => {
      expect(reminderCompleted).toBe(true);
    });
  });

  it("lists which recurring expenses changed price", async () => {
    const rule = {
      kind: "subscription",
      frequency: "monthly",
      payment_method: "debit",
      currency: "USD",
      amount: "8.00",
      next_due_date: "2027-02-10",
      due_status: "upcoming",
      active: true,
      category: null,
      price_change: null,
    };
    const change = { previous_amount: "10.00", current_amount: "8.00", due_date: "2027-01-10" };
    server.use(
      http.get("*/api/v1/due-dates", () => HttpResponse.json({ items: [] })),
      http.get("*/api/v1/categories", () => HttpResponse.json([])),
      http.get("*/api/v1/cards", () => HttpResponse.json([])),
      http.get("*/api/v1/reminders", () => HttpResponse.json([])),
      http.get("*/api/v1/recurring-expenses", () =>
        HttpResponse.json([
          { ...rule, id: "a", concept: "Netflix" },
          {
            ...rule,
            id: "b",
            concept: "Spotify",
            price_change: { ...change, change_percentage: "-20.00" },
          },
        ]),
      ),
    );
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("tab", { name: /recurrentes/i }));
    expect(await screen.findByText("Netflix")).toBeInTheDocument();
    // It fails if the other one has a notice too
    expect(screen.getByText(/^(Aumentó|Bajó)/)).toHaveTextContent(
      "Bajó 20,00%: antes USD 10,00, ahora USD 8,00",
    );
  });

  it("creates a recurring subscription from the recurring tab", async () => {
    let createdBody: Record<string, unknown> | null = null;
    server.use(
      http.get("*/api/v1/categories", () => HttpResponse.json([])),
      http.get("*/api/v1/cards", () => HttpResponse.json([])),
      http.get("*/api/v1/recurring-expenses", () => HttpResponse.json([])),
      http.get("*/api/v1/reminders", () => HttpResponse.json([])),
      http.get("*/api/v1/due-dates", () =>
        HttpResponse.json({
          year: 2026,
          month: 12,
          overdue_count: 0,
          due_today_count: 0,
          due_soon_count: 0,
          alert_count: 0,
          total_count: 0,
          items: [],
        }),
      ),
      http.post("*/api/v1/recurring-expenses", async ({ request }) => {
        createdBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(
          {
            id: "rec-new",
            ...createdBody,
            due_status: "due_today",
            days_until_due: 0,
            category: null,
            card_name: null,
            last_generated_date: null,
            created_at: "2026-12-30T00:00:00Z",
            updated_at: "2026-12-30T00:00:00Z",
          },
          { status: 201 },
        );
      }),
    );

    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole("button", { name: "Nuevo recurrente" }));
    await user.type(screen.getByLabelText("Concepto"), "Spotify");
    await user.selectOptions(screen.getByLabelText("Tipo"), "subscription");
    await user.type(screen.getByLabelText("Importe"), "5500");

    // Checking another tab must not discard what was already typed.
    await user.click(screen.getByRole("tab", { name: "Calendario" }));
    await user.click(screen.getByRole("tab", { name: "Recurrentes y suscripciones" }));
    expect(screen.getByLabelText("Concepto")).toHaveValue("Spotify");
    expect(screen.getByLabelText("Importe")).toHaveValue("5500");

    await user.click(screen.getByRole("button", { name: "Crear recurrente" }));

    await waitFor(() => {
      expect(createdBody).not.toBeNull();
    });
    expect(createdBody?.["concept"]).toBe("Spotify");
    expect(createdBody?.["kind"]).toBe("subscription");
    expect(createdBody?.["amount"]).toBe("5500");
  });
});
