import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiClient, extractApiErrorMessage } from "@/services/api/client";
import type { components } from "@/services/api/schema";

export type IncomeResponse = components["schemas"]["IncomeResponse"];
export type IncomeSourceType = IncomeResponse["source_type"];
export type IncomePreviewRequest = components["schemas"]["IncomePreviewRequest"];
export type IncomePreviewResponse = components["schemas"]["IncomePreviewResponse"];
export type IncomeCreatePayload = components["schemas"]["IncomeCreateRequest"];
export type IncomeUpdatePayload = components["schemas"]["IncomeUpdateRequest"];
export type MonthlyBalanceResponse = components["schemas"]["MonthlyBalanceResponse"];
export type ViewMode = "accrual" | "cash";

export const INCOME_QUERY_KEYS = {
  all: ["incomes"] as const,
  list: (filters: Record<string, unknown>) => ["incomes", "list", filters] as const,
  balance: (year: number, month: number, viewMode: ViewMode) =>
    ["incomes", "balance", year, month, viewMode] as const,
};

export interface IncomeListFilters {
  year: number;
  month: number;
  page?: number;
  page_size?: number;
  currency?: "ARS" | "USD";
  source_type?: IncomeSourceType;
  search?: string;
}

export function useIncomes(filters: IncomeListFilters) {
  return useQuery({
    queryKey: INCOME_QUERY_KEYS.list(filters as unknown as Record<string, unknown>),
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/incomes", {
        params: {
          query: {
            year: filters.year,
            month: filters.month,
            page: filters.page ?? 1,
            page_size: filters.page_size ?? 20,
            currency: filters.currency,
            source_type: filters.source_type,
            search: filters.search?.trim() || undefined,
          },
        },
      });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudieron cargar los ingresos."));
      }
      return data;
    },
  });
}

export function useMonthlyBalance(
  year: number,
  month: number,
  viewMode: ViewMode,
  enabled = true,
) {
  return useQuery({
    enabled,
    queryKey: INCOME_QUERY_KEYS.balance(year, month, viewMode),
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/incomes/balance", {
        params: {
          query: { year, month, view_mode: viewMode },
        },
      });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo calcular el balance mensual."));
      }
      return data;
    },
  });
}

export function usePreviewIncomeMutation() {
  return useMutation({
    mutationFn: async (payload: IncomePreviewRequest) => {
      const { data, error } = await apiClient.POST("/api/v1/incomes/preview", { body: payload });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo calcular la vista previa."));
      }
      return data;
    },
  });
}

export function useCreateIncomeMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: IncomeCreatePayload) => {
      const { data, error } = await apiClient.POST("/api/v1/incomes", { body: payload });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo registrar el ingreso."));
      }
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: INCOME_QUERY_KEYS.all });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}

export function useUpdateIncomeMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      incomeId,
      payload,
    }: {
      incomeId: string;
      payload: IncomeUpdatePayload;
    }) => {
      const { data, error } = await apiClient.PUT("/api/v1/incomes/{income_id}", {
        params: { path: { income_id: incomeId } },
        body: payload,
      });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo actualizar el ingreso."));
      }
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: INCOME_QUERY_KEYS.all });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}

export function useDeleteIncomeMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (incomeId: string) => {
      const { error } = await apiClient.DELETE("/api/v1/incomes/{income_id}", {
        params: { path: { income_id: incomeId } },
      });
      if (error) {
        throw new Error(extractApiErrorMessage(error, "No se pudo eliminar el ingreso."));
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: INCOME_QUERY_KEYS.all });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}
