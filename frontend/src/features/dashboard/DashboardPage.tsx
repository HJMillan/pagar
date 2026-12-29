import { useState } from "react";
import { ArrowDownRight, ArrowUpRight, Plus, ReceiptText } from "lucide-react";
import { Link } from "react-router-dom";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { NumberOdometer } from "@/components/motion/NumberOdometer";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ROUTES } from "@/config/routes";
import {
  EXPENSE_STATUS_LABELS,
  getColorBadgeClass,
  getColorDotClass,
} from "@/config/tokens";
import { useDashboardSummary, type ViewMode } from "@/features/dashboard/useAnalytics";
import { cn } from "@/lib/utils";
import { formatArs, formatDateAr, formatUsd } from "@/utils/format";

function getCurrentMonthValue(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export function DashboardPage() {
  const [monthValue, setMonthValue] = useState(getCurrentMonthValue);
  const [viewMode, setViewMode] = useState<ViewMode>("accrual");

  const [yearStr, monthStr] = monthValue.split("-");
  const year = Number(yearStr) || new Date().getFullYear();
  const month = Number(monthStr) || new Date().getMonth() + 1;

  const summaryQuery = useDashboardSummary(year, month, viewMode);
  const summary = summaryQuery.data;

  const deltaNum = summary ? Number(summary.previous_period_comparison.delta_ars) : 0;
  const deltaPct = summary?.previous_period_comparison.delta_percentage ?? null;

  const categoryChartData = (summary?.by_category ?? []).map((item) => ({
    name: item.category_name,
    total: Number(item.total_ars),
    colorToken: item.color_token,
  }));

  const dailyChartData = (summary?.daily_evolution ?? []).map((point) => ({
    day: String(point.day),
    total: Number(point.total_ars),
  }));

  const monthlyChartData = (summary?.monthly_evolution ?? []).map((point) => ({
    label: `${String(point.month).padStart(2, "0")}/${String(point.year).slice(-2)}`,
    ars: Number(point.ars_only_ars),
    usd: Number(point.usd_equivalent_ars),
  }));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
          <p className="text-sm text-muted-foreground">
            Resumen mensual sincronizado al centavo con tus movimientos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Input
            aria-label="Seleccionar período"
            type="month"
            className="w-44"
            value={monthValue}
            onChange={(e) => {
              if (e.target.value) {
                setMonthValue(e.target.value);
              }
            }}
          />

          <div
            role="tablist"
            aria-label="Modo de imputación del dashboard"
            className="inline-flex rounded-lg border border-border bg-secondary/40 p-1"
          >
            {(
              [
                { id: "accrual", label: "Devengado" },
                { id: "cash", label: "Caja" },
              ] as const
            ).map((option) => (
              <button
                key={option.id}
                type="button"
                role="tab"
                aria-selected={viewMode === option.id}
                onClick={() => setViewMode(option.id)}
                className={cn(
                  "rounded-md px-3 py-1.5 text-xs font-medium transition-colors sm:text-sm",
                  viewMode === option.id
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {summaryQuery.isPending ? (
        <p className="py-12 text-center text-sm text-muted-foreground">Cargando resumen...</p>
      ) : summaryQuery.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{summaryQuery.error.message}</AlertDescription>
        </Alert>
      ) : summary ? (
        <>
          {/* KPIs */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Total equivalente (ARS)</CardDescription>
                <CardTitle className="text-2xl">
                  <NumberOdometer value={formatArs(summary.totals.total_equivalent_ars)} />
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                {deltaPct !== null ? (
                  <span className="inline-flex items-center gap-1">
                    {deltaNum >= 0 ? (
                      <ArrowUpRight className="size-3.5 text-destructive" />
                    ) : (
                      <ArrowDownRight className="size-3.5 text-success" />
                    )}
                    {deltaPct}% vs. mes anterior
                  </span>
                ) : (
                  <span>Sin base comparable en mes anterior</span>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Gastos puros en ARS</CardDescription>
                <CardTitle className="text-2xl">
                  <NumberOdometer value={formatArs(summary.totals.ars_only_expenses_ars)} />
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Pesos sin conversión cambiaria
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Capital USD + Impuestos ARS</CardDescription>
                <CardTitle className="text-2xl">
                  <NumberOdometer value={formatUsd(summary.totals.usd_capital_usd)} />
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Impuestos: {formatArs(summary.totals.usd_taxes_ars)} · Equiv.:{" "}
                {formatArs(summary.totals.usd_equivalent_ars)}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Movimientos del período</CardDescription>
                <CardTitle className="text-2xl">
                  <NumberOdometer value={String(summary.totals.expense_count)} />
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Vista: {viewMode === "accrual" ? "Devengado" : "Caja"}
              </CardContent>
            </Card>
          </div>

          {summary.totals.expense_count === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center gap-4 py-12 text-center">
                <ReceiptText className="size-8 text-muted-foreground" />
                <div className="flex flex-col gap-1">
                  <p className="font-medium">No hay gastos registrados en este período</p>
                  <p className="text-sm text-muted-foreground">
                    Probá cambiar el mes o alternar entre Devengado y Caja.
                  </p>
                </div>
                <Link to={ROUTES.expenses}>
                  <Button>
                    <Plus data-icon="inline-start" />
                    Registrar mi primer gasto
                  </Button>
                </Link>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 lg:grid-cols-12">
              <Card className="lg:col-span-5">
                <CardHeader>
                  <CardTitle className="text-base">Distribución por categoría</CardTitle>
                  <CardDescription>Participación sobre el total equivalente en ARS.</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={categoryChartData} layout="vertical" margin={{ left: 16 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                        <XAxis type="number" hide />
                        <YAxis
                          type="category"
                          dataKey="name"
                          width={100}
                          tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
                        />
                        <Tooltip
                          formatter={(value) => formatArs(String(value ?? 0))}
                          contentStyle={{
                            backgroundColor: "var(--popover)",
                            borderColor: "var(--border)",
                            color: "var(--popover-foreground)",
                          }}
                        />
                        <Bar dataKey="total" radius={[0, 6, 6, 0]}>
                          {categoryChartData.map((entry) => (
                            <Cell
                              key={entry.name}
                              fill={`var(--${entry.colorToken})`}
                            />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="flex flex-col gap-1.5 text-xs">
                    {summary.by_category.map((cat) => (
                      <div key={cat.category_name} className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2">
                          <span
                            className={cn("size-2 rounded-full", getColorDotClass(cat.color_token))}
                          />
                          <span>{cat.category_name}</span>
                        </span>
                        <span className="font-mono text-muted-foreground">
                          {formatArs(cat.total_ars)} ({cat.percentage}%)
                        </span>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>

              <Card className="lg:col-span-7">
                <CardHeader>
                  <CardTitle className="text-base">Evolución diaria</CardTitle>
                  <CardDescription>Total equivalente en ARS por día del mes.</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={dailyChartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                        <XAxis
                          dataKey="day"
                          tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                        />
                        <YAxis hide />
                        <Tooltip
                          formatter={(value) => formatArs(String(value ?? 0))}
                          contentStyle={{
                            backgroundColor: "var(--popover)",
                            borderColor: "var(--border)",
                            color: "var(--popover-foreground)",
                          }}
                        />
                        <Bar
                          dataKey="total"
                          fill="var(--category-1)"
                          radius={[4, 4, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </CardContent>
              </Card>

              <Card className="lg:col-span-7">
                <CardHeader>
                  <CardTitle className="text-base">Evolución últimos 6 meses</CardTitle>
                  <CardDescription>Comparativa ARS puros vs. equivalente USD.</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={monthlyChartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                        <XAxis
                          dataKey="label"
                          tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
                        />
                        <YAxis hide />
                        <Tooltip
                          formatter={(value) => formatArs(String(value ?? 0))}
                          contentStyle={{
                            backgroundColor: "var(--popover)",
                            borderColor: "var(--border)",
                            color: "var(--popover-foreground)",
                          }}
                        />
                        <Bar
                          dataKey="ars"
                          name="ARS"
                          stackId="a"
                          fill="var(--category-2)"
                        />
                        <Bar
                          dataKey="usd"
                          name="USD equiv."
                          stackId="a"
                          fill="var(--category-1)"
                          radius={[4, 4, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </CardContent>
              </Card>

              <Card className="lg:col-span-5">
                <CardHeader className="flex flex-row items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">Gastos recientes</CardTitle>
                    <CardDescription>Últimos movimientos del período.</CardDescription>
                  </div>
                  <Link to={ROUTES.expenses}>
                    <Button variant="ghost" size="sm">
                      Ver todos
                    </Button>
                  </Link>
                </CardHeader>
                <CardContent className="flex flex-col gap-2">
                  {summary.recent_expenses.map((expense) => (
                    <div
                      key={expense.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-border/60 px-3 py-2.5 text-sm"
                    >
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <span className="truncate font-medium">{expense.concept}</span>
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                          <span>{formatDateAr(expense.expense_date)}</span>
                          {expense.category ? (
                            <Badge className={cn("px-1.5 py-0 text-xs", getColorBadgeClass(expense.category.color_token))}>
                              {expense.category.name}
                            </Badge>
                          ) : null}
                        </div>
                      </div>
                      <div className="flex flex-col items-end whitespace-nowrap">
                        <span className="font-medium">{formatArs(expense.total_ars)}</span>
                        <span className="text-xs text-muted-foreground">
                          {EXPENSE_STATUS_LABELS[expense.status] ?? expense.status}
                        </span>
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
