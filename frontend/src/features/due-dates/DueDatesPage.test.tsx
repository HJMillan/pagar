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
    expect(await screen.findByText(/Gasto "Luz Edesur" registrado/)).toBeInTheDocument();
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
