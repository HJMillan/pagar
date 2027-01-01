import { useState } from "react";
import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  type Expense,
  useExpenseDetail,
  useExpenseSearch,
} from "@/features/expenses/useExpenses";
import { formatArs, formatDateAr, formatUsd } from "@/utils/format";
import { useDebouncedValue } from "@/utils/useDebouncedValue";

const MIN_SEARCH_LENGTH = 2;

interface ParentExpenseFieldProps {
  /** Id of the linked expense, or an empty string. */
  value: string;
  onChange: (expenseId: string) => void;
  /** The expense being edited cannot be its own original. */
  excludedId?: string;
}

function describe(expense: Expense): string {
  const amount =
    expense.currency === "USD" ? formatUsd(expense.amount) : formatArs(expense.amount);
  return `${formatDateAr(expense.expense_date)} · ${amount}`;
}

/** Links a refund to the expense it gives back, found by its concept. */
export function ParentExpenseField({ value, onChange, excludedId }: ParentExpenseFieldProps) {
  const [search, setSearch] = useState("");
  // Choosing or removing replaces the focused control, so focus moves to the one that appears.
  const [hasInteracted, setHasInteracted] = useState(false);
  const term = useDebouncedValue(search.trim(), 250);
  const canSearch = !value && term.length >= MIN_SEARCH_LENGTH;
  const searchQuery = useExpenseSearch(canSearch ? term : "");
  const detailQuery = useExpenseDetail(value);

  const select = (expenseId: string) => {
    setSearch("");
    setHasInteracted(true);
    onChange(expenseId);
  };

  if (value) {
    const parent = detailQuery.data;
    return (
      <div className="flex flex-col gap-2 sm:col-span-2">
        <span className="text-sm font-medium">Gasto original</span>
        <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-secondary/40 py-1 pl-3 pr-1 text-sm">
          <span className="flex min-w-0 flex-col">
            {parent ? (
              <>
                <span className="truncate font-medium">{parent.concept}</span>
                <span className="text-xs text-muted-foreground">{describe(parent)}</span>
              </>
            ) : (
              <span className="text-muted-foreground">
                {detailQuery.isError ? "El gasto original ya no está disponible." : "Cargando..."}
              </span>
            )}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            autoFocus={hasInteracted}
            aria-label="Quitar gasto original"
            onClick={() => select("")}
          >
            <X />
          </Button>
        </div>
      </div>
    );
  }

  const results = (searchQuery.data?.items ?? []).filter((item) => item.id !== excludedId);
  const hiddenCount = (searchQuery.data?.total ?? 0) - (searchQuery.data?.items.length ?? 0);

  return (
    <div className="flex flex-col gap-2 sm:col-span-2">
      <Label htmlFor="expense-parent-search">Gasto original (opcional)</Label>
      <Input
        id="expense-parent-search"
        type="search"
        autoComplete="off"
        autoFocus={hasInteracted}
        placeholder="Buscá por concepto"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        onKeyDown={(event) => {
          // Enter searches; it must not save the form halfway
          if (event.key === "Enter") event.preventDefault();
        }}
      />
      {canSearch ? (
        <>
          {results.length > 0 ? (
            <ul
              aria-label="Gastos encontrados"
              className="flex flex-col divide-y divide-border overflow-hidden rounded-md border border-border"
            >
              {results.map((expense) => (
                <li key={expense.id}>
                  <button
                    type="button"
                    onClick={() => select(expense.id)}
                    className="flex min-h-11 w-full flex-col justify-center px-3 py-1.5 text-left text-sm transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    <span className="w-full truncate font-medium">{expense.concept}</span>
                    <span className="text-xs text-muted-foreground">{describe(expense)}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <p role="status" className="text-xs text-muted-foreground">
            {searchQuery.isError
              ? searchQuery.error.message
              : searchQuery.isPending
                ? "Buscando..."
                : results.length === 0
                  ? "No hay gastos con ese concepto."
                  : hiddenCount > 0
                    ? `Hay ${hiddenCount} más. Escribí algo más específico para encontrarlos.`
                    : null}
          </p>
        </>
      ) : null}
    </div>
  );
}
