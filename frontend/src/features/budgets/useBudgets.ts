import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiClient, extractApiErrorMessage } from "@/services/api/client";
import type { components } from "@/services/api/schema";

export type BudgetStatusResponse = components["schemas"]["BudgetStatusResponse"];
export type BudgetsPeriodResponse = components["schemas"]["BudgetsPeriodResponse"];
export type BudgetCreatePayload = components["schemas"]["BudgetCreateRequest"];
export type BudgetUpdatePayload = components["schemas"]["BudgetUpdateRequest"];
export type ViewMode = "accrual" | "cash";

export const BUDGET_QUERY_KEYS = {
  all: ["budgets"] as const,
  period: (year: number, month: number, viewMode: ViewMode) =>
    ["budgets", year, month, viewMode] as const,
};

export function useBudgets(year: number, month: number, viewMode: ViewMode, enabled = true) {
  return useQuery({
    enabled,
    queryKey: BUDGET_QUERY_KEYS.period(year, month, viewMode),
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/budgets", {
        params: {
          query: { year, month, view_mode: viewMode },
        },
      });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudieron cargar los presupuestos."));
      }
      return data;
    },
  });
}

export function useCreateBudgetMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: BudgetCreatePayload) => {
      const { data, error } = await apiClient.POST("/api/v1/budgets", { body: payload });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo crear el presupuesto."));
      }
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: BUDGET_QUERY_KEYS.all });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}

export function useUpdateBudgetMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      budgetId,
      payload,
    }: {
      budgetId: string;
      payload: BudgetUpdatePayload;
    }) => {
      const { data, error } = await apiClient.PUT("/api/v1/budgets/{budget_id}", {
        params: { path: { budget_id: budgetId } },
        body: payload,
      });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo actualizar el presupuesto."));
      }
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: BUDGET_QUERY_KEYS.all });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}

export function useDeleteBudgetMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (budgetId: string) => {
      const { error } = await apiClient.DELETE("/api/v1/budgets/{budget_id}", {
        params: { path: { budget_id: budgetId } },
      });
      if (error) {
        throw new Error(extractApiErrorMessage(error, "No se pudo eliminar el presupuesto."));
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: BUDGET_QUERY_KEYS.all });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}

export function useCopyPreviousBudgetsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ targetYear, targetMonth }: { targetYear: number; targetMonth: number }) => {
      const { data, error } = await apiClient.POST("/api/v1/budgets/copy-previous", {
        body: { target_year: targetYear, target_month: targetMonth },
      });
      if (error || !data) {
        throw new Error(
          extractApiErrorMessage(error, "No se pudieron copiar los presupuestos del mes anterior."),
        );
      }
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: BUDGET_QUERY_KEYS.all });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}
