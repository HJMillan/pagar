import { useMutation } from "@tanstack/react-query";

import type { ViewMode } from "@/features/dashboard/useAnalytics";
import { apiClient, extractApiErrorMessage } from "@/services/api/client";

export interface ExportCsvFilters {
  dateFrom?: string;
  dateTo?: string;
  categoryId?: string;
  tagId?: string;
  currency?: "ARS" | "USD" | "";
  paymentMethod?: "cash" | "debit" | "transfer_wallet" | "credit_card" | "";
  expenseOrigin?:
    | "local_usd"
    | "foreign_goods_travel"
    | "foreign_digital_service"
    | "foreign_game"
    | "exempt"
    | "";
  usdSettlement?: "own_usd" | "ars_card" | "";
  status?: "scheduled" | "pending_confirmation" | "confirmed" | "paid" | "cancelled" | "";
  cardId?: string;
  entryType?: "expense" | "refund" | "";
  search?: string;
  viewMode: ViewMode;
}

export interface ExportMonthlyReportParams {
  year: number;
  month: number;
  viewMode: ViewMode;
}

export interface DownloadedReport {
  blob: Blob;
  filename: string;
}

function parseFilenameFromDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const match = header.match(/filename="?([^"]+)"?/i);
  return match?.[1] ?? fallback;
}

function isBlobLike(value: unknown): value is Blob {
  if (typeof Blob !== "undefined" && value instanceof Blob) {
    return true;
  }
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Blob).arrayBuffer === "function" &&
    typeof (value as Blob).size === "number" &&
    typeof (value as Blob).type === "string"
  );
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function useExportExpensesCsvMutation() {
  return useMutation({
    mutationFn: async (filters: ExportCsvFilters): Promise<DownloadedReport> => {
      const { data, error, response } = await apiClient.GET("/api/v1/reports/expenses.csv", {
        params: {
          query: {
            date_from: filters.dateFrom || undefined,
            date_to: filters.dateTo || undefined,
            category_id: filters.categoryId || undefined,
            tag_id: filters.tagId || undefined,
            currency: filters.currency || undefined,
            payment_method: filters.paymentMethod || undefined,
            expense_origin: filters.expenseOrigin || undefined,
            usd_settlement: filters.usdSettlement || undefined,
            status: filters.status || undefined,
            card_id: filters.cardId || undefined,
            entry_type: filters.entryType || undefined,
            search: filters.search || undefined,
            view_mode: filters.viewMode,
          },
        },
        parseAs: "blob",
      });
      if (error || !isBlobLike(data)) {
        throw new Error(extractApiErrorMessage(error, "No se pudo exportar el CSV."));
      }
      const fallback = `pagar-gastos-${filters.viewMode}.csv`;
      const filename = parseFilenameFromDisposition(
        response.headers.get("content-disposition"),
        fallback,
      );
      triggerBlobDownload(data, filename);
      return { blob: data, filename };
    },
  });
}

export function useExportMonthlyExcelMutation() {
  return useMutation({
    mutationFn: async (params: ExportMonthlyReportParams): Promise<DownloadedReport> => {
      const { data, error, response } = await apiClient.GET("/api/v1/reports/monthly.xlsx", {
        params: {
          query: {
            year: params.year,
            month: params.month,
            view_mode: params.viewMode,
          },
        },
        parseAs: "blob",
      });
      if (error || !isBlobLike(data)) {
        throw new Error(extractApiErrorMessage(error, "No se pudo generar el Excel."));
      }
      const fallback = `pagar-informe-${params.year}-${String(params.month).padStart(2, "0")}-${params.viewMode}.xlsx`;
      const filename = parseFilenameFromDisposition(
        response.headers.get("content-disposition"),
        fallback,
      );
      triggerBlobDownload(data, filename);
      return { blob: data, filename };
    },
  });
}

export function useExportMonthlyPdfMutation() {
  return useMutation({
    mutationFn: async (params: ExportMonthlyReportParams): Promise<DownloadedReport> => {
      const { data, error, response } = await apiClient.GET("/api/v1/reports/monthly.pdf", {
        params: {
          query: {
            year: params.year,
            month: params.month,
            view_mode: params.viewMode,
          },
        },
        parseAs: "blob",
      });
      if (error || !isBlobLike(data)) {
        throw new Error(extractApiErrorMessage(error, "No se pudo generar el PDF."));
      }
      const fallback = `pagar-informe-${params.year}-${String(params.month).padStart(2, "0")}-${params.viewMode}.pdf`;
      const filename = parseFilenameFromDisposition(
        response.headers.get("content-disposition"),
        fallback,
      );
      triggerBlobDownload(data, filename);
      return { blob: data, filename };
    },
  });
}
