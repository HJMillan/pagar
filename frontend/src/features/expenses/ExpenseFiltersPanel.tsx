import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import {
  EXPENSE_ORIGIN_LABELS,
  EXPENSE_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  USD_SETTLEMENT_LABELS,
  VIEW_MODE_TABS,
} from "@/config/tokens";
import {
  type ExpenseListFilters,
  type ExpensePeriod,
  getShownMonth,
} from "@/features/expenses/useExpenseFilters";
import { cn } from "@/lib/utils";
import { getMonthBounds } from "@/utils/format";

interface NamedItem {
  id: string;
  name: string;
}

interface ExpenseFiltersPanelProps {
  id: string;
  filters: ExpenseListFilters;
  onChange: (changes: Partial<ExpenseListFilters>) => void;
  categories: NamedItem[];
  tags: NamedItem[];
  cards: NamedItem[];
  /** On small screens it shows every filter, and on large ones the less used ones. */
  expanded: boolean;
}

const toOptions = (labels: Record<string, string>): NamedItem[] =>
  Object.entries(labels).map(([id, name]) => ({ id, name }));

export function ExpenseFiltersPanel({
  id,
  filters,
  onChange,
  categories,
  tags,
  cards,
  expanded,
}: ExpenseFiltersPanelProps) {
  const renderSelect = (
    field: keyof ExpenseListFilters,
    label: string,
    placeholder: string,
    options: NamedItem[],
  ) => (
    <Select
      aria-label={label}
      className="md:w-auto"
      value={filters[field]}
      onChange={(e) => onChange({ [field]: e.target.value })}
    >
      <option value="">{placeholder}</option>
      {options.map((option) => (
        <option key={option.id} value={option.id}>
          {option.name}
        </option>
      ))}
    </Select>
  );

  const handlePeriodChange = (period: ExpensePeriod) => {
    // The dates start at the month on screen, so the list does not jump
    const bounds = filters.period === "month" ? getMonthBounds(getShownMonth(filters)) : null;
    onChange({
      period,
      month: "",
      dateFrom: period === "range" ? (bounds?.from ?? "") : "",
      dateTo: period === "range" ? (bounds?.to ?? "") : "",
    });
  };

  return (
    <div
      id={id}
      className={cn("w-full grid-cols-2 gap-2 md:contents", expanded ? "grid" : "hidden")}
    >
      <Select
        aria-label="Filtrar por período"
        className="col-span-2 md:w-auto"
        value={filters.period}
        onChange={(e) => handlePeriodChange(e.target.value as ExpensePeriod)}
      >
        <option value="month">Un mes</option>
        <option value="range">Entre fechas</option>
        <option value="all">Todas las fechas</option>
      </Select>

      {filters.period === "month" ? (
        <Input
          aria-label="Filtrar por mes"
          type="month"
          className="col-span-2 md:w-52"
          value={getShownMonth(filters)}
          onChange={(e) => onChange({ month: e.target.value })}
        />
      ) : null}
      {filters.period === "range" ? (
        <>
          <Input
            aria-label="Desde"
            type="date"
            className="md:w-40"
            max={filters.dateTo || undefined}
            value={filters.dateFrom}
            onChange={(e) => onChange({ dateFrom: e.target.value })}
          />
          <Input
            aria-label="Hasta"
            type="date"
            className="md:w-40"
            min={filters.dateFrom || undefined}
            value={filters.dateTo}
            onChange={(e) => onChange({ dateTo: e.target.value })}
          />
        </>
      ) : null}

      <Select
        aria-label="Filtrar por vista"
        className="col-span-2 md:w-auto"
        value={filters.viewMode}
        onChange={(e) =>
          onChange({ viewMode: e.target.value as ExpenseListFilters["viewMode"] })
        }
      >
        {VIEW_MODE_TABS.map((view) => (
          <option key={view.id} value={view.id}>
            Vista: {view.label}
          </option>
        ))}
      </Select>

      {renderSelect("categoryId", "Filtrar por categoría", "Categoría", categories)}
      {renderSelect(
        "paymentMethod",
        "Filtrar por medio de pago",
        "Medio de pago",
        toOptions(PAYMENT_METHOD_LABELS),
      )}

      <div
        className={cn(
          "contents md:w-full md:flex-wrap md:gap-3",
          expanded ? "md:flex" : "md:hidden",
        )}
      >
        {renderSelect("tagId", "Filtrar por etiqueta", "Etiqueta", tags)}
        {cards.length > 0
          ? renderSelect("cardId", "Filtrar por tarjeta", "Tarjeta", cards)
          : null}
        {renderSelect(
          "status",
          "Filtrar por estado",
          "Estado",
          toOptions(EXPENSE_STATUS_LABELS),
        )}
        {renderSelect("entryType", "Filtrar por tipo de movimiento", "Tipo", [
          { id: "expense", name: "Solo gastos" },
          { id: "refund", name: "Solo reintegros" },
        ])}
        {renderSelect("currency", "Filtrar por moneda", "Moneda", [
          { id: "ARS", name: "ARS" },
          { id: "USD", name: "USD" },
        ])}
        {renderSelect(
          "expenseOrigin",
          "Filtrar por origen USD",
          "Origen USD",
          toOptions(EXPENSE_ORIGIN_LABELS),
        )}
        {renderSelect(
          "usdSettlement",
          "Filtrar por liquidación USD",
          "Liquidación USD",
          toOptions(USD_SETTLEMENT_LABELS),
        )}
      </div>
    </div>
  );
}
