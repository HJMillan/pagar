import {
  type DueSourceType,
  type DueStatus,
  type RecurringExpenseResponse,
} from "@/features/due-dates/useDueDates";
import { formatArs, formatPercentAr, formatUsd } from "@/utils/format";

export interface CalendarFilters {
  monthValue: string;
  includeCompleted: boolean;
  sourceFilter: "all" | DueSourceType;
  selectedDay: string | null;
}

/** A recurring due date the user is about to register as a real expense. */
export interface GenerateTarget {
  id: string;
  title: string;
  amount: string;
  currency: "ARS" | "USD";
  dueDate: string;
}

export function getDueBadgeVariant(status: DueStatus) {
  if (status === "overdue") return "destructive" as const;
  if (status === "due_today" || status === "due_soon") return "secondary" as const;
  if (status === "completed") return "success" as const;
  return "outline" as const;
}

export function getDueDotClass(status: DueStatus) {
  if (status === "overdue") return "bg-destructive";
  if (status === "due_today") return "bg-warning";
  if (status === "due_soon") return "bg-category-3";
  if (status === "completed") return "bg-success";
  return "bg-category-1";
}

export function formatMoney(amount: string | null, currency: "ARS" | "USD" | null): string | null {
  if (!amount || !currency) return null;
  return currency === "USD" ? formatUsd(amount) : formatArs(amount);
}

/** Tells how the price changed in the last registered cycle, or null if it did not. */
export function describePriceChange({
  price_change: change,
  currency,
}: RecurringExpenseResponse): string | null {
  if (!change) return null;
  const isRise = !change.change_percentage.startsWith("-");
  const percentage = formatPercentAr(change.change_percentage.replace("-", ""));
  const previous = formatMoney(change.previous_amount, currency);
  const current = formatMoney(change.current_amount, currency);
  return `${isRise ? "Aumentó" : "Bajó"} ${percentage}: antes ${previous}, ahora ${current}`;
}

export function formatDaysLabel(daysUntil: number, status: DueStatus): string {
  if (status === "completed") return "Finalizado";
  if (daysUntil < 0) {
    const abs = Math.abs(daysUntil);
    return abs === 1 ? "Venció hace 1 día" : `Venció hace ${abs} días`;
  }
  if (daysUntil === 0) return "Vence hoy";
  if (daysUntil === 1) return "Vence mañana";
  return `En ${daysUntil} días`;
}

export function buildMonthGridCells(year: number, month: number): Array<string | null> {
  const firstDay = new Date(year, month - 1, 1);
  const daysInMonth = new Date(year, month, 0).getDate();
  const startWeekday = (firstDay.getDay() + 6) % 7; // Monday = 0
  const cells: Array<string | null> = [];
  for (let i = 0; i < startWeekday; i += 1) {
    cells.push(null);
  }
  for (let d = 1; d <= daysInMonth; d += 1) {
    cells.push(`${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
  }
  while (cells.length % 7 !== 0) {
    cells.push(null);
  }
  return cells;
}
