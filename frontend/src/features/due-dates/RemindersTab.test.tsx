import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";

import { Toaster } from "@/components/ui/toast";
import { DueDatesPage } from "@/features/due-dates/DueDatesPage";
import { server } from "@/test/server";

const PATENTE = {
  id: "rem-1",
  title: "Pagar patente",
  due_date: "2026-12-31",
  amount: "45000.00",
  currency: "ARS",
  category_id: null,
  category: null,
  remind_days_before: 3,
  notes: null,
  status: "pending",
  due_status: "due_soon",
  days_until_due: 1,
  completed_at: null,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
};

type Reminder = Omit<typeof PATENTE, "amount"> & { amount: string | null };

let reminders: Reminder[];
let sentBody: Record<string, unknown> | null;

function mockReminderApi() {
  const setStatus = (status: string, dueStatus: string) => () => {
    reminders = reminders.map((rem) => ({ ...rem, status, due_status: dueStatus }));
    return HttpResponse.json(reminders[0]);
  };
  server.use(
    http.get("*/api/v1/categories", () => HttpResponse.json([])),
    http.get("*/api/v1/cards", () => HttpResponse.json([])),
    http.get("*/api/v1/recurring-expenses", () => HttpResponse.json([])),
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
    http.get("*/api/v1/reminders", () => HttpResponse.json(reminders)),
    http.post("*/api/v1/reminders", async ({ request }) => {
      sentBody = (await request.json()) as Record<string, unknown>;
      const created = { ...PATENTE, ...sentBody, id: "rem-new" } as Reminder;
      reminders = [...reminders, created];
      return HttpResponse.json(created, { status: 201 });
    }),
    http.put("*/api/v1/reminders/rem-1", async ({ request }) => {
      sentBody = (await request.json()) as Record<string, unknown>;
      reminders = [{ ...PATENTE, ...sentBody } as Reminder];
      return HttpResponse.json(reminders[0]);
    }),
    http.post("*/api/v1/reminders/rem-1/complete", setStatus("completed", "completed")),
    http.post("*/api/v1/reminders/rem-1/reopen", setStatus("pending", "due_soon")),
    http.delete("*/api/v1/reminders/rem-1", () => {
      reminders = [];
      return new HttpResponse(null, { status: 204 });
    }),
  );
}

async function openRemindersTab() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <DueDatesPage />
        <Toaster />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  await user.click(screen.getByRole("tab", { name: /recordatorios/i }));
  return user;
}

describe("RemindersTab", () => {
  beforeEach(() => {
    document.cookie = "csrf_token=reminders-csrf-token; path=/";
    reminders = [{ ...PATENTE }];
    sentBody = null;
    mockReminderApi();
  });

  it("validates and creates a reminder without an amount", async () => {
    reminders = [];
    const user = await openRemindersTab();

    await user.click(screen.getByRole("button", { name: "Nuevo recordatorio" }));
    await user.click(screen.getByRole("button", { name: "Crear recordatorio" }));
    expect(await screen.findByText("Ingresá un título.")).toBeInTheDocument();
    expect(sentBody).toBeNull();

    await user.type(screen.getByLabelText("Título"), "Renovar registro");
    await user.click(screen.getByRole("button", { name: "Crear recordatorio" }));

    expect(await screen.findByText("Recordatorio creado.")).toBeInTheDocument();
    expect(sentBody).toMatchObject({
      title: "Renovar registro",
      amount: null,
      currency: "ARS",
      category_id: null,
      remind_days_before: 3,
      notes: null,
    });
    expect(await screen.findByText("Renovar registro")).toBeInTheDocument();
  });

  it("edits a reminder starting from its saved values", async () => {
    const user = await openRemindersTab();

    await user.click(await screen.findByRole("button", { name: "Editar Pagar patente" }));
    const amount = screen.getByLabelText("Importe estimado (opcional)");
    expect(screen.getByLabelText("Título")).toHaveValue("Pagar patente");
    await user.clear(amount);
    await user.type(amount, "50000,50");
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));

    expect(await screen.findByText("Recordatorio actualizado.")).toBeInTheDocument();
    expect(sentBody).toMatchObject({ title: "Pagar patente", amount: "50000.50" });
    expect(await screen.findByText("$ 50.000,50")).toBeInTheDocument();
  });

  it("completes a reminder and reopens it", async () => {
    const user = await openRemindersTab();

    await user.click(await screen.findByRole("button", { name: "Completar" }));
    await user.click(await screen.findByRole("button", { name: "Reabrir" }));

    expect(await screen.findByRole("button", { name: "Completar" })).toBeInTheDocument();
  });

  it("deletes a reminder only after confirming", async () => {
    const user = await openRemindersTab();
    const deleteButton = await screen.findByRole("button", { name: "Eliminar Pagar patente" });

    await user.click(deleteButton);
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancelar" }));
    expect(reminders).toHaveLength(1);

    await user.click(deleteButton);
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Eliminar" }));
    await waitFor(() => expect(reminders).toHaveLength(0));
    expect(await screen.findByText('"Pagar patente" eliminado.')).toBeInTheDocument();
  });
});
