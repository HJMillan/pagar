import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { EXPENSE_QUERY_KEYS } from "@/features/expenses/useExpenses";
import { apiClient, extractApiErrorMessage, type ApiErrorEnvelope } from "@/services/api/client";
import type { components } from "@/services/api/schema";

export type ViewMode = components["schemas"]["DashboardPeriod"]["view_mode"];
export type DashboardSummary = components["schemas"]["DashboardSummaryResponse"];
export type StatisticsSummary = components["schemas"]["StatisticsResponse"];
export interface CsvRowError {
  row: number;
  column: string;
  reason: string;
}
export type CsvImportResult = components["schemas"]["CsvImportResponse"];

export interface StatisticsFilters {
  dateFrom?: string;
  dateTo?: string;
  categoryId?: string;
  currency?: "ARS" | "USD" | "";
  paymentMethod?: "cash" | "debit" | "transfer_wallet" | "credit_card" | "";
  expenseOrigin?:
    | "local_usd"
    | "foreign_goods_travel"
    | "foreign_digital_service"
    | "foreign_game"
    | "exempt"
    | "";
  cardId?: string;
  search?: string;
  viewMode: ViewMode;
}

export class CsvImportApiError extends Error {
  rowErrors: CsvRowError[];

  constructor(message: string, rowErrors: CsvRowError[] = []) {
    super(message);
    this.name = "CsvImportApiError";
    this.rowErrors = rowErrors;
  }
}

export const ANALYTICS_QUERY_KEYS = {
  dashboard: (year: number, month: number, viewMode: ViewMode) =>
    ["dashboard", "summary", year, month, viewMode] as const,
  statistics: (filters: StatisticsFilters) => ["statistics", filters] as const,
};

export function useDashboardSummary(
  year: number,
  month: number,
  viewMode: ViewMode,
  enabled = true,
) {
  return useQuery({
    enabled,
    queryKey: ANALYTICS_QUERY_KEYS.dashboard(year, month, viewMode),
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/dashboard/summary", {
        params: {
          query: {
            year,
            month,
            view_mode: viewMode,
          },
        },
      });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo cargar el dashboard."));
      }
      return data;
    },
  });
}

export function useStatistics(filters: StatisticsFilters, enabled = true) {
  return useQuery({
    enabled,
    queryKey: ANALYTICS_QUERY_KEYS.statistics(filters),
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/statistics", {
        params: {
          query: {
            date_from: filters.dateFrom || undefined,
            date_to: filters.dateTo || undefined,
            category_id: filters.categoryId || undefined,
            currency: filters.currency || undefined,
            payment_method: filters.paymentMethod || undefined,
            expense_origin: filters.expenseOrigin || undefined,
            card_id: filters.cardId || undefined,
            search: filters.search || undefined,
            view_mode: filters.viewMode,
          },
        },
      });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudieron cargar las estadísticas."));
      }
      return data;
    },
  });
}

export function useImportCsvMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (file: File) => {
      const formData = new FormData();
      formData.append("file", file);

      const { data, error } = await apiClient.POST("/api/v1/expenses/import/csv", {
        body: formData as unknown as { file: string },
        bodySerializer: (body) => body as unknown as FormData,
      });
      if (error || !data) {
        const envelope = error as ApiErrorEnvelope | undefined;
        const rawErrors = envelope?.error?.details?.errors;
        const rowErrors = Array.isArray(rawErrors) ? (rawErrors as CsvRowError[]) : [];
        throw new CsvImportApiError(
          extractApiErrorMessage(error, "No se pudo importar el archivo CSV."),
          rowErrors,
        );
      }
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: EXPENSE_QUERY_KEYS.expenses });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      void queryClient.invalidateQueries({ queryKey: ["statistics"] });
      void queryClient.invalidateQueries({ queryKey: ["card-statements"] });
    },
  });
}
