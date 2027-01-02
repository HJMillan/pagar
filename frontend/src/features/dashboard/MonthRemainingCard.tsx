import { Link } from "react-router-dom";

import { NumberOdometer } from "@/components/motion/NumberOdometer";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ROUTES } from "@/config/routes";
import { type DashboardSummary } from "@/features/dashboard/useAnalytics";
import { cn } from "@/lib/utils";
import { formatArs } from "@/utils/format";

interface MonthRemainingCardProps {
  remaining: NonNullable<DashboardSummary["month_remaining"]>;
}

export function MonthRemainingCard({ remaining }: MonthRemainingCardProps) {
  const hasIncome = Number(remaining.income_ars) > 0;
  const withoutRate = remaining.recurring_without_rate_count;
  const lines = [
    { label: "Ingresos del mes", amount: remaining.income_ars },
    { label: "Pagado sin tarjeta", amount: remaining.paid_without_card_ars },
    { label: "Resúmenes que vencen", amount: remaining.card_statements_ars },
    { label: "Recurrentes pendientes", amount: remaining.pending_recurring_ars },
  ];
  // A new account has nothing to show yet
  if (withoutRate === 0 && lines.every((line) => Number(line.amount) === 0)) return null;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardDescription>Te queda este mes</CardDescription>
        {hasIncome ? (
          <CardTitle
            className={cn("text-3xl", Number(remaining.remaining_ars) < 0 && "text-destructive")}
          >
            <NumberOdometer value={formatArs(remaining.remaining_ars)} />
          </CardTitle>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base">
              Cargá tus ingresos del mes para saber cuánto te queda
            </CardTitle>
            <Link to={ROUTES.incomes} className={buttonVariants({ variant: "outline", size: "sm" })}>
              Cargar ingresos
            </Link>
          </div>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2 xl:grid-cols-4">
          {lines.map((line) => (
            <div
              key={line.label}
              className="flex flex-wrap items-baseline justify-between gap-x-3 sm:flex-col sm:justify-start"
            >
              <dt className="text-xs text-muted-foreground">{line.label}</dt>
              <dd className="font-semibold">
                <NumberOdometer value={formatArs(line.amount)} />
              </dd>
            </div>
          ))}
        </dl>
        {withoutRate > 0 ? (
          <p className="text-xs text-muted-foreground">
            {withoutRate === 1
              ? "No incluye un recurrente en dólares: todavía no hay cotización."
              : `No incluye ${withoutRate} recurrentes en dólares: todavía no hay cotización.`}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
