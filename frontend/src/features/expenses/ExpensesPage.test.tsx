import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";

import { Toaster } from "@/components/ui/toast";
import { ExpensesPage } from "@/features/expenses/ExpensesPage";
import { server } from "@/test/server";
import { formatMonthAr, getCurrentMonthAr, getTodayArIso } from "@/utils/format";

const SAMPLE_CATEGORY = {
  id: "11111111-1111-1111-1111-111111111111",
  name: "Alimentación",
  color_token: "category-1",
  icon: "utensils",
  created_at: "2026-12-29T00:00:00Z",
  updated_at: "2026-12-29T00:00:00Z",
};

const SAMPLE_TAG = {
  id: "22222222-2222-2222-2222-222222222222",
  name: "Mensual",
  color_token: "category-5",
  icon: null,
  created_at: "2026-12-29T00:00:00Z",
  updated_at: "2026-12-29T00:00:00Z",
};

const SAMPLE_EXPENSE = {
  id: "33333333-3333-3333-3333-333333333333",
  concept: "Supermercado Día",
  amount: "12500.50",
  currency: "ARS",
  payment_method: "debit",
  category: {
    id: SAMPLE_CATEGORY.id,
    name: SAMPLE_CATEGORY.name,
    color_token: SAMPLE_CATEGORY.color_token,
    icon: SAMPLE_CATEGORY.icon,
    is_deleted: false,
  },
  tags: [
    {
      id: SAMPLE_TAG.id,
      name: SAMPLE_TAG.name,
      color_token: SAMPLE_TAG.color_token,
      icon: null,
    },
  ],
  card_id: null,
  statement_id: null,
  installment_plan_id: null,
  installment_number: null,
  expense_origin: null,
  usd_settlement: null,
  expense_date: "2026-12-10",
  exchange_rate: null,
  quote_kind: null,
  rate_side: null,
  rate_source: null,
  rate_date: null,
  is_manual_rate: false,
  base_amount_ars: "12500.50",
  charges_ars: "0.00",
  total_ars: "12500.50",
  charges: [],
  status: "confirmed",
  notes: null,
  created_at: "2026-12-10T12:00:00Z",
  updated_at: "2026-12-10T12:00:00Z",
};

const REPEAT_CARD = {
  id: "77777777-7777-4777-8777-777777777777",
  name: "Visa",
  closing_day: 25,
  due_day: 5,
  color_token: "category-1",
  is_deleted: false,
};

function createQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function renderExpenses(path = "/expenses", queryClient = createQueryClient()) {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <ExpensesPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** What the backend answers for an amount in pesos without taxes. */
function arsPreview(amount: string) {
  return {
    amount,
    currency: "ARS",
    exchange_rate: null,
    quote_kind: null,
    rate_side: null,
    rate_source: null,
    rate_date: null,
    is_fallback_date: false,
    is_manual_rate: false,
    base_amount_ars: amount,
    charges: [],
    charges_ars: "0.00",
    total_ars: amount,
    real_cashflow: { capital_amount: amount, capital_currency: "ARS", taxes_ars: "0.00" },
  };
}

async function openMoreOptions(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: /más opciones/i }));
}

async function chooseAction(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(await screen.findByRole("button", { name: "Más acciones" }));
  await user.click(await screen.findByRole("menuitem", { name }));
}

describe("ExpensesPage", () => {
  beforeEach(() => {
    server.use(
      http.post("*/api/v1/expenses/preview", async ({ request }) =>
        HttpResponse.json(arsPreview(((await request.json()) as { amount: string }).amount)),
      ),
    );
  });

  it("lists expenses formatted in es-AR and triggers preview + create with CSRF header", async () => {
    document.cookie = "csrf_token=exp-csrf-token; path=/";
    let capturedCreateCsrf: string | null = null;
    let capturedCreateBody: Record<string, unknown> | null = null;

    server.use(
      http.get("*/api/v1/categories", () => HttpResponse.json([SAMPLE_CATEGORY])),
      http.get("*/api/v1/tags", () => HttpResponse.json([SAMPLE_TAG])),
      http.get("*/api/v1/cards", () => HttpResponse.json([])),
      http.get("*/api/v1/expense-templates", () => HttpResponse.json([])),
      http.get("*/api/v1/expenses", () =>
        HttpResponse.json({
          items: [SAMPLE_EXPENSE],
          page: 1,
          page_size: 10,
          total: 1,
          total_pages: 1,
        }),
      ),
      http.post("*/api/v1/expenses", async ({ request }) => {
        capturedCreateCsrf = request.headers.get("X-CSRF-Token");
        capturedCreateBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(
          { ...SAMPLE_EXPENSE, id: "44444444-4444-4444-4444-444444444444", concept: "Panadería", amount: "5000.00", base_amount_ars: "5000.00", total_ars: "5000.00" },
          { status: 201 },
        );
      }),
    );

    const user = userEvent.setup();
    renderExpenses();

    expect(await screen.findByText("Supermercado Día")).toBeInTheDocument();
    expect(screen.getByText("$ 12.500,50")).toBeInTheDocument();
    expect(screen.getByText("10/12/2026")).toBeInTheDocument();

    // Verify clear filters control appears and resets active filter
    await user.selectOptions(screen.getByLabelText("Filtrar por moneda"), "USD");
    const clearBtn = await screen.findByRole("button", { name: "Limpiar filtros" });
    await user.click(clearBtn);
    expect(screen.queryByRole("button", { name: "Limpiar filtros" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /nuevo gasto/i }));
    await user.type(screen.getByLabelText("Concepto"), "Panadería");
    await user.type(screen.getByLabelText("Monto (ARS)"), "5000.00");

    expect((await screen.findAllByText("$ 5.000,00")).length).toBeGreaterThanOrEqual(1);

    await user.click(screen.getByRole("button", { name: /guardar gasto/i }));

    await waitFor(() => {
      expect(capturedCreateCsrf).toBe("exp-csrf-token");
      expect(capturedCreateBody).toMatchObject({
        concept: "Panadería",
        amount: "5000.00",
        currency: "ARS",
      });
    });
  });

  it("collapses the filters on small screens and shows how many are active", async () => {
    let lastCurrency: string | null = null;
    server.use(
      http.get("*/api/v1/categories", () => HttpResponse.json([SAMPLE_CATEGORY])),
      http.get("*/api/v1/tags", () => HttpResponse.json([])),
      http.get("*/api/v1/cards", () => HttpResponse.json([])),
      http.get("*/api/v1/expense-templates", () => HttpResponse.json([])),
      http.get("*/api/v1/expenses", ({ request }) => {
        lastCurrency = new URL(request.url).searchParams.get("currency");
        return HttpResponse.json({
          items: [SAMPLE_EXPENSE],
          page: 1,
          page_size: 10,
          total: 1,
          total_pages: 1,
        });
      }),
    );

    const user = userEvent.setup();
    renderExpenses();

    const toggle = screen.getByRole("button", { name: "Filtros" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");

    await user.selectOptions(screen.getByLabelText("Filtrar por moneda"), "USD");
    await waitFor(() => expect(lastCurrency).toBe("USD"));
    expect(screen.getByRole("button", { name: "Filtros (1)" })).toBeInTheDocument();
  });

  it("exports with the same tag and type filters as the list", async () => {
    let listQuery = new URLSearchParams();
    let exportQuery = new URLSearchParams();
    server.use(
      http.get("*/api/v1/categories", () => HttpResponse.json([SAMPLE_CATEGORY])),
      http.get("*/api/v1/tags", () => HttpResponse.json([SAMPLE_TAG])),
      http.get("*/api/v1/cards", () => HttpResponse.json([])),
      http.get("*/api/v1/expense-templates", () => HttpResponse.json([])),
      http.get("*/api/v1/expenses", ({ request }) => {
        listQuery = new URL(request.url).searchParams;
        return HttpResponse.json({
          items: [SAMPLE_EXPENSE],
          page: 1,
          page_size: 10,
          total: 1,
          total_pages: 1,
        });
      }),
      http.get("*/api/v1/reports/expenses.csv", ({ request }) => {
        exportQuery = new URL(request.url).searchParams;
        return new HttpResponse("fecha_gasto\n", { headers: { "Content-Type": "text/csv" } });
      }),
    );

    const user = userEvent.setup();
    renderExpenses();
    await screen.findByRole("option", { name: SAMPLE_TAG.name });
    await user.selectOptions(screen.getByLabelText("Filtrar por etiqueta"), SAMPLE_TAG.id);
    await user.selectOptions(screen.getByLabelText("Filtrar por tipo de movimiento"), "refund");
    await waitFor(() => expect(listQuery.get("entry_type")).toBe("refund"));
    await chooseAction(user, "Exportar CSV");

    await waitFor(() => expect(exportQuery.get("entry_type")).toBe("refund"));
    expect(exportQuery.get("tag_id")).toBe(SAMPLE_TAG.id);
    expect(listQuery.get("tag_id")).toBe(SAMPLE_TAG.id);
  });

  describe("list filters", () => {
    let listQuery = new URLSearchParams();
    let exportQuery = new URLSearchParams();
    const currentMonth = getCurrentMonthAr();
    const installment = {
      ...SAMPLE_EXPENSE,
      concept: "Heladera",
      installment_plan_id: "88888888-8888-4888-8888-888888888888",
      installment_number: 2,
    };

    beforeEach(() => {
      listQuery = new URLSearchParams();
      exportQuery = new URLSearchParams();
      server.use(
        http.get("*/api/v1/categories", () => HttpResponse.json([SAMPLE_CATEGORY])),
        http.get("*/api/v1/tags", () => HttpResponse.json([SAMPLE_TAG])),
        http.get("*/api/v1/cards", () => HttpResponse.json([REPEAT_CARD])),
        http.get("*/api/v1/expense-templates", () => HttpResponse.json([])),
        http.get("*/api/v1/expenses", ({ request }) => {
          listQuery = new URL(request.url).searchParams;
          const found = listQuery.get("search") !== "nada";
          return HttpResponse.json({
            items: found ? [SAMPLE_EXPENSE] : [],
            page: 1,
            page_size: 10,
            total: found ? 1 : 0,
            total_pages: found ? 1 : 0,
          });
        }),
        http.get("*/api/v1/reports/expenses.csv", ({ request }) => {
          exportQuery = new URL(request.url).searchParams;
          return new HttpResponse("fecha_gasto\n", { headers: { "Content-Type": "text/csv" } });
        }),
      );
    });

    it("opens on the current month, so future installments do not come first", async () => {
      renderExpenses();
      expect(
        await screen.findByText(`1 gasto encontrado en ${formatMonthAr(currentMonth)}`),
      ).toBeInTheDocument();
      expect(listQuery.get("date_from")).toBe(`${currentMonth}-01`);
      expect(listQuery.get("date_to")?.slice(0, 7)).toBe(currentMonth);
      expect(screen.queryByRole("button", { name: "Limpiar filtros" })).not.toBeInTheDocument();
    });

    it("keeps the filters when the person leaves the screen and comes back", async () => {
      const user = userEvent.setup();
      const queryClient = createQueryClient();
      const { unmount } = renderExpenses("/expenses", queryClient);
      await user.selectOptions(screen.getByLabelText("Filtrar por moneda"), "USD");
      await user.type(screen.getByLabelText("Buscar por concepto"), "steam");
      unmount();

      renderExpenses("/expenses", queryClient);
      expect(screen.getByLabelText("Filtrar por moneda")).toHaveValue("USD");
      expect(screen.getByLabelText("Buscar por concepto")).toHaveValue("steam");
      await waitFor(() => expect(listQuery.get("search")).toBe("steam"));
      expect(listQuery.get("currency")).toBe("USD");
    });

    it("filters by dates, view, origin, settlement and status, and exports the same", async () => {
      const user = userEvent.setup();
      renderExpenses();
      await user.click(screen.getByRole("button", { name: "Filtros" }));
      await user.selectOptions(screen.getByLabelText("Filtrar por período"), "range");
      fireEvent.change(screen.getByLabelText("Desde"), { target: { value: "2026-11-05" } });
      fireEvent.change(screen.getByLabelText("Hasta"), { target: { value: "2026-12-20" } });
      await user.selectOptions(screen.getByLabelText("Filtrar por vista"), "cash");
      await user.selectOptions(
        screen.getByLabelText("Filtrar por origen USD"),
        "foreign_digital_service",
      );
      await user.selectOptions(screen.getByLabelText("Filtrar por liquidación USD"), "ars_card");
      await user.selectOptions(screen.getByLabelText("Filtrar por estado"), "pending_confirmation");

      const expected = {
        date_from: "2026-11-05",
        date_to: "2026-12-20",
        view_mode: "cash",
        expense_origin: "foreign_digital_service",
        usd_settlement: "ars_card",
        status: "pending_confirmation",
      };
      await waitFor(() => expect(Object.fromEntries(listQuery)).toMatchObject(expected));
      expect(screen.getByRole("button", { name: "Filtros (5)" })).toBeInTheDocument();
      expect(
        screen.getByText("1 gasto encontrado del 05/11/2026 al 20/12/2026"),
      ).toBeInTheDocument();

      await chooseAction(user, "Exportar CSV");
      await waitFor(() => expect(Object.fromEntries(exportQuery)).toMatchObject(expected));
    });

    it("offers to look in every date when the month has no matches", async () => {
      const user = userEvent.setup();
      renderExpenses();
      await user.type(screen.getByLabelText("Buscar por concepto"), "nada");
      await user.click(await screen.findByRole("button", { name: "Buscar en todas las fechas" }));
      await waitFor(() => expect(listQuery.has("date_from")).toBe(false));
      expect(screen.getByLabelText("Filtrar por período")).toHaveValue("all");
    });

    it("opens the month, view and expense that the Dashboard links to", async () => {
      server.use(
        http.get(`*/api/v1/expenses/${SAMPLE_EXPENSE.id}`, () => HttpResponse.json(SAMPLE_EXPENSE)),
      );
      renderExpenses(`/expenses?month=2026-12&view=cash&expense=${SAMPLE_EXPENSE.id}`);
      expect(await screen.findByLabelText("Concepto")).toHaveValue(SAMPLE_EXPENSE.concept);
      expect(screen.getByLabelText("Categoría")).toHaveValue(SAMPLE_CATEGORY.id);
      expect(screen.getByRole("button", { name: "Guardar cambios" })).toBeInTheDocument();
      await waitFor(() => expect(listQuery.get("date_to")).toBe("2026-12-31"));
      expect(listQuery.get("view_mode")).toBe("cash");
    });

    it("opens the saved values, not a copy from before the last edit", async () => {
      const queryClient = createQueryClient();
      queryClient.setQueryData(["expenses", "detail", SAMPLE_EXPENSE.id], {
        ...SAMPLE_EXPENSE,
        concept: "Nombre viejo",
      });
      server.use(
        http.get(`*/api/v1/expenses/${SAMPLE_EXPENSE.id}`, () => HttpResponse.json(SAMPLE_EXPENSE)),
      );
      renderExpenses(`/expenses?expense=${SAMPLE_EXPENSE.id}`, queryClient);
      expect(await screen.findByLabelText("Concepto")).toHaveValue(SAMPLE_EXPENSE.concept);
    });

    it("finds an installment in the list instead of opening it, because it cannot be edited", async () => {
      server.use(
        http.get(`*/api/v1/expenses/${installment.id}`, () => HttpResponse.json(installment)),
      );
      renderExpenses(`/expenses?month=2026-12&view=accrual&expense=${installment.id}`);
      await waitFor(() => expect(listQuery.get("search")).toBe("Heladera"));
      expect(listQuery.get("date_from")).toBe("2026-12-01");
      expect(screen.queryByRole("button", { name: "Guardar cambios" })).not.toBeInTheDocument();
    });
  });

  it("asks for confirmation before deleting an expense", async () => {
    let deleteCalls = 0;
    server.use(
      http.get("*/api/v1/categories", () => HttpResponse.json([SAMPLE_CATEGORY])),
      http.get("*/api/v1/tags", () => HttpResponse.json([])),
      http.get("*/api/v1/cards", () => HttpResponse.json([])),
      http.get("*/api/v1/expense-templates", () => HttpResponse.json([])),
      http.get("*/api/v1/expenses", () =>
        HttpResponse.json({
          items: deleteCalls === 0 ? [SAMPLE_EXPENSE] : [],
          page: 1,
          page_size: 10,
          total: deleteCalls === 0 ? 1 : 0,
          total_pages: deleteCalls === 0 ? 1 : 0,
        }),
      ),
      http.delete("*/api/v1/expenses/:id", () => {
        deleteCalls += 1;
        return new HttpResponse(null, { status: 204 });
      }),
    );

    const user = userEvent.setup();
    renderExpenses();

    await user.click(await screen.findByRole("button", { name: "Eliminar Supermercado Día" }));
    expect(
      screen.getByRole("alertdialog", { name: "¿Eliminar «Supermercado Día»?" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(deleteCalls).toBe(0);

    await user.click(screen.getByRole("button", { name: "Eliminar Supermercado Día" }));
    await user.click(screen.getByRole("button", { name: "Eliminar" }));
    await waitFor(() => expect(deleteCalls).toBe(1));
  });

  it("undoes a deletion from the notice, even after leaving the screen", async () => {
    document.cookie = "csrf_token=undo-csrf-token; path=/";
    let isDeleted = false;
    const restored: unknown[] = [];
    server.use(
      http.get("*/api/v1/categories", () => HttpResponse.json([SAMPLE_CATEGORY])),
      http.get("*/api/v1/tags", () => HttpResponse.json([])),
      http.get("*/api/v1/cards", () => HttpResponse.json([])),
      http.get("*/api/v1/expense-templates", () => HttpResponse.json([])),
      http.get("*/api/v1/expenses", () =>
        HttpResponse.json({
          items: isDeleted ? [] : [SAMPLE_EXPENSE],
          page: 1,
          page_size: 10,
          total: isDeleted ? 0 : 1,
          total_pages: isDeleted ? 0 : 1,
        }),
      ),
      http.delete("*/api/v1/expenses/:id", () => {
        isDeleted = true;
        return new HttpResponse(null, { status: 204 });
      }),
      http.post("*/api/v1/expenses/:id/restore", ({ params, request }) => {
        restored.push([params.id, request.headers.get("X-CSRF-Token")]);
        isDeleted = false;
        return HttpResponse.json(SAMPLE_EXPENSE);
      }),
    );

    const user = userEvent.setup();
    render(<Toaster />);
    const { unmount } = renderExpenses();
    await user.click(await screen.findByRole("button", { name: "Eliminar Supermercado Día" }));
    await user.click(screen.getByRole("button", { name: "Eliminar" }));
    const undo = await screen.findByRole("button", { name: "Deshacer" });

    unmount();
    await user.click(undo);
    expect(await screen.findByText("«Supermercado Día» recuperado.")).toBeInTheDocument();
    expect(restored).toEqual([[SAMPLE_EXPENSE.id, "undo-csrf-token"]]);
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Deshacer" })).not.toBeInTheDocument(),
    );
  });

  it("accepts es-AR amounts and links field errors to their control", async () => {
    let previewAmount: unknown = null;
    server.use(
      http.get("*/api/v1/categories", () => HttpResponse.json([])),
      http.get("*/api/v1/tags", () => HttpResponse.json([])),
      http.get("*/api/v1/cards", () => HttpResponse.json([])),
      http.get("*/api/v1/expense-templates", () => HttpResponse.json([])),
      http.get("*/api/v1/expenses", () =>
        HttpResponse.json({ items: [], page: 1, page_size: 10, total: 0, total_pages: 0 }),
      ),
      http.post("*/api/v1/expenses/preview", async ({ request }) => {
        previewAmount = ((await request.json()) as { amount: string }).amount;
        return HttpResponse.json(
          { error: { code: "COMMON_ERROR", message: "x", details: null, request_id: "1" } },
          { status: 400 },
        );
      }),
    );

    const user = userEvent.setup();
    renderExpenses();
    await user.click(await screen.findByRole("button", { name: /nuevo gasto/i }));
    await user.click(screen.getByRole("button", { name: /guardar gasto/i }));

    const amount = screen.getByLabelText("Monto (ARS)");
    await waitFor(() => expect(amount).toHaveAccessibleDescription("Ingresá un monto."));

    await user.type(amount, "1.234,56");
    await waitFor(() => expect(amount).not.toHaveAttribute("aria-describedby"));
    await waitFor(() => expect(previewAmount).toBe("1234.56"));
  });

  it("applies a template to prefill the new expense form", async () => {
    const template = {
      id: "55555555-5555-5555-5555-555555555555",
      name: "Café oficina",
      concept: "Café espresso",
      amount: "3500.00",
      currency: "ARS",
      category_id: SAMPLE_CATEGORY.id,
      card_id: null,
      payment_method: "cash",
      expense_origin: null,
      usd_settlement: null,
      tag_ids: [],
      notes: null,
      created_at: "2026-12-29T00:00:00Z",
      updated_at: "2026-12-29T00:00:00Z",
    };

    server.use(
      http.get("*/api/v1/categories", () => HttpResponse.json([SAMPLE_CATEGORY])),
      http.get("*/api/v1/tags", () => HttpResponse.json([])),
      http.get("*/api/v1/cards", () => HttpResponse.json([])),
      http.get("*/api/v1/expense-templates", () => HttpResponse.json([template])),
      http.get("*/api/v1/expenses", () =>
        HttpResponse.json({ items: [], page: 1, page_size: 10, total: 0, total_pages: 0 }),
      ),
    );

    const user = userEvent.setup();
    renderExpenses();

    await chooseAction(user, "Plantillas");
    await user.click(await screen.findByRole("button", { name: /^usar$/i }));

    expect(await screen.findByLabelText("Concepto")).toHaveValue("Café espresso");
    expect(screen.getByLabelText("Monto (ARS)")).toHaveValue("3500,00");
  });

  it("edits a template, emptying its amount and moving it to a card in USD", async () => {
    const template = {
      id: "55555555-5555-5555-5555-555555555555",
      name: "Música",
      concept: "Spotify",
      amount: "3500.00",
      currency: "ARS",
      category_id: SAMPLE_CATEGORY.id,
      card_id: null,
      payment_method: "debit",
      expense_origin: null,
      usd_settlement: null,
      tag_ids: [SAMPLE_TAG.id],
      notes: "Plan familiar",
      created_at: "2026-12-29T00:00:00Z",
      updated_at: "2026-12-29T00:00:00Z",
    };
    let body: Record<string, unknown> | null = null;
    server.use(
      http.get("*/api/v1/categories", () => HttpResponse.json([SAMPLE_CATEGORY])),
      http.get("*/api/v1/tags", () => HttpResponse.json([SAMPLE_TAG])),
      http.get("*/api/v1/cards", () => HttpResponse.json([REPEAT_CARD])),
      http.get("*/api/v1/expense-templates", () => HttpResponse.json([template])),
      http.get("*/api/v1/expenses", () =>
        HttpResponse.json({ items: [], page: 1, page_size: 10, total: 0, total_pages: 0 }),
      ),
      http.put("*/api/v1/expense-templates/:id", async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ ...template, ...body });
      }),
    );

    const user = userEvent.setup();
    renderExpenses();
    await chooseAction(user, "Plantillas");
    await user.click(await screen.findByRole("button", { name: "Editar plantilla Música" }));
    expect(screen.getByLabelText("Nombre")).toHaveFocus();
    expect(screen.getByLabelText("Concepto")).toHaveValue("Spotify");
    await user.clear(screen.getByLabelText("Monto sugerido"));
    await user.selectOptions(screen.getByLabelText("Moneda"), "USD");
    await user.selectOptions(screen.getByLabelText("Medio de pago"), "credit_card");
    await user.selectOptions(screen.getByLabelText("Tarjeta"), REPEAT_CARD.id);
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));

    // Tags and notes are not in this form: they are not sent, so the API keeps them
    await waitFor(() =>
      expect(body).toEqual({
        name: "Música",
        concept: "Spotify",
        amount: null,
        currency: "USD",
        payment_method: "credit_card",
        card_id: REPEAT_CARD.id,
        category_id: SAMPLE_CATEGORY.id,
        expense_origin: "foreign_digital_service",
        usd_settlement: "own_usd",
      }),
    );
    expect(await screen.findByRole("button", { name: "Guardar plantilla" })).toBeInTheDocument();
  });

  it("previews USD foreign_digital_service with own_usd and allows toggling taxes", async () => {
    document.cookie = "csrf_token=usd-csrf-token; path=/";
    const ivaId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
    const iibbId = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
    const previewBodies: Array<Record<string, unknown>> = [];

    server.use(
      http.get("*/api/v1/categories", () => HttpResponse.json([SAMPLE_CATEGORY])),
      http.get("*/api/v1/tags", () => HttpResponse.json([])),
      http.get("*/api/v1/cards", () => HttpResponse.json([])),
      http.get("*/api/v1/expense-templates", () => HttpResponse.json([])),
      http.get("*/api/v1/expenses", () =>
        HttpResponse.json({ items: [], page: 1, page_size: 10, total: 0, total_pages: 0 }),
      ),
      http.post("*/api/v1/expenses/preview", async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        previewBodies.push(body);
        const enabledIds = body.enabled_charge_rule_ids as string[] | null;
        const ivaEnabled = enabledIds === null || enabledIds.includes(ivaId);
        const iibbEnabled = enabledIds === null || enabledIds.includes(iibbId);
        const taxes = (ivaEnabled ? 21000 : 0) + (iibbEnabled ? 2000 : 0);
        return HttpResponse.json({
          amount: "100.00",
          currency: "USD",
          exchange_rate: "1000.0000",
          quote_kind: "billete",
          rate_side: "sell",
          rate_source: "bna_scraper",
          rate_date: "2026-12-26",
          is_fallback_date: true,
          is_manual_rate: false,
          base_amount_ars: "100000.00",
          charges: [
            {
              charge_rule_id: ivaId,
              code: "IVA_DIGITAL",
              name: "IVA Servicios Digitales",
              percentage: "21.00",
              calculation_base: "BASE_AMOUNT",
              amount_ars: ivaEnabled ? "21000.00" : "0.00",
              enabled: ivaEnabled,
            },
            {
              charge_rule_id: iibbId,
              code: "IIBB_DIGITAL",
              name: "IIBB Servicios Digitales (AR-C)",
              percentage: "2.00",
              calculation_base: "BASE_AMOUNT",
              amount_ars: iibbEnabled ? "2000.00" : "0.00",
              enabled: iibbEnabled,
            },
          ],
          charges_ars: `${taxes}.00`,
          total_ars: `${100000 + taxes}.00`,
          real_cashflow: {
            capital_amount: "100.00",
            capital_currency: "USD",
            taxes_ars: `${taxes}.00`,
          },
        });
      }),
    );

    const user = userEvent.setup();
    renderExpenses();

    await user.click(await screen.findByRole("button", { name: /nuevo gasto/i }));
    await openMoreOptions(user);
    await user.selectOptions(screen.getByLabelText("Moneda"), "USD");
    await user.type(screen.getByLabelText("Concepto"), "Steam");
    await user.type(screen.getByLabelText("Monto (USD)"), "100.00");

    expect(await screen.findByText("USD 100,00")).toBeInTheDocument();
    expect(screen.getByText("$ 23.000,00")).toBeInTheDocument();
    expect((await screen.findAllByText("$ 123.000,00")).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Última hábil")).toBeInTheDocument();

    // Toggle off IVA Servicios Digitales -> backend preview recalculates to $ 2.000,00 / $ 102.000,00
    await user.click(screen.getByLabelText(/IVA Servicios Digitales/i));

    expect((await screen.findAllByText("$ 102.000,00")).length).toBeGreaterThanOrEqual(1);
    expect(previewBodies[1]?.enabled_charge_rule_ids).toEqual([iibbId]);

    // Games have their own origin, because they do not pay the 30 %
    await user.selectOptions(
      screen.getByLabelText("Origen del gasto USD"),
      "Juegos del exterior",
    );
    await waitFor(() => expect(previewBodies.at(-1)?.expense_origin).toBe("foreign_game"));
  });

  it("previews an edit against the saved expense and its card", async () => {
    document.cookie = "csrf_token=edit-csrf-token; path=/";
    const previewBodies: Array<Record<string, unknown>> = [];
    const cards = ["Visa", "Master"].map((name, index) => ({
      id: `${index + 5}`.repeat(8) + "-5555-4555-8555-555555555555",
      name,
      closing_day: 25,
      due_day: 5,
      color_token: "category-1",
      is_deleted: false,
    }));
    const saved = {
      ...SAMPLE_EXPENSE,
      concept: "Streaming",
      amount: "10.00",
      currency: "USD",
      payment_method: "credit_card",
      card_id: cards[0]?.id,
      expense_origin: "foreign_digital_service",
      usd_settlement: "ars_card",
      exchange_rate: "2000.0000",
      rate_source: "statement_official",
      rate_date: "2026-12-25",
      base_amount_ars: "20000.00",
      total_ars: "20000.00",
    };

    server.use(
      http.get("*/api/v1/categories", () => HttpResponse.json([SAMPLE_CATEGORY])),
      http.get("*/api/v1/tags", () => HttpResponse.json([SAMPLE_TAG])),
      http.get("*/api/v1/cards", () => HttpResponse.json(cards)),
      http.get("*/api/v1/expense-templates", () => HttpResponse.json([])),
      http.get("*/api/v1/expenses", () =>
        HttpResponse.json({ items: [saved], page: 1, page_size: 10, total: 1, total_pages: 1 }),
      ),
      http.post("*/api/v1/expenses/preview", async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        previewBodies.push(body);
        return HttpResponse.json({
          amount: "10.00",
          currency: "USD",
          exchange_rate: "2000.0000",
          quote_kind: "billete",
          rate_side: "sell",
          rate_source: body.card_id === saved.card_id ? "statement_official" : "bna_scraper",
          rate_date: "2026-12-25",
          is_fallback_date: false,
          is_manual_rate: false,
          base_amount_ars: "20000.00",
          charges: [],
          charges_ars: "0.00",
          total_ars: "20000.00",
          real_cashflow: { capital_amount: "20000.00", capital_currency: "ARS", taxes_ars: "0.00" },
        });
      }),
    );

    const user = userEvent.setup();
    renderExpenses();

    await user.click(await screen.findByRole("button", { name: "Editar Streaming" }));
    expect(await screen.findByText(/Resumen oficial/)).toBeInTheDocument();
    expect(previewBodies[0]).toMatchObject({ expense_id: saved.id, card_id: saved.card_id });

    // Another card means another statement, so that figure no longer applies
    await user.selectOptions(screen.getByLabelText("Tarjeta"), "Master");
    expect(screen.queryByText(/Resumen oficial/)).not.toBeInTheDocument();
    await waitFor(() => expect(previewBodies.at(-1)?.card_id).toBe(cards[1]?.id));
  });

  function mockRepeat(items: unknown[], tags: unknown[] = [SAMPLE_TAG]) {
    const createdBodies: Array<Record<string, unknown>> = [];
    document.cookie = "csrf_token=repeat-csrf-token; path=/";
    server.use(
      http.get("*/api/v1/categories", () => HttpResponse.json([SAMPLE_CATEGORY])),
      http.get("*/api/v1/tags", () => HttpResponse.json(tags)),
      http.get("*/api/v1/cards", () => HttpResponse.json([REPEAT_CARD])),
      http.get("*/api/v1/expense-templates", () => HttpResponse.json([])),
      http.get("*/api/v1/expenses", () =>
        HttpResponse.json({
          items,
          page: 1,
          page_size: 10,
          total: items.length,
          total_pages: 1,
        }),
      ),
      http.post("*/api/v1/expenses", async ({ request }) => {
        createdBodies.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json(SAMPLE_EXPENSE, { status: 201 });
      }),
    );
    return createdBodies;
  }

  it("repeats by opening a prefilled form, so it can be adjusted before saving", async () => {
    const ruleId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    const createdBodies = mockRepeat([
      {
        ...SAMPLE_EXPENSE,
        entry_type: "refund",
        charges: [
          {
            id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
            charge_rule_id: ruleId,
            name: "Sellos",
            percentage: "1.20",
            calculation_base: "BASE_AMOUNT",
            amount_ars: "150.01",
          },
        ],
      },
    ]);
    const user = userEvent.setup();
    renderExpenses();

    await user.click(await screen.findByRole("button", { name: "Repetir Supermercado Día" }));
    expect(await screen.findByText("Repetir gasto")).toBeInTheDocument();
    expect(screen.getByLabelText("Fecha")).toHaveValue(getTodayArIso());
    expect(createdBodies).toHaveLength(0);

    const amount = screen.getByLabelText("Monto (ARS)");
    await user.clear(amount);
    await user.type(amount, "13000");
    await user.click(screen.getByRole("button", { name: /guardar gasto/i }));
    await waitFor(() => expect(createdBodies).toHaveLength(1));
    expect(createdBodies[0]).toMatchObject({
      concept: "Supermercado Día",
      amount: "13000",
      entry_type: "refund",
      tag_ids: [SAMPLE_TAG.id],
      enabled_charge_rule_ids: [ruleId],
      expense_date: getTodayArIso(),
    });
  });

  it("asks for another card when the original was deleted and adds no taxes", async () => {
    const createdBodies = mockRepeat(
      [
        {
          ...SAMPLE_EXPENSE,
          payment_method: "credit_card",
          card_id: "99999999-9999-4999-8999-999999999999",
          category: { ...SAMPLE_EXPENSE.category, is_deleted: true },
        },
      ],
      [],
    );
    const user = userEvent.setup();
    renderExpenses();

    await user.click(await screen.findByRole("button", { name: "Repetir Supermercado Día" }));
    expect(await screen.findByText(/La tarjeta original fue eliminada/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /guardar gasto/i }));
    expect(await screen.findByText("Seleccioná una tarjeta.")).toBeInTheDocument();
    expect(createdBodies).toHaveLength(0);

    await user.selectOptions(screen.getByLabelText("Tarjeta"), REPEAT_CARD.name);
    await user.click(screen.getByRole("button", { name: /guardar gasto/i }));
    await waitFor(() => expect(createdBodies).toHaveLength(1));
    expect(createdBodies[0]).toMatchObject({
      card_id: REPEAT_CARD.id,
      category_id: null,
      tag_ids: [],
      enabled_charge_rule_ids: [],
    });
  });

  it("does not offer to edit or delete a single installment", async () => {
    mockRepeat([
      { ...SAMPLE_EXPENSE, installment_plan_id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee" },
    ]);
    renderExpenses();

    expect(
      await screen.findByRole("button", { name: "Repetir Supermercado Día" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^(Editar|Eliminar) / })).not.toBeInTheDocument();
  });

  it("shows row-by-row error table when CSV import fails validation", async () => {
    document.cookie = "csrf_token=csv-csrf-token; path=/";
    server.use(
      http.get("*/api/v1/categories", () => HttpResponse.json([SAMPLE_CATEGORY])),
      http.get("*/api/v1/tags", () => HttpResponse.json([])),
      http.get("*/api/v1/cards", () => HttpResponse.json([])),
      http.get("*/api/v1/expense-templates", () => HttpResponse.json([])),
      http.get("*/api/v1/expenses", () =>
        HttpResponse.json({ items: [], page: 1, page_size: 10, total: 0, total_pages: 0 }),
      ),
      http.post("*/api/v1/expenses/import/csv", () =>
        HttpResponse.json(
          {
            error: {
              code: "CSV_VALIDATION_FAILED",
              message: "El archivo contiene errores. No se importó ningún gasto.",
              details: {
                total_rows: 2,
                errors: [
                  {
                    row: 3,
                    column: "category_name",
                    reason: "La categoría 'Viajes' no existe.",
                  },
                ],
              },
              request_id: "req_test",
            },
          },
          { status: 422 },
        ),
      ),
    );

    const user = userEvent.setup();
    renderExpenses();

    await chooseAction(user, "Importar CSV");
    const fileInput = screen.getByLabelText("Archivo CSV");
    const badFile = new File(
      ["expense_date,concept,amount\n2026-12-01,Test,100"],
      "gastos.csv",
      { type: "text/csv" },
    );
    await user.upload(fileInput, badFile);
    await user.click(screen.getByRole("button", { name: /importar archivo/i }));

    expect(await screen.findByText("Fila")).toBeInTheDocument();
    expect(screen.getByText("Columna")).toBeInTheDocument();
    expect(screen.getByText("Motivo")).toBeInTheDocument();
    expect(screen.getByText("category_name")).toBeInTheDocument();
    expect(screen.getByText("La categoría 'Viajes' no existe.")).toBeInTheDocument();
  });

  describe("new expense form", () => {
    const searches: string[] = [];

    beforeEach(() => {
      searches.length = 0;
      server.use(
        http.get("*/api/v1/categories", () => HttpResponse.json([SAMPLE_CATEGORY])),
        http.get("*/api/v1/tags", () => HttpResponse.json([])),
        http.get("*/api/v1/cards", () => HttpResponse.json([REPEAT_CARD])),
        http.get("*/api/v1/expense-templates", () => HttpResponse.json([])),
        http.get("*/api/v1/expenses", () =>
          HttpResponse.json({
            items: [SAMPLE_EXPENSE],
            page: 1,
            page_size: 10,
            total: 1,
            total_pages: 1,
          }),
        ),
        http.get("*/api/v1/expenses/suggestion", ({ request }) => {
          const concept = new URL(request.url).searchParams.get("concept") ?? "";
          searches.push(concept);
          return HttpResponse.json(
            concept === "Super"
              ? {
                  category_id: SAMPLE_CATEGORY.id,
                  payment_method: "credit_card",
                  card_id: REPEAT_CARD.id,
                }
              : null,
          );
        }),
        http.get("*/api/v1/cards/:cardId/statement-for-date", ({ request }) => {
          const isPaid = new URL(request.url).searchParams.get("expense_date") === "2020-01-01";
          return HttpResponse.json({
            statement_year: 2027,
            statement_month: 1,
            closing_date: "2027-01-25",
            due_date: "2027-02-05",
            status: isPaid ? "paid" : "open",
          });
        }),
      );
    });

    it("suggests category and payment of the last equal expense, until they are chosen", async () => {
      const user = userEvent.setup();
      renderExpenses("/expenses?new=1");
      const concept = await screen.findByLabelText("Concepto");
      await screen.findByRole("option", { name: "Sin categoría" });

      await user.type(concept, "Super");
      expect(await screen.findByText(/Como en tu último «Super»/)).toHaveTextContent(
        "Como en tu último «Super»: Alimentación y Tarjeta de crédito. Podés cambiarlo.",
      );
      expect(screen.getByLabelText("Categoría")).toHaveValue(SAMPLE_CATEGORY.id);
      expect(screen.getByRole("radio", { name: "Tarjeta de crédito" })).toBeChecked();
      expect(screen.getByLabelText("Tarjeta")).toHaveValue(REPEAT_CARD.id);

      // Another concept without a match goes back to the usual values
      await user.type(concept, "visión");
      await waitFor(() => expect(screen.getByRole("radio", { name: "Débito" })).toBeChecked());
      expect(screen.getByLabelText("Categoría")).toHaveValue("");

      await user.click(screen.getByRole("radio", { name: "Efectivo" }));
      await user.clear(concept);
      await user.type(concept, "Super");
      await waitFor(() =>
        expect(screen.getByLabelText("Categoría")).toHaveValue(SAMPLE_CATEGORY.id),
      );
      expect(screen.getByRole("radio", { name: "Efectivo" })).toBeChecked();
    });

    it("does not suggest anything when editing", async () => {
      const user = userEvent.setup();
      renderExpenses();
      await user.click(
        (await screen.findAllByRole("button", { name: /editar supermercado/i }))[0]!,
      );
      await screen.findByLabelText("Concepto");
      await new Promise((resolve) => setTimeout(resolve, 400));
      expect(searches).toEqual([]);
    });

    it("tells which statement a card purchase goes to", async () => {
      const user = userEvent.setup();
      renderExpenses("/expenses?new=1");
      await user.click(await screen.findByRole("radio", { name: "Tarjeta de crédito" }));
      await screen.findAllByRole("option", { name: REPEAT_CARD.name });
      await user.selectOptions(screen.getByLabelText("Tarjeta"), REPEAT_CARD.id);
      expect(
        await screen.findByText(
          "Entra en el resumen de enero de 2027: cierra el 25/01/2027 y vence el 05/02/2027.",
        ),
      ).toBeInTheDocument();

      await openMoreOptions(user);
      fireEvent.change(screen.getByLabelText("Fecha"), { target: { value: "2020-01-01" } });
      expect(
        await screen.findByText(/El resumen de enero de 2027 ya está pagado/),
      ).toBeInTheDocument();
    });
  });

  it("creates an ARS refund and renders the Reintegro badge", async () => {
    let createdBody: Record<string, unknown> | null = null;
    const refundItem = {
      id: "refund-1",
      concept: "Reintegro banco",
      amount: "15000.00",
      currency: "ARS",
      entry_type: "refund",
      parent_expense_id: null,
      payment_method: "debit",
      category: null,
      tags: [],
      card_id: null,
      statement_id: null,
      installment_plan_id: null,
      installment_number: null,
      expense_origin: null,
      usd_settlement: null,
      expense_date: "2026-12-30",
      exchange_rate: null,
      quote_kind: null,
      rate_side: null,
      rate_source: null,
      rate_date: null,
      is_manual_rate: false,
      base_amount_ars: "15000.00",
      charges_ars: "0.00",
      total_ars: "15000.00",
      charges: [],
      status: "confirmed",
      notes: null,
      created_at: "2026-12-30T00:00:00Z",
      updated_at: "2026-12-30T00:00:00Z",
    };

    server.use(
      http.get("*/api/v1/categories", () => HttpResponse.json([SAMPLE_CATEGORY])),
      http.get("*/api/v1/tags", () => HttpResponse.json([])),
      http.get("*/api/v1/cards", () => HttpResponse.json([])),
      http.get("*/api/v1/expense-templates", () => HttpResponse.json([])),
      http.get("*/api/v1/expenses", () =>
        HttpResponse.json({
          items: createdBody ? [refundItem] : [],
          page: 1,
          page_size: 10,
          total: createdBody ? 1 : 0,
          total_pages: createdBody ? 1 : 0,
        }),
      ),
      http.post("*/api/v1/expenses", async ({ request }) => {
        createdBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(refundItem, { status: 201 });
      }),
    );

    const user = userEvent.setup();
    renderExpenses();

    await user.click(await screen.findByRole("button", { name: /nuevo gasto/i }));
    await openMoreOptions(user);
    await user.selectOptions(screen.getByLabelText("Tipo de movimiento"), "refund");
    await user.type(screen.getByLabelText("Concepto"), "Reintegro banco");
    await user.type(screen.getByLabelText("Monto (ARS)"), "15000");
    await user.click(screen.getByRole("button", { name: /guardar gasto/i }));

    await waitFor(() => {
      expect(createdBody?.["entry_type"]).toBe("refund");
    });
    expect(await screen.findByText("Reintegro")).toBeInTheDocument();
    expect(screen.getByText("- $ 15.000,00")).toBeInTheDocument();
  });

  it("asks only for the basics and keeps the rest in more options", async () => {
    const createdBodies = mockRepeat([]);
    const user = userEvent.setup();
    renderExpenses("/expenses?new=1");

    const amount = await screen.findByLabelText("Monto (ARS)");
    expect(amount).toHaveFocus();
    expect(screen.queryByLabelText("Fecha")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Moneda")).not.toBeInTheDocument();

    await user.keyboard("3500");
    await user.type(screen.getByLabelText("Concepto"), "Café");
    await user.selectOptions(screen.getByLabelText("Categoría"), SAMPLE_CATEGORY.name);
    await user.click(screen.getByRole("radio", { name: "Efectivo" }));
    await user.click(screen.getByRole("button", { name: /guardar gasto/i }));

    await waitFor(() => expect(createdBodies).toHaveLength(1));
    expect(createdBodies[0]).toMatchObject({
      amount: "3500",
      concept: "Café",
      category_id: SAMPLE_CATEGORY.id,
      payment_method: "cash",
      currency: "ARS",
      entry_type: "expense",
      expense_date: getTodayArIso(),
    });
  });

  it("opens more options when a field in there has an error", async () => {
    const createdBodies = mockRepeat([]);
    const user = userEvent.setup();
    renderExpenses("/expenses?new=1");
    await user.type(await screen.findByLabelText("Monto (ARS)"), "10");
    await user.type(screen.getByLabelText("Concepto"), "Café");
    await openMoreOptions(user);
    await user.clear(screen.getByLabelText("Fecha"));
    await openMoreOptions(user);
    expect(screen.queryByLabelText("Fecha")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /guardar gasto/i }));
    expect(await screen.findByText("Elegí una fecha válida.")).toBeInTheDocument();
    expect(screen.getByLabelText("Fecha")).toHaveFocus();
    expect(createdBodies).toHaveLength(0);
  });

  it("previews once the person stops typing, not on every key", async () => {
    mockRepeat([]);
    const amounts: string[] = [];
    server.use(
      http.post("*/api/v1/expenses/preview", async ({ request }) => {
        const { amount } = (await request.json()) as { amount: string };
        amounts.push(amount);
        return HttpResponse.json(arsPreview(amount));
      }),
    );
    const user = userEvent.setup();
    renderExpenses("/expenses?new=1");

    await user.type(await screen.findByLabelText("Monto (ARS)"), "12345");
    expect(await screen.findByText("Total", { exact: false, selector: "[data-total]" })).toBeVisible();
    expect(amounts).toEqual(["12345"]);

    await user.clear(screen.getByLabelText("Monto (ARS)"));
    expect(document.querySelector("[data-total]")).toBeNull();
  });

  it("finds the original expense of a refund by its concept", async () => {
    const createdBodies = mockRepeat([]);
    const queries: URLSearchParams[] = [];
    server.use(
      http.get("*/api/v1/expenses", ({ request }) => {
        const params = new URL(request.url).searchParams;
        if (params.get("search")) queries.push(params);
        return HttpResponse.json({
          items: params.get("search") ? [SAMPLE_EXPENSE] : [],
          page: 1,
          page_size: 5,
          total: params.get("search") ? 1 : 0,
          total_pages: 1,
        });
      }),
    );
    const user = userEvent.setup();
    renderExpenses("/expenses?new=1");

    await user.type(await screen.findByLabelText("Monto (ARS)"), "100");
    await user.type(screen.getByLabelText("Concepto"), "Devolución");
    await openMoreOptions(user);
    await user.selectOptions(screen.getByLabelText("Tipo de movimiento"), "refund");
    await user.type(screen.getByLabelText("Gasto original (opcional)"), "super{Enter}");
    await user.click(await screen.findByRole("button", { name: /^Supermercado Día/ }));

    expect(createdBodies).toHaveLength(0);
    expect(queries.at(-1)?.get("search")).toBe("super");
    expect(queries.at(-1)?.get("entry_type")).toBe("expense");
    expect(screen.getByRole("button", { name: /quitar gasto original/i })).toHaveFocus();

    await user.click(screen.getByRole("button", { name: /guardar gasto/i }));
    await waitFor(() => expect(createdBodies).toHaveLength(1));
    expect(createdBodies[0]).toMatchObject({
      entry_type: "refund",
      parent_expense_id: SAMPLE_EXPENSE.id,
    });
  });

  it("shows which expense a saved refund belongs to, even if it was deleted", async () => {
    mockRepeat([
      { ...SAMPLE_EXPENSE, entry_type: "refund", parent_expense_id: REPEAT_CARD.id },
    ]);
    server.use(
      http.get(`*/api/v1/expenses/${REPEAT_CARD.id}`, () =>
        HttpResponse.json(
          { error: { code: "COMMON_NOT_FOUND", message: "x", details: null, request_id: "1" } },
          { status: 404 },
        ),
      ),
    );
    const user = userEvent.setup();
    renderExpenses();
    await user.click(await screen.findByRole("button", { name: "Editar Supermercado Día" }));
    expect(await screen.findByText(/ya no está disponible/)).toBeInTheDocument();
  });
});
