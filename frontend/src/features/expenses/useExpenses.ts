import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiClient, extractApiErrorMessage } from "@/services/api/client";
import type { components } from "@/services/api/schema";

export type Expense = components["schemas"]["ExpenseResponse"];
export type ExpenseCreatePayload = components["schemas"]["ExpenseCreateRequest"];
export type ExpenseUpdatePayload = components["schemas"]["ExpenseUpdateRequest"];
export type ExpensePreviewPayload = components["schemas"]["ExpensePreviewRequest"];
export type Category = components["schemas"]["CategoryResponse"];
export type Tag = components["schemas"]["TagResponse"];
export type ExpenseTemplate = components["schemas"]["ExpenseTemplateResponse"];
export type ExpenseTemplateCreatePayload = components["schemas"]["ExpenseTemplateCreateRequest"];
export type ExpenseTemplateUpdatePayload = components["schemas"]["ExpenseTemplateUpdateRequest"];
export type PaymentMethod = components["schemas"]["ExpenseCreateRequest"]["payment_method"];

export interface ExpenseFilters {
  page: number;
  pageSize: number;
  search?: string;
  categoryId?: string;
  tagId?: string;
  currency?: "ARS" | "USD" | "";
  entryType?: "expense" | "refund" | "";
  paymentMethod?: PaymentMethod | "";
  cardId?: string;
  expenseOrigin?: NonNullable<Expense["expense_origin"]> | "";
  usdSettlement?: NonNullable<Expense["usd_settlement"]> | "";
  status?: Expense["status"] | "";
  viewMode: "accrual" | "cash";
  dateFrom?: string;
  dateTo?: string;
}

export const EXPENSE_QUERY_KEYS = {
  expenses: ["expenses"] as const,
  expensesList: (filters: ExpenseFilters) => ["expenses", filters] as const,
  expenseDetail: (id: string) => ["expenses", "detail", id] as const,
  expenseSearch: (search: string) => ["expenses", "search", search] as const,
  suggestion: (concept: string) => ["expenses", "suggestion", concept] as const,
  preview: (payload: ExpensePreviewPayload | null) => ["expense-preview", payload] as const,
  categories: ["categories"] as const,
  tags: ["tags"] as const,
  templates: ["expense-templates"] as const,
};

function invalidateExpenseDependents(queryClient: ReturnType<typeof useQueryClient>) {
  void queryClient.invalidateQueries({ queryKey: EXPENSE_QUERY_KEYS.expenses });
  void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
  void queryClient.invalidateQueries({ queryKey: ["budgets"] });
  void queryClient.invalidateQueries({ queryKey: ["incomes"] });
  void queryClient.invalidateQueries({ queryKey: ["statistics"] });
  void queryClient.invalidateQueries({ queryKey: ["card-statements"] });
  void queryClient.invalidateQueries({ queryKey: ["due-dates"] });
  void queryClient.invalidateQueries({ queryKey: ["installment-plans"] });
}

export function useCategories() {
  return useQuery({
    queryKey: EXPENSE_QUERY_KEYS.categories,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/categories");
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudieron cargar las categorías."));
      }
      return data;
    },
  });
}

export function useTags() {
  return useQuery({
    queryKey: EXPENSE_QUERY_KEYS.tags,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/tags");
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudieron cargar las etiquetas."));
      }
      return data;
    },
  });
}

export function useExpenseTemplates() {
  return useQuery({
    queryKey: EXPENSE_QUERY_KEYS.templates,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/expense-templates");
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudieron cargar las plantillas."));
      }
      return data;
    },
  });
}

export function useExpenses(filters: ExpenseFilters) {
  return useQuery({
    queryKey: EXPENSE_QUERY_KEYS.expensesList(filters),
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/expenses", {
        params: {
          query: {
            page: filters.page,
            page_size: filters.pageSize,
            search: filters.search || undefined,
            category_id: filters.categoryId || undefined,
            tag_id: filters.tagId || undefined,
            currency: filters.currency || undefined,
            entry_type: filters.entryType || undefined,
            payment_method: filters.paymentMethod || undefined,
            card_id: filters.cardId || undefined,
            expense_origin: filters.expenseOrigin || undefined,
            usd_settlement: filters.usdSettlement || undefined,
            status: filters.status || undefined,
            view_mode: filters.viewMode,
            date_from: filters.dateFrom,
            date_to: filters.dateTo,
          },
        },
      });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudieron cargar los gastos."));
      }
      return data;
    },
  });
}

/** What the last expense with this concept had. Without a concept it does not ask. */
export function useExpenseSuggestion(concept: string) {
  return useQuery({
    queryKey: EXPENSE_QUERY_KEYS.suggestion(concept),
    enabled: concept !== "",
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/expenses/suggestion", {
        params: { query: { concept } },
      });
      if (error) {
        throw new Error(extractApiErrorMessage(error, "No se pudo buscar un gasto parecido."));
      }
      return data ?? null;
    },
  });
}

export function useExpenseDetail(expenseId: string) {
  return useQuery({
    queryKey: EXPENSE_QUERY_KEYS.expenseDetail(expenseId),
    enabled: Boolean(expenseId),
    retry: false,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/expenses/{expense_id}", {
        params: { path: { expense_id: expenseId } },
      });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo cargar el gasto."));
      }
      return data;
    },
  });
}

/** Expenses (not refunds) whose concept contains the text. An empty text searches nothing. */
export function useExpenseSearch(search: string) {
  return useQuery({
    queryKey: EXPENSE_QUERY_KEYS.expenseSearch(search),
    enabled: Boolean(search),
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/expenses", {
        params: { query: { search, entry_type: "expense", page: 1, page_size: 5 } },
      });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudieron buscar los gastos."));
      }
      return data;
    },
  });
}

/** Only these may differ for the previous amounts to stay on screen while the new ones load. */
const PREVIEW_FIELDS_KEEPING_AMOUNTS: ReadonlyArray<keyof ExpensePreviewPayload> = [
  "amount",
  "manual_exchange_rate",
  "expense_date",
  "enabled_charge_rule_ids",
];

function isSamePreviewContext(a: ExpensePreviewPayload, b: ExpensePreviewPayload): boolean {
  return (Object.keys(a) as Array<keyof ExpensePreviewPayload>).every(
    (key) => PREVIEW_FIELDS_KEEPING_AMOUNTS.includes(key) || a[key] === b[key],
  );
}

export function useExpensePreview(payload: ExpensePreviewPayload | null, enabled: boolean) {
  return useQuery({
    queryKey: EXPENSE_QUERY_KEYS.preview(payload),
    enabled: enabled && payload !== null,
    retry: false,
    placeholderData: (previousData, previousQuery) => {
      const previousPayload = previousQuery?.queryKey[1];
      return payload && previousPayload && isSamePreviewContext(payload, previousPayload)
        ? previousData
        : undefined;
    },
    queryFn: async () => {
      if (!payload) throw new Error("No hay un monto para calcular.");
      const { data, error } = await apiClient.POST("/api/v1/expenses/preview", { body: payload });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo calcular la vista previa."));
      }
      return data;
    },
  });
}

export function useCreateExpenseMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: ExpenseCreatePayload) => {
      const { data, error } = await apiClient.POST("/api/v1/expenses", { body: payload });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo registrar el gasto."));
      }
      return data;
    },
    onSuccess: () => {
      invalidateExpenseDependents(queryClient);
    },
  });
}

export function useUpdateExpenseMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: ExpenseUpdatePayload }) => {
      const { data, error } = await apiClient.PUT("/api/v1/expenses/{expense_id}", {
        params: { path: { expense_id: id } },
        body: payload,
      });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo actualizar el gasto."));
      }
      return data;
    },
    onSuccess: () => {
      invalidateExpenseDependents(queryClient);
    },
  });
}

export function useDeleteExpenseMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await apiClient.DELETE("/api/v1/expenses/{expense_id}", {
        params: { path: { expense_id: id } },
      });
      if (error) {
        throw new Error(extractApiErrorMessage(error, "No se pudo eliminar el gasto."));
      }
    },
    onSuccess: () => {
      invalidateExpenseDependents(queryClient);
    },
  });
}

export function useRestoreExpenseMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await apiClient.POST("/api/v1/expenses/{expense_id}/restore", {
        params: { path: { expense_id: id } },
      });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo recuperar el gasto."));
      }
      return data;
    },
    onSuccess: () => {
      invalidateExpenseDependents(queryClient);
    },
  });
}

export function useCreateTemplateMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: ExpenseTemplateCreatePayload) => {
      const { data, error } = await apiClient.POST("/api/v1/expense-templates", { body: payload });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo crear la plantilla."));
      }
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: EXPENSE_QUERY_KEYS.templates });
    },
  });
}

export function useUpdateTemplateMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: ExpenseTemplateUpdatePayload }) => {
      const { data, error } = await apiClient.PUT("/api/v1/expense-templates/{template_id}", {
        params: { path: { template_id: id } },
        body: payload,
      });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo guardar la plantilla."));
      }
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: EXPENSE_QUERY_KEYS.templates });
    },
  });
}

export function useDeleteTemplateMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await apiClient.DELETE("/api/v1/expense-templates/{template_id}", {
        params: { path: { template_id: id } },
      });
      if (error) {
        throw new Error(extractApiErrorMessage(error, "No se pudo eliminar la plantilla."));
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: EXPENSE_QUERY_KEYS.templates });
    },
  });
}
