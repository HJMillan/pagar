import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { NumberOdometer } from "@/components/motion/NumberOdometer";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  EXPENSE_ORIGIN_LABELS,
  getColorDotClass,
  PAYMENT_METHOD_LABELS,
} from "@/config/tokens";
import { useCards } from "@/features/cards/useCards";
import { useStatistics, type ViewMode } from "@/features/dashboard/useAnalytics";
import { useCategories } from "@/features/expenses/useExpenses";
import { cn } from "@/lib/utils";
import { formatArs, formatUsd } from "@/utils/format";

const SELECT_CLASS_NAME =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function StatisticsPage() {
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [currency, setCurrency] = useState<"ARS" | "USD" | "">("");
  const [paymentMethod, setPaymentMethod] = useState<
    "cash" | "debit" | "transfer_wallet" | "credit_card" | ""
  >("");
  const [expenseOrigin, setExpenseOrigin] = useState<
    "local_usd" | "foreign_goods_travel" | "foreign_digital_service" | "exempt" | ""
  >("");
  const [cardId, setCardId] = useState("");
  const [search, setSearch] = useState("");
  const [viewMode, setViewMode] = useState<ViewMode>("accrual");

  const categoriesQuery = useCategories();
  const cardsQuery = useCards();
  const statsQuery = useStatistics({
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
    categoryId: categoryId || undefined,
    currency,
    paymentMethod,
    expenseOrigin,
    cardId: cardId || undefined,
    search: search.trim() || undefined,
    viewMode,
  });

  const stats = statsQuery.data;
  const monthlyData = (stats?.monthly_evolution ?? []).map((p) => ({
    label: `${String(p.month).padStart(2, "0")}/${String(p.year).slice(-2)}`,
    ars: Number(p.ars_only_ars),
    usd: Number(p.usd_equivalent_ars),
  }));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Estadísticas</h1>
          <p className="text-sm text-muted-foreground">
            Análisis histórico filtrable por fecha, categoría, moneda, origen USD y tarjeta.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Modo de imputación de estadísticas"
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

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Filtros</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="stats-from">Desde</Label>
            <Input
              id="stats-from"
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="stats-to">Hasta</Label>
            <Input
              id="stats-to"
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="stats-category">Categoría</Label>
            <select
              id="stats-category"
              className={SELECT_CLASS_NAME}
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
            >
              <option value="">Todas</option>
              {(categoriesQuery.data ?? []).map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="stats-currency">Moneda</Label>
            <select
              id="stats-currency"
              className={SELECT_CLASS_NAME}
              value={currency}
              onChange={(e) => setCurrency(e.target.value as "ARS" | "USD" | "")}
            >
              <option value="">Todas</option>
              <option value="ARS">ARS</option>
              <option value="USD">USD</option>
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="stats-method">Medio de pago</Label>
            <select
              id="stats-method"
              className={SELECT_CLASS_NAME}
              value={paymentMethod}
              onChange={(e) =>
                setPaymentMethod(
                  e.target.value as "cash" | "debit" | "transfer_wallet" | "credit_card" | "",
                )
              }
            >
              <option value="">Todos</option>
              {Object.entries(PAYMENT_METHOD_LABELS).map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="stats-origin">Origen USD</Label>
            <select
              id="stats-origin"
              className={SELECT_CLASS_NAME}
              value={expenseOrigin}
              onChange={(e) =>
                setExpenseOrigin(
                  e.target.value as
                    | "local_usd"
                    | "foreign_goods_travel"
                    | "foreign_digital_service"
                    | "exempt"
                    | "",
                )
              }
            >
              <option value="">Todos</option>
              {Object.entries(EXPENSE_ORIGIN_LABELS).map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="stats-card">Tarjeta</Label>
            <select
              id="stats-card"
              className={SELECT_CLASS_NAME}
              value={cardId}
              onChange={(e) => setCardId(e.target.value)}
            >
              <option value="">Todas</option>
              {(cardsQuery.data ?? []).map((card) => (
                <option key={card.id} value={card.id}>
                  {card.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="stats-search">Buscar concepto</Label>
            <Input
              id="stats-search"
              placeholder="Ej. Steam"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      {statsQuery.isPending ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Calculando estadísticas...</p>
      ) : statsQuery.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{statsQuery.error.message}</AlertDescription>
        </Alert>
      ) : stats ? (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Total equivalente (ARS)</CardDescription>
                <CardTitle className="text-2xl">
                  <NumberOdometer value={formatArs(stats.totals.total_equivalent_ars)} />
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                {stats.totals.expense_count} movimientos filtrados
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Capital USD</CardDescription>
                <CardTitle className="text-2xl">
                  <NumberOdometer value={formatUsd(stats.totals.usd_capital_usd)} />
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Impuestos ARS: {formatArs(stats.totals.usd_taxes_ars)}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>ARS puros</CardDescription>
                <CardTitle className="text-2xl">
                  <NumberOdometer value={formatArs(stats.totals.ars_only_expenses_ars)} />
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Equiv. USD: {formatArs(stats.totals.usd_equivalent_ars)}
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-12">
            <Card className="lg:col-span-7">
              <CardHeader>
                <CardTitle className="text-base">Evolución mensual</CardTitle>
                <CardDescription>ARS puros vs. equivalente en USD por período.</CardDescription>
              </CardHeader>
              <CardContent>
                {monthlyData.length === 0 ? (
                  <p className="py-10 text-center text-sm text-muted-foreground">
                    Sin datos para los filtros seleccionados.
                  </p>
                ) : (
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={monthlyData}>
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
                        <Bar dataKey="ars" name="ARS" stackId="a" fill="var(--category-2)" />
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
                )}
              </CardContent>
            </Card>

            <Card className="lg:col-span-5">
              <CardHeader>
                <CardTitle className="text-base">Desglose por categoría y origen USD</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-5 text-sm">
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-medium text-muted-foreground">Categorías</span>
                  {stats.by_category.length === 0 ? (
                    <span className="text-xs text-muted-foreground">Sin registros.</span>
                  ) : (
                    stats.by_category.map((cat) => (
                      <div key={cat.category_name} className="flex items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-2">
                          <span className={cn("size-2 rounded-full", getColorDotClass(cat.color_token))} />
                          {cat.category_name}
                        </span>
                        <span className="font-mono">
                          {formatArs(cat.total_ars)} ({cat.percentage}%)
                        </span>
                      </div>
                    ))
                  )}
                </div>

                <div className="flex flex-col gap-2 border-t border-border pt-4">
                  <span className="text-xs font-medium text-muted-foreground">Origen fiscal USD</span>
                  {stats.by_origin.length === 0 ? (
                    <span className="text-xs text-muted-foreground">Sin gastos en USD.</span>
                  ) : (
                    stats.by_origin.map((row) => (
                      <div
                        key={row.expense_origin}
                        className="flex items-center justify-between gap-2 text-xs"
                      >
                        <Badge variant="outline">
                          {EXPENSE_ORIGIN_LABELS[row.expense_origin] ?? row.expense_origin}
                        </Badge>
                        <span className="font-mono">
                          {formatUsd(row.total_usd_capital)} · {formatArs(row.total_ars)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        </>
      ) : null}
    </div>
  );
}
