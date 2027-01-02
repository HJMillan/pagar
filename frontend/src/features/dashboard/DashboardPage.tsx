import { useState } from "react";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CalendarClock,
  Plus,
  ReceiptText,
  Target,
  Wallet,
} from "lucide-react";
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
import { buttonVariants } from "@/components/ui/button";
import { RefreshingRegion } from "@/components/ui/refreshing-region";
import { KpiGridSkeleton, PageSectionSkeleton } from "@/components/ui/skeleton";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { TabList } from "@/components/ui/tabs";
import { getExpensesPath, ROUTES } from "@/config/routes";
import {
  BUDGET_STATUS_LABELS,
  DUE_SOURCE_LABELS,
  DUE_STATUS_LABELS,
  ENTRY_TYPE_LABELS,
  EXPENSE_STATUS_LABELS,
  getColorBadgeClass,
  getColorCssVar,
  getColorDotClass,
  VIEW_MODE_HINTS,
  VIEW_MODE_TABS,
} from "@/config/tokens";
import { VerifyEmailNotice } from "@/features/auth/VerifyEmailNotice";
import { MonthRemainingCard } from "@/features/dashboard/MonthRemainingCard";
import { useDashboardSummary } from "@/features/dashboard/useAnalytics";
import { useViewMode } from "@/features/settings/useViewMode";
import { cn } from "@/lib/utils";
import {
  formatArs,
  formatDateAr,
  formatPercentAr,
  formatUsd,
  getCurrentMonthAr,
} from "@/utils/format";

export function DashboardPage() {
  const [monthValue, setMonthValue] = useState(getCurrentMonthAr);
  const { viewMode, setViewMode, isViewModeReady } = useViewMode();

  const [yearStr, monthStr] = monthValue.split("-");
  const year = Number(yearStr) || Number(getCurrentMonthAr().slice(0, 4));
  const month = Number(monthStr) || Number(getCurrentMonthAr().slice(5, 7));

  const shownMonth = `${year}-${String(month).padStart(2, "0")}`;

  const summaryQuery = useDashboardSummary(year, month, viewMode, isViewModeReady);
  const summary = summaryQuery.data;

  const deltaNum = summary ? Number(summary.previous_period_comparison.delta_ars) : 0;
  const deltaPct = summary?.previous_period_comparison.delta_percentage ?? null;

  const untilDay = summary?.previous_period_comparison.until_day ?? null;
  const comparedDays = untilDay === 1 ? "solo el día 1" : `del 1 al ${untilDay}`;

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
            Tus gastos, ingresos y próximos vencimientos del mes.
          </p>
          <p className="text-xs text-muted-foreground">{VIEW_MODE_HINTS[viewMode]}</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Input
            aria-label="Seleccionar período"
            type="month"
            className="min-w-56 flex-1 md:w-52 md:min-w-0 md:flex-none"
            value={monthValue}
            onChange={(e) => {
              if (e.target.value) {
                setMonthValue(e.target.value);
              }
            }}
          />

          <TabList
            ariaLabel="Modo de imputación del dashboard"
            items={VIEW_MODE_TABS}
            value={viewMode}
            onValueChange={setViewMode}
          />
        </div>
      </div>

      <VerifyEmailNotice />

      {summaryQuery.isPending ? (
        <div className="flex flex-col gap-6">
          <KpiGridSkeleton count={4} label="Cargando resumen..." />
          <PageSectionSkeleton rows={4} label="Cargando movimientos..." />
        </div>
      ) : summaryQuery.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{summaryQuery.error.message}</AlertDescription>
        </Alert>
      ) : summary ? (
        <RefreshingRegion
          busy={summaryQuery.isPlaceholderData}
          label="Actualizando resumen..."
          className="flex flex-col gap-6"
        >
          {summary.month_remaining ? (
            <MonthRemainingCard remaining={summary.month_remaining} />
          ) : null}

          {/* KPIs */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Total del mes</CardDescription>
                <CardTitle className="text-2xl xl:text-xl 2xl:text-2xl">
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
                    {formatPercentAr(deltaPct)} vs. mes anterior
                    {untilDay !== null ? ` (${comparedDays})` : ""}
                  </span>
                ) : untilDay !== null ? (
                  <span>Sin gastos para comparar en el mes anterior ({comparedDays})</span>
                ) : (
                  <span>Sin base comparable en mes anterior</span>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Gastos en pesos</CardDescription>
                <CardTitle className="text-2xl xl:text-xl 2xl:text-2xl">
                  <NumberOdometer value={formatArs(summary.totals.ars_only_expenses_ars)} />
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Los que hiciste directamente en pesos
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Gastos en dólares</CardDescription>
                <CardTitle className="text-2xl xl:text-xl 2xl:text-2xl">
                  <NumberOdometer value={formatUsd(summary.totals.usd_capital_usd)} />
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                En pesos: {formatArs(summary.totals.usd_equivalent_ars)}, con{" "}
                {formatArs(summary.totals.usd_taxes_ars)} de impuestos
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Movimientos del período</CardDescription>
                <CardTitle className="text-2xl xl:text-xl 2xl:text-2xl">
                  <NumberOdometer value={String(summary.totals.expense_count)} />
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Vista: {viewMode === "accrual" ? "Devengado" : "Caja"}
              </CardContent>
            </Card>
          </div>

          {/* Monthly Balance & Budget Alerts (v1.5) */}
          {summary.balance &&
          (summary.balance.income_count > 0 || summary.totals.expense_count > 0) ? (
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
                <div className="flex items-center gap-2">
                  <Wallet className="size-4 text-muted-foreground" />
                  <div>
                    <CardTitle className="text-base">Balance mensual</CardTitle>
                    <CardDescription>
                      Ingresos menos gastos ({viewMode === "accrual" ? "Devengado" : "Caja"}).
                    </CardDescription>
                  </div>
                </div>
                <Link
                  to={ROUTES.incomes}
                  className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "max-sm:-ml-3")}
                >
                  Gestionar ingresos
                </Link>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <div>
                  <p className="text-xs text-muted-foreground">Ingresos</p>
                  <p className="text-lg font-semibold text-success">
                    <NumberOdometer value={formatArs(summary.balance.total_income_ars)} />
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Gastos</p>
                  <p className="text-lg font-semibold">
                    <NumberOdometer value={formatArs(summary.balance.total_expenses_ars)} />
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Balance neto</p>
                  <p
                    className={cn(
                      "text-lg font-semibold",
                      Number(summary.balance.net_balance_ars) < 0
                        ? "text-destructive"
                        : "text-success",
                    )}
                  >
                    <NumberOdometer value={formatArs(summary.balance.net_balance_ars)} />
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Tasa de ahorro</p>
                  <p className="text-lg font-semibold">
                    <NumberOdometer
                      value={
                        summary.balance.savings_rate_pct !== null
                          ? formatPercentAr(summary.balance.savings_rate_pct)
                          : "—"
                      }
                    />
                  </p>
                </div>
              </CardContent>
            </Card>
          ) : null}

          {summary.budget_alerts && summary.budget_alerts.length > 0 ? (
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="size-4 text-destructive" />
                  <div>
                    <CardTitle className="text-base">Alertas de presupuesto</CardTitle>
                    <CardDescription>
                      Presupuestos que alcanzaron o superaron su umbral de aviso.
                    </CardDescription>
                  </div>
                </div>
                <Link
                  to={ROUTES.budgets}
                  className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "max-sm:-ml-3")}
                >
                  <Target data-icon="inline-start" />
                  Ver presupuestos
                </Link>
              </CardHeader>
              <CardContent className="flex flex-col gap-2">
                {summary.budget_alerts.map((alertItem) => (
                  <div
                    key={alertItem.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 px-3 py-2 text-sm"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-medium">
                        {alertItem.category ? alertItem.category.name : "Presupuesto general"}
                      </span>
                      <Badge
                        variant={alertItem.status === "exceeded" ? "destructive" : "secondary"}
                      >
                        {BUDGET_STATUS_LABELS[alertItem.status] ?? alertItem.status} (
                        {formatPercentAr(alertItem.spent_pct)})
                      </Badge>
                    </div>
                    <span className="font-mono text-xs text-muted-foreground">
                      {formatArs(alertItem.spent_ars)} / {formatArs(alertItem.limit_ars)}
                    </span>
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}

          {summary.upcoming_due_dates && summary.upcoming_due_dates.length > 0 ? (
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
                <div className="flex items-center gap-2">
                  <CalendarClock className="size-4 text-warning" />
                  <div>
                    <CardTitle className="text-base">Próximos vencimientos</CardTitle>
                    <CardDescription>
                      {summary.due_alerts_count === 1
                        ? "1 vencimiento vencido o próximo a vencer."
                        : `${summary.due_alerts_count} vencimientos vencidos o próximos a vencer.`}
                    </CardDescription>
                  </div>
                </div>
                <Link
                  to={ROUTES.dueDates}
                  className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "max-sm:-ml-3")}
                >
                  <CalendarClock data-icon="inline-start" />
                  Ver vencimientos
                </Link>
              </CardHeader>
              <CardContent className="flex flex-col gap-2">
                {summary.upcoming_due_dates.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 px-3 py-2 text-sm"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{item.title}</span>
                      <Badge variant="outline">
                        {DUE_SOURCE_LABELS[item.source_type] ?? item.source_type}
                      </Badge>
                      <Badge
                        variant={
                          item.due_status === "overdue"
                            ? "destructive"
                            : item.due_status === "due_today" || item.due_status === "due_soon"
                              ? "secondary"
                              : "outline"
                        }
                      >
                        {DUE_STATUS_LABELS[item.due_status] ?? item.due_status}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-3 font-mono text-xs text-muted-foreground">
                      <span>{formatDateAr(item.due_date)}</span>
                      {item.amount && item.currency ? (
                        <span className="text-foreground">
                          {item.currency === "USD"
                            ? formatUsd(item.amount)
                            : formatArs(item.amount)}
                        </span>
                      ) : null}
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}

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
                <Link to={ROUTES.expenses} className={buttonVariants()}>
                  <Plus data-icon="inline-start" />
                  Registrar mi primer gasto
                </Link>
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
              <Card className="xl:col-span-5">
                <CardHeader>
                  <CardTitle className="text-base">Distribución por categoría</CardTitle>
                  <CardDescription>Cuánto representa cada una en el total del mes.</CardDescription>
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
                          cursor={{ fill: "var(--accent)", opacity: 0.35 }}
                          formatter={(value) => formatArs(String(value ?? 0))}
                          contentStyle={{
                            backgroundColor: "var(--popover)",
                            borderColor: "var(--border)",
                            color: "var(--popover-foreground)",
                          }}
                          itemStyle={{ color: "var(--popover-foreground)" }}
                          labelStyle={{ color: "var(--muted-foreground)" }}
                        />
                        <Bar dataKey="total" name="Total" radius={[0, 6, 6, 0]}>
                          {categoryChartData.map((entry) => (
                            <Cell
                              key={entry.name}
                              fill={getColorCssVar(entry.colorToken)}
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
                            className={cn("size-2 shrink-0 rounded-full", getColorDotClass(cat.color_token))}
                          />
                          <span>{cat.category_name}</span>
                        </span>
                        <span className="font-mono text-muted-foreground">
                          {formatArs(cat.total_ars)} ({formatPercentAr(cat.percentage)})
                        </span>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>

              <Card className="xl:col-span-7">
                <CardHeader>
                  <CardTitle className="text-base">Evolución diaria</CardTitle>
                  <CardDescription>Total en pesos de cada día del mes.</CardDescription>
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
                          cursor={{ fill: "var(--accent)", opacity: 0.35 }}
                          formatter={(value) => formatArs(String(value ?? 0))}
                          contentStyle={{
                            backgroundColor: "var(--popover)",
                            borderColor: "var(--border)",
                            color: "var(--popover-foreground)",
                          }}
                          itemStyle={{ color: "var(--popover-foreground)" }}
                          labelStyle={{ color: "var(--muted-foreground)" }}
                        />
                        <Bar
                          dataKey="total"
                          name="Total"
                          fill="var(--category-1)"
                          radius={[4, 4, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </CardContent>
              </Card>

              <Card className="xl:col-span-7">
                <CardHeader>
                  <CardTitle className="text-base">Evolución últimos 6 meses</CardTitle>
                  <CardDescription>Gastos en pesos y gastos en dólares pasados a pesos.</CardDescription>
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
                          cursor={{ fill: "var(--accent)", opacity: 0.35 }}
                          formatter={(value) => formatArs(String(value ?? 0))}
                          contentStyle={{
                            backgroundColor: "var(--popover)",
                            borderColor: "var(--border)",
                            color: "var(--popover-foreground)",
                          }}
                          itemStyle={{ color: "var(--popover-foreground)" }}
                          labelStyle={{ color: "var(--muted-foreground)" }}
                        />
                        <Bar
                          dataKey="ars"
                          name="En pesos"
                          stackId="a"
                          fill="var(--category-2)"
                        />
                        <Bar
                          dataKey="usd"
                          name="En dólares (pasados a pesos)"
                          stackId="a"
                          fill="var(--category-1)"
                          radius={[4, 4, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </CardContent>
              </Card>

              <Card className="xl:col-span-5">
                <CardHeader className="flex flex-row items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">Gastos recientes</CardTitle>
                    <CardDescription>Últimos movimientos del período.</CardDescription>
                  </div>
                  <Link
                    to={getExpensesPath(shownMonth, viewMode)}
                    className={buttonVariants({ variant: "ghost", size: "sm" })}
                  >
                    Ver todos
                  </Link>
                </CardHeader>
                <CardContent className="flex flex-col gap-2">
                  {summary.recent_expenses.map((expense) => (
                    <Link
                      key={expense.id}
                      to={getExpensesPath(shownMonth, viewMode, expense.id)}
                      className="flex items-center justify-between gap-3 rounded-lg border border-border/60 px-3 py-2.5 text-sm transition-colors duration-150 hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate font-medium">{expense.concept}</span>
                          {expense.entry_type === "refund" ? (
                            <Badge variant="success" className="px-1.5 py-0 text-xs">
                              {ENTRY_TYPE_LABELS.refund}
                            </Badge>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                          <span className="font-mono tabular-nums">
                            {formatDateAr(expense.expense_date)}
                          </span>
                          {expense.category ? (
                            <Badge className={cn("px-1.5 py-0 text-xs", getColorBadgeClass(expense.category.color_token))}>
                              {expense.category.name}
                            </Badge>
                          ) : null}
                        </div>
                      </div>
                      <div className="flex flex-col items-end whitespace-nowrap">
                        <span
                          className={cn(
                            "font-mono font-medium tabular-nums",
                            expense.entry_type === "refund" && "text-success",
                          )}
                        >
                          {expense.entry_type === "refund" ? "- " : ""}
                          {formatArs(expense.total_ars)}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {EXPENSE_STATUS_LABELS[expense.status] ?? expense.status}
                        </span>
                      </div>
                    </Link>
                  ))}
                </CardContent>
              </Card>
            </div>
          )}
        </RefreshingRegion>
      ) : null}
    </div>
  );
}
