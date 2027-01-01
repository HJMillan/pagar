import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import type { ViewMode } from "@/features/dashboard/useAnalytics";
import type { Expense, ExpenseFilters, PaymentMethod } from "@/features/expenses/useExpenses";
import { formatDateAr, formatMonthAr, getCurrentMonthAr, getMonthBounds } from "@/utils/format";

export type ExpensePeriod = "month" | "range" | "all";

export interface ExpenseListFilters {
  search: string;
  period: ExpensePeriod;
  /** "2026-12", or empty for the current month. */
  month: string;
  dateFrom: string;
  dateTo: string;
  viewMode: ViewMode;
  categoryId: string;
  tagId: string;
  currency: "ARS" | "USD" | "";
  paymentMethod: PaymentMethod | "";
  cardId: string;
  entryType: "expense" | "refund" | "";
  expenseOrigin: NonNullable<Expense["expense_origin"]> | "";
  usdSettlement: NonNullable<Expense["usd_settlement"]> | "";
  status: Expense["status"] | "";
}

export const DEFAULT_EXPENSE_FILTERS: ExpenseListFilters = {
  search: "",
  period: "month",
  month: "",
  dateFrom: "",
  dateTo: "",
  viewMode: "accrual",
  categoryId: "",
  tagId: "",
  currency: "",
  paymentMethod: "",
  cardId: "",
  entryType: "",
  expenseOrigin: "",
  usdSettlement: "",
  status: "",
};

/** Lives in the query cache because signing in or out empties it. */
const LAST_FILTERS_KEY = ["expense-list-filters"] as const;

/** The list filters. They are kept when the person goes to another screen and comes back. */
export function useExpenseFilters() {
  const queryClient = useQueryClient();
  const [filters, setFilters] = useState<ExpenseListFilters>(
    () => queryClient.getQueryData(LAST_FILTERS_KEY) ?? DEFAULT_EXPENSE_FILTERS,
  );

  useEffect(() => {
    queryClient.setQueryDefaults(LAST_FILTERS_KEY, { gcTime: Infinity });
    queryClient.setQueryData(LAST_FILTERS_KEY, filters);
  }, [queryClient, filters]);

  return [filters, setFilters] as const;
}

export function getShownMonth(filters: ExpenseListFilters): string {
  return filters.month || getCurrentMonthAr();
}

function getDateRange(filters: ExpenseListFilters): { from?: string; to?: string } {
  if (filters.period === "month") return getMonthBounds(getShownMonth(filters));
  if (filters.period === "range") {
    return { from: filters.dateFrom || undefined, to: filters.dateTo || undefined };
  }
  return {};
}

/** What the list and the CSV export ask for, so that the file matches the screen. */
export function toExpenseQuery(
  filters: ExpenseListFilters,
  search: string,
): Omit<ExpenseFilters, "page" | "pageSize"> {
  const { from, to } = getDateRange(filters);
  return {
    search: search.trim() || undefined,
    dateFrom: from,
    dateTo: to,
    viewMode: filters.viewMode,
    categoryId: filters.categoryId || undefined,
    tagId: filters.tagId || undefined,
    currency: filters.currency,
    paymentMethod: filters.paymentMethod,
    cardId: filters.cardId || undefined,
    entryType: filters.entryType,
    expenseOrigin: filters.expenseOrigin,
    usdSettlement: filters.usdSettlement,
    status: filters.status,
  };
}

/** Active filters besides the search box, which is always in sight. The period counts as one. */
export function countActiveFilters(filters: ExpenseListFilters): number {
  const isOtherPeriod =
    filters.period !== "month" || getShownMonth(filters) !== getCurrentMonthAr();
  return [
    isOtherPeriod,
    filters.viewMode !== DEFAULT_EXPENSE_FILTERS.viewMode,
    filters.categoryId,
    filters.tagId,
    filters.currency,
    filters.paymentMethod,
    filters.cardId,
    filters.entryType,
    filters.expenseOrigin,
    filters.usdSettlement,
    filters.status,
  ].filter(Boolean).length;
}

/** Ends the sentence "3 gastos encontrados ...". */
export function describePeriod(filters: ExpenseListFilters): string {
  if (filters.period === "month") return `en ${formatMonthAr(getShownMonth(filters))}`;
  const { from, to } = getDateRange(filters);
  if (from && to) return `del ${formatDateAr(from)} al ${formatDateAr(to)}`;
  if (from) return `desde el ${formatDateAr(from)}`;
  if (to) return `hasta el ${formatDateAr(to)}`;
  return "en todas las fechas";
}
