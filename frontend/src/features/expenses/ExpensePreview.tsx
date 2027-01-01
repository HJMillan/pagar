import { CalendarClock, RefreshCw } from "lucide-react";

import { NumberOdometer } from "@/components/motion/NumberOdometer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { RATE_SOURCE_LABELS } from "@/config/tokens";
import type { ExpensePreviewPayload } from "@/features/expenses/useExpenses";
import { useExpensePreview } from "@/features/expenses/useExpenses";
import { cn } from "@/lib/utils";
import { formatArs, formatDateAr, formatPercentAr, formatRateAr, formatUsd } from "@/utils/format";
import { useDebouncedValue } from "@/utils/useDebouncedValue";

/** Long enough to stay under the API limit of 120 previews per minute while typing. */
const TYPING_PAUSE_MS = 500;

interface ExpensePreviewProps {
  /** What to calculate, or null while the amount or the rate is not valid yet. */
  payload: ExpensePreviewPayload | null;
  enabledRuleIds: string[] | null;
  onEnabledRuleIdsChange: (ids: string[]) => void;
}

/** Amounts calculated by the backend, updated while the person fills in the form. */
export function ExpensePreview({
  payload,
  enabledRuleIds,
  onEnabledRuleIdsChange,
}: ExpensePreviewProps) {
  const typed = [payload?.amount, payload?.manual_exchange_rate, payload?.expense_date].join("|");
  const isTyping = useDebouncedValue(typed, TYPING_PAUSE_MS) !== typed;
  const preview = useExpensePreview(payload, !isTyping);
  const data = payload ? preview.data : undefined;

  if (payload && preview.error) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-secondary/40 p-4 text-sm">
        <span role="status">{preview.error.message}</span>
        <Button type="button" variant="outline" size="sm" onClick={() => void preview.refetch()}>
          <RefreshCw data-icon="inline-start" />
          Reintentar
        </Button>
      </div>
    );
  }

  if (!data) {
    return (
      <p className="rounded-lg border border-border bg-secondary/40 p-4 text-sm text-muted-foreground">
        {payload ? "Calculando..." : "Ingresá el monto para ver cómo queda tu gasto."}
      </p>
    );
  }

  const toggleRule = (ruleId: string) => {
    const current =
      enabledRuleIds ??
      data.charges.flatMap((c) => (c.enabled && c.charge_rule_id ? [c.charge_rule_id] : []));
    onEnabledRuleIdsChange(
      current.includes(ruleId) ? current.filter((id) => id !== ruleId) : [...current, ruleId],
    );
  };

  return (
    <div
      aria-busy={preview.isPlaceholderData}
      className={cn(
        "flex flex-col gap-3 rounded-lg border border-border bg-secondary/40 p-4 text-sm transition-opacity motion-reduce:transition-none",
        preview.isPlaceholderData && "opacity-60",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <span className="font-medium">Así queda tu gasto</span>
          <span className="text-xs text-muted-foreground">
            {data.exchange_rate && data.rate_date
              ? `Cotización base: ${formatRateAr(data.exchange_rate)} (${RATE_SOURCE_LABELS[data.rate_source ?? ""] ?? data.rate_source} · ${formatDateAr(data.rate_date)})`
              : `Base: ${formatArs(data.base_amount_ars)} · Impuestos: ${formatArs(data.charges_ars)}`}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data.is_fallback_date ? (
            <Badge variant="outline">
              <CalendarClock className="mr-1 size-3.5" />
              Última hábil
            </Badge>
          ) : null}
          <Badge variant="success" data-total>
            Total <NumberOdometer value={formatArs(data.total_ars)} />
          </Badge>
        </div>
      </div>

      {data.charges.length > 0 ? (
        <div className="flex flex-col gap-2 border-t border-border/60 pt-3">
          <span className="text-xs font-medium text-muted-foreground">
            Impuestos aplicables (activables por gasto)
          </span>
          {data.charges.map((charge) => (
            <label
              key={charge.charge_rule_id ?? charge.name}
              className="flex cursor-pointer items-center justify-between gap-3 rounded-md border border-border/60 bg-background/60 px-3 py-2 text-xs"
            >
              <span className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={
                    enabledRuleIds && charge.charge_rule_id
                      ? enabledRuleIds.includes(charge.charge_rule_id)
                      : charge.enabled
                  }
                  disabled={!charge.charge_rule_id}
                  onChange={() => {
                    if (charge.charge_rule_id) toggleRule(charge.charge_rule_id);
                  }}
                />
                <span>
                  {charge.name} ({formatPercentAr(charge.percentage)})
                </span>
              </span>
              <span className="font-mono font-medium whitespace-nowrap tabular-nums">
                {formatArs(charge.amount_ars)}
              </span>
            </label>
          ))}
        </div>
      ) : null}

      {data.currency === "USD" ? (
        <div className="grid gap-2 border-t border-border/60 pt-3 sm:grid-cols-3">
          <div className="flex flex-col gap-0.5 rounded-md bg-background/60 p-2.5">
            <span className="text-xs text-muted-foreground">Importe sin impuestos</span>
            <NumberOdometer
              value={
                data.real_cashflow.capital_currency === "USD"
                  ? formatUsd(data.real_cashflow.capital_amount)
                  : formatArs(data.real_cashflow.capital_amount)
              }
              className="font-semibold"
            />
          </div>
          <div className="flex flex-col gap-0.5 rounded-md bg-background/60 p-2.5">
            <span className="text-xs text-muted-foreground">Impuestos (ARS)</span>
            <NumberOdometer
              value={formatArs(data.real_cashflow.taxes_ars)}
              className="font-semibold"
            />
          </div>
          <div className="flex flex-col gap-0.5 rounded-md bg-background/60 p-2.5">
            <span className="text-xs text-muted-foreground">Total en pesos</span>
            <NumberOdometer value={formatArs(data.total_ars)} className="font-semibold" />
          </div>
        </div>
      ) : null}
    </div>
  );
}
