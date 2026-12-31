import { useEffect, useState } from "react";
import { AlertTriangle, Download, FileSpreadsheet, FileText, TrendingDown, TrendingUp } from "lucide-react";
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
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { KpiGridSkeleton, PageSectionSkeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import {
  EXPENSE_ORIGIN_LABELS,
  getColorDotClass,
  PAYMENT_METHOD_LABELS,
} from "@/config/tokens";
import { useUserSettings } from "@/features/auth/useAuth";
import { useCards } from "@/features/cards/useCards";
import { useStatistics, type ViewMode } from "@/features/dashboard/useAnalytics";
import { useCategories } from "@/features/expenses/useExpenses";
import {
  useExportExpensesCsvMutation,
  useExportMonthlyExcelMutation,
  useExportMonthlyPdfMutation,
} from "@/features/reports/useReports";
import { cn } from "@/lib/utils";
import { formatArs, formatUsd, getCurrentMonthAr } from "@/utils/format";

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
  const [hasPickedView, setHasPickedView] = useState(false);
  const [reportMonth, setReportMonth] = useState(getCurrentMonthAr);
  const settingsQuery = useUserSettings();

  useEffect(() => {
    if (!hasPickedView && settingsQuery.data?.default_dashboard_view) {
      setViewMode(settingsQuery.data.default_dashboard_view);
    }
  }, [hasPickedView, settingsQuery.data?.default_dashboard_view]);

  const hasActiveFilters = Boolean(
    dateFrom ||
      dateTo ||
      categoryId ||
      currency ||
      paymentMethod ||
      expenseOrigin ||
      cardId ||
      search,
  );

  const clearFilters = () => {
    setDateFrom("");
    setDateTo("");
    setCategoryId("");
    setCurrency("");
    setPaymentMethod("");
    setExpenseOrigin("");
    setCardId("");
    setSearch("");
  };

  const [reportYearStr, reportMonthStr] = reportMonth.split("-");
  const reportYear = Number(reportYearStr) || Number(getCurrentMonthAr().slice(0, 4));
  const reportMonthNum = Number(reportMonthStr) || Number(getCurrentMonthAr().slice(5, 7));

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

  const exportCsv = useExportExpensesCsvMutation();
  const exportExcel = useExportMonthlyExcelMutation();
  const exportPdf = useExportMonthlyPdfMutation();

  const stats = statsQuery.data;
  const monthlyData = (stats?.monthly_evolution ?? []).map((p) => ({
    label: `${String(p.month).padStart(2, "0")}/${String(p.year).slice(-2)}`,
    ars: Number(p.ars_only_ars),
    usd: Number(p.usd_equivalent_ars),
  }));

  const yoy = stats?.year_over_year ?? null;
  const yoyDeltaNum = yoy ? Number(yoy.delta_ars) : 0;
  const topCategories = stats?.top_categories ?? [];
  const unusualIncreases = stats?.unusual_increases ?? [];

  const handleExportCsv = () => {
    exportCsv.mutate(
      {
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        categoryId: categoryId || undefined,
        currency,
        paymentMethod,
        expenseOrigin,
        cardId: cardId || undefined,
        search: search.trim() || undefined,
        viewMode,
      },
      {
        onSuccess: (res) => toast.success(`CSV descargado: ${res.filename}`),
        onError: (err) => toast.error(err.message),
      },
    );
  };

  const handleExportExcel = () => {
    exportExcel.mutate(
      { year: reportYear, month: reportMonthNum, viewMode },
      {
        onSuccess: (res) => toast.success(`Excel descargado: ${res.filename}`),
        onError: (err) => toast.error(err.message),
      },
    );
  };

  const handleExportPdf = () => {
    exportPdf.mutate(
      { year: reportYear, month: reportMonthNum, viewMode },
      {
        onSuccess: (res) => toast.success(`PDF descargado: ${res.filename}`),
        onError: (err) => toast.error(err.message),
      },
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Estadísticas</h1>
          <p className="text-sm text-muted-foreground">
            Análisis histórico, comparación interanual, alertas de aumento y exportación de informes.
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
              onClick={() => {
                setHasPickedView(true);
                setViewMode(option.id);
              }}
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

      {/* Reports & Export Card */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Informes y exportación</CardTitle>
          <CardDescription>
            Descargá tus gastos filtrados en CSV o el informe mensual completo en Excel (.xlsx) o
            PDF respetando el modo {viewMode === "cash" ? "Caja" : "Devengado"}.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="report-month">Período del informe mensual</Label>
              <Input
                id="report-month"
                type="month"
                className="w-44"
                value={reportMonth}
                onChange={(e) => {
                  if (e.target.value) setReportMonth(e.target.value);
                }}
              />
            </div>
            <Button
              type="button"
              variant="outline"
              disabled={exportExcel.isPending}
              onClick={handleExportExcel}
            >
              <FileSpreadsheet data-icon="inline-start" />
              Descargar Excel (.xlsx)
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={exportPdf.isPending}
              onClick={handleExportPdf}
            >
              <FileText data-icon="inline-start" />
              Descargar PDF
            </Button>
          </div>
          <Button
            type="button"
            disabled={exportCsv.isPending}
            onClick={handleExportCsv}
          >
            <Download data-icon="inline-start" />
            Exportar CSV filtrado
          </Button>
        </CardContent>
      </Card>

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
          {hasActiveFilters ? (
            <div className="flex items-end">
              <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
                Limpiar filtros
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {statsQuery.isPending ? (
        <div className="flex flex-col gap-6">
          <KpiGridSkeleton count={4} label="Calculando estadísticas..." />
          <PageSectionSkeleton rows={4} label="Cargando desglose..." />
        </div>
      ) : statsQuery.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{statsQuery.error.message}</AlertDescription>
        </Alert>
      ) : stats ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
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
                <CardDescription>Promedio diario</CardDescription>
                <CardTitle className="text-2xl">
                  <NumberOdometer value={formatArs(stats.daily_average_ars ?? "0.00")} />
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Sobre {stats.active_days ?? 0} días del período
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

          {/* YoY + Unusual Increases */}
          <div className="grid gap-4 lg:grid-cols-12">
            <Card className="lg:col-span-5">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Comparación interanual</CardTitle>
                <CardDescription>
                  {yoy
                    ? `${yoy.current_period_label} vs. ${yoy.previous_period_label}`
                    : "Período actual vs. año anterior."}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                {yoy ? (
                  <>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">Actual ({yoy.current_period_label})</span>
                      <span className="font-mono font-medium">
                        {formatArs(yoy.current_total_ars)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">Año anterior ({yoy.previous_period_label})</span>
                      <span className="font-mono">
                        {formatArs(yoy.previous_year_total_ars)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between border-t border-border pt-3">
                      <span className="text-sm font-medium">Variación YoY</span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm">
                          {formatArs(yoy.delta_ars)}
                        </span>
                        {yoy.delta_percentage !== null ? (
                          <Badge
                            variant={yoyDeltaNum > 0 ? "destructive" : "success"}
                            className="inline-flex items-center gap-1"
                          >
                            {yoyDeltaNum > 0 ? (
                              <TrendingUp className="size-3" />
                            ) : (
                              <TrendingDown className="size-3" />
                            )}
                            {yoy.delta_percentage}%
                          </Badge>
                        ) : (
                          <Badge variant="outline">Sin base previa</Badge>
                        )}
                      </div>
                    </div>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">Sin datos suficientes para comparar.</p>
                )}
              </CardContent>
            </Card>

            <Card className="lg:col-span-7">
              <CardHeader className="pb-3">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="size-4 text-warning" />
                  <div>
                    <CardTitle className="text-base">Detección de aumentos inusuales</CardTitle>
                    <CardDescription>
                      Categorías con suba de 25% o más respecto al promedio de los 3 meses previos.
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="flex flex-col gap-2">
                {unusualIncreases.length === 0 ? (
                  <p className="py-2 text-sm text-muted-foreground">
                    Sin aumentos inusuales detectados para el período seleccionado.
                  </p>
                ) : (
                  unusualIncreases.map((item) => (
                    <div
                      key={item.category_name}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 px-3 py-2 text-sm"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={cn("size-2 rounded-full", getColorDotClass(item.color_token))}
                        />
                        <span className="font-medium">{item.category_name}</span>
                        <Badge variant="destructive">+{item.increase_pct}%</Badge>
                      </div>
                      <span className="font-mono text-xs text-muted-foreground">
                        {formatArs(item.current_ars)} vs. prom. {formatArs(item.baseline_avg_ars)}
                      </span>
                    </div>
                  ))
                )}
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
                <CardTitle className="text-base">Top categorías y origen USD</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-5 text-sm">
                <div className="flex flex-col gap-3">
                  <span className="text-xs font-medium text-muted-foreground">
                    Top 5 categorías
                  </span>
                  {topCategories.length === 0 ? (
                    <span className="text-xs text-muted-foreground">Sin registros.</span>
                  ) : (
                    topCategories.map((cat) => (
                      <div key={cat.category_name} className="flex flex-col gap-1 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-2">
                            <span
                              className={cn(
                                "size-2 rounded-full",
                                getColorDotClass(cat.color_token),
                              )}
                            />
                            {cat.category_name}
                          </span>
                          <span className="font-mono">
                            {formatArs(cat.total_ars)} ({cat.percentage}%)
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                          <div
                            className={cn("h-full rounded-full", getColorDotClass(cat.color_token))}
                            style={{ width: `${Math.min(100, Number(cat.percentage))}%` }}
                          />
                        </div>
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
