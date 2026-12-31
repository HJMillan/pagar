import { useEffect, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Calculator, Pencil, Plus, Trash2, Wallet, X } from "lucide-react";
import { AnimatePresence } from "motion/react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { DeleteCollapseItem } from "@/components/motion/DeleteCollapseItem";
import { NumberOdometer } from "@/components/motion/NumberOdometer";
import { SwipeActionRow } from "@/components/motion/SwipeActionRow";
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
import { INCOME_SOURCE_LABELS, RATE_SOURCE_LABELS } from "@/config/tokens";
import { useUserSettings } from "@/features/auth/useAuth";
import {
  useCreateIncomeMutation,
  useDeleteIncomeMutation,
  useIncomes,
  useMonthlyBalance,
  usePreviewIncomeMutation,
  useUpdateIncomeMutation,
  type IncomePreviewResponse,
  type IncomeResponse,
  type IncomeSourceType,
  type ViewMode,
} from "@/features/incomes/useIncomes";
import { cn } from "@/lib/utils";
import {
  MAX_EXCHANGE_RATE,
  formatArs,
  formatDateAr,
  formatRateAr,
  formatUsd,
  getCurrentMonthAr,
  getTodayArIso,
  isValidPositiveDecimal,
} from "@/utils/format";

const SELECT_CLASS_NAME =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const incomeSchema = z.object({
  concept: z.string().trim().min(1, "Ingresá un concepto.").max(160),
  source_type: z.enum(["salary", "freelance", "investment", "rental", "gift", "other"]),
  currency: z.enum(["ARS", "USD"]),
  amount: z
    .string()
    .trim()
    .refine((v) => isValidPositiveDecimal(v, 2), {
      message: "Ingresá un importe mayor a 0 con hasta 2 decimales.",
    }),
  income_date: z.string().min(10, "Elegí una fecha válida."),
  quote_kind: z.enum(["billete", "divisa"]),
  rate_side: z.enum(["buy", "sell"]),
  manual_exchange_rate: z
    .string()
    .trim()
    .refine((v) => v === "" || isValidPositiveDecimal(v, 4, MAX_EXCHANGE_RATE), {
      message: "Ingresá una cotización válida mayor a 0 (hasta 4 decimales).",
    }),
  notes: z.string().max(1000, "Las notas no pueden superar 1000 caracteres."),
});

type IncomeFormValues = z.infer<typeof incomeSchema>;

function normalizeNumericInput(raw: string): string {
  return raw.trim().replace(",", ".");
}

export function IncomesPage() {
  const [monthValue, setMonthValue] = useState(getCurrentMonthAr);
  const [viewMode, setViewMode] = useState<ViewMode>("accrual");
  const [hasPickedView, setHasPickedView] = useState(false);
  const [currencyFilter, setCurrencyFilter] = useState<"" | "ARS" | "USD">("");
  const [searchTerm, setSearchTerm] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<IncomeResponse | null>(null);
  const [preview, setPreview] = useState<IncomePreviewResponse | null>(null);
  const settingsQuery = useUserSettings();

  useEffect(() => {
    if (!hasPickedView && settingsQuery.data?.default_dashboard_view) {
      setViewMode(settingsQuery.data.default_dashboard_view);
    }
  }, [hasPickedView, settingsQuery.data?.default_dashboard_view]);

  const defaultCurrency = settingsQuery.data?.default_currency ?? "ARS";
  const defaultQuoteKind = settingsQuery.data?.default_quote_kind ?? "billete";
  const defaultRateSide = settingsQuery.data?.default_rate_side ?? "buy";

  const [yearStr, monthStr] = monthValue.split("-");
  const year = Number(yearStr) || Number(getCurrentMonthAr().slice(0, 4));
  const month = Number(monthStr) || Number(getCurrentMonthAr().slice(5, 7));

  const balanceQuery = useMonthlyBalance(year, month, viewMode);
  const incomesQuery = useIncomes({
    year,
    month,
    currency: currencyFilter || undefined,
    search: searchTerm || undefined,
  });

  const previewMutation = usePreviewIncomeMutation();
  const createMutation = useCreateIncomeMutation();
  const updateMutation = useUpdateIncomeMutation();
  const deleteMutation = useDeleteIncomeMutation();

  const {
    register,
    handleSubmit,
    watch,
    getValues,
    reset,
    formState: { errors },
  } = useForm<IncomeFormValues>({
    resolver: zodResolver(incomeSchema),
    defaultValues: {
      concept: "",
      source_type: "salary",
      currency: defaultCurrency,
      amount: "",
      income_date: getTodayArIso(),
      quote_kind: defaultQuoteKind,
      rate_side: defaultRateSide,
      manual_exchange_rate: "",
      notes: "",
    },
  });

  const watchedCurrency = watch("currency");

  const openNewForm = () => {
    setEditing(null);
    setPreview(null);
    reset({
      concept: "",
      source_type: "salary",
      currency: defaultCurrency,
      amount: "",
      income_date: getTodayArIso(),
      quote_kind: defaultQuoteKind,
      rate_side: defaultRateSide,
      manual_exchange_rate: "",
      notes: "",
    });
    setShowForm(true);
  };

  const openEditForm = (income: IncomeResponse) => {
    setEditing(income);
    setPreview(null);
    reset({
      concept: income.concept,
      source_type: income.source_type,
      currency: income.currency,
      amount: income.amount,
      income_date: income.income_date,
      quote_kind: income.quote_kind ?? "billete",
      rate_side: income.rate_side ?? "buy",
      manual_exchange_rate: income.is_manual_rate && income.exchange_rate ? income.exchange_rate : "",
      notes: income.notes ?? "",
    });
    setShowForm(true);
  };

  const handlePreview = async () => {
    const vals = getValues();
    const amountNorm = normalizeNumericInput(vals.amount);
    if (!amountNorm || Number(amountNorm) <= 0 || Number.isNaN(Number(amountNorm))) {
      toast.error("Ingresá un importe válido antes de calcular la vista previa.");
      return;
    }
    try {
      const manualNorm = normalizeNumericInput(vals.manual_exchange_rate);
      const data = await previewMutation.mutateAsync({
        amount: amountNorm,
        currency: vals.currency,
        income_date: vals.income_date,
        quote_kind: vals.currency === "USD" ? vals.quote_kind : null,
        rate_side: vals.currency === "USD" ? vals.rate_side : null,
        manual_exchange_rate: vals.currency === "USD" && manualNorm ? manualNorm : null,
      });
      setPreview(data);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo calcular la vista previa.");
    }
  };

  const onSubmit = async (values: IncomeFormValues) => {
    const manualNorm = normalizeNumericInput(values.manual_exchange_rate);
    const payload = {
      concept: values.concept.trim(),
      source_type: values.source_type as IncomeSourceType,
      currency: values.currency,
      amount: normalizeNumericInput(values.amount),
      income_date: values.income_date,
      quote_kind: values.currency === "USD" ? values.quote_kind : null,
      rate_side: values.currency === "USD" ? values.rate_side : null,
      manual_exchange_rate: values.currency === "USD" && manualNorm ? manualNorm : null,
      notes: values.notes.trim() || null,
    };

    try {
      if (editing) {
        await updateMutation.mutateAsync({ incomeId: editing.id, payload });
        toast.success("Ingreso actualizado.");
      } else {
        await createMutation.mutateAsync(payload);
        toast.success("Ingreso registrado.");
      }
      setShowForm(false);
      setEditing(null);
      setPreview(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo guardar el ingreso.");
    }
  };

  const handleDelete = async (income: IncomeResponse) => {
    try {
      await deleteMutation.mutateAsync(income.id);
      toast.success(`«${income.concept}» eliminado.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo eliminar el ingreso.");
    }
  };

  const balance = balanceQuery.data;
  const items = incomesQuery.data?.items ?? [];
  const isSaving = createMutation.isPending || updateMutation.isPending;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Ingresos y balance</h1>
          <p className="text-sm text-muted-foreground">
            Registrá ingresos en ARS y USD (sin impuestos) y seguí tu balance mensual real.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Input
            aria-label="Seleccionar período"
            type="month"
            className="w-40"
            value={monthValue}
            onChange={(e) => {
              if (e.target.value) setMonthValue(e.target.value);
            }}
          />

          <div
            role="tablist"
            aria-label="Modo de imputación de balance"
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

          <Button type="button" onClick={openNewForm}>
            <Plus data-icon="inline-start" />
            Nuevo ingreso
          </Button>
        </div>
      </div>

      {/* Monthly Balance KPIs */}
      {balanceQuery.isPending ? (
        <KpiGridSkeleton count={4} label="Cargando balance mensual..." />
      ) : balance ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Ingresos del mes (ARS equiv.)</CardDescription>
              <CardTitle className="text-2xl text-success">
                <NumberOdometer value={formatArs(balance.total_income_ars)} />
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              {balance.income_count} {balance.income_count === 1 ? "ingreso" : "ingresos"} · USD{" "}
              {formatUsd(balance.usd_income_usd).replace("USD ", "")}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Gastos del mes ({viewMode === "accrual" ? "Devengado" : "Caja"})</CardDescription>
              <CardTitle className="text-2xl">
                <NumberOdometer value={formatArs(balance.total_expenses_ars)} />
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              Total equivalente en ARS
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Balance neto</CardDescription>
              <CardTitle
                className={cn(
                  "text-2xl",
                  Number(balance.net_balance_ars) < 0 ? "text-destructive" : "text-success",
                )}
              >
                <NumberOdometer value={formatArs(balance.net_balance_ars)} />
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              Ingresos menos gastos del período
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Tasa de ahorro</CardDescription>
              <CardTitle className="text-2xl">
                <NumberOdometer
                  value={
                    balance.savings_rate_pct !== null ? `${balance.savings_rate_pct}%` : "—"
                  }
                />
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              {balance.savings_rate_pct !== null
                ? "Porcentaje del ingreso retenido"
                : "Registrá ingresos para calcularla"}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {showForm ? (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-4">
            <div>
              <CardTitle className="text-base">
                {editing ? "Editar ingreso" : "Nuevo ingreso"}
              </CardTitle>
              <CardDescription>
                Los ingresos en USD se convierten con la cotización base del BNA sin impuestos.
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Cerrar formulario"
              onClick={() => {
                setShowForm(false);
                setEditing(null);
                setPreview(null);
              }}
            >
              <X className="size-4" />
            </Button>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <form
              onSubmit={handleSubmit(onSubmit)}
              className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
              noValidate
            >
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="income-concept">Concepto</Label>
                <Input
                  id="income-concept"
                  placeholder="Ej. Sueldo diciembre"
                  aria-invalid={Boolean(errors.concept)}
                  {...register("concept")}
                />
                {errors.concept ? (
                  <p className="text-xs text-destructive">{errors.concept.message}</p>
                ) : null}
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="income-source">Tipo</Label>
                <select
                  id="income-source"
                  className={SELECT_CLASS_NAME}
                  {...register("source_type")}
                >
                  {Object.entries(INCOME_SOURCE_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="income-date">Fecha</Label>
                <Input
                  id="income-date"
                  type="date"
                  aria-invalid={Boolean(errors.income_date)}
                  {...register("income_date")}
                />
                {errors.income_date ? (
                  <p className="text-xs text-destructive">{errors.income_date.message}</p>
                ) : null}
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="income-currency">Moneda</Label>
                <select
                  id="income-currency"
                  className={SELECT_CLASS_NAME}
                  {...register("currency")}
                >
                  <option value="ARS">Pesos (ARS)</option>
                  <option value="USD">Dólares (USD)</option>
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="income-amount">Monto</Label>
                <Input
                  id="income-amount"
                  type="text"
                  inputMode="decimal"
                  placeholder="500000.00"
                  aria-invalid={Boolean(errors.amount)}
                  {...register("amount")}
                />
                {errors.amount ? (
                  <p className="text-xs text-destructive">{errors.amount.message}</p>
                ) : null}
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="income-notes">Notas (opcional)</Label>
                <Input id="income-notes" type="text" placeholder="Detalle adicional" {...register("notes")} />
              </div>

              {watchedCurrency === "USD" ? (
                <>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="income-quote-kind">Tipo de cotización BNA</Label>
                    <select
                      id="income-quote-kind"
                      className={SELECT_CLASS_NAME}
                      {...register("quote_kind")}
                    >
                      <option value="billete">Billete</option>
                      <option value="divisa">Divisa</option>
                    </select>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="income-rate-side">Punta BNA</Label>
                    <select
                      id="income-rate-side"
                      className={SELECT_CLASS_NAME}
                      {...register("rate_side")}
                    >
                      <option value="buy">Compra</option>
                      <option value="sell">Venta</option>
                    </select>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="income-manual-rate">Cotización manual (opcional)</Label>
                    <Input
                      id="income-manual-rate"
                      type="text"
                      inputMode="decimal"
                      placeholder="Dejar vacío para usar BNA"
                      {...register("manual_exchange_rate")}
                    />
                  </div>
                </>
              ) : null}

              {preview ? (
                <div className="rounded-lg border border-border bg-secondary/40 p-3 text-sm sm:col-span-2 lg:col-span-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-col gap-0.5">
                      <span className="font-medium">
                        Vista previa sin impuestos: {formatArs(preview.amount_ars)}
                      </span>
                      {preview.exchange_rate ? (
                        <span className="text-xs text-muted-foreground">
                          Tipo de cambio base: {formatRateAr(preview.exchange_rate)} ·{" "}
                          {RATE_SOURCE_LABELS[preview.rate_source ?? ""] ?? preview.rate_source}
                          {preview.rate_date ? ` (${formatDateAr(preview.rate_date)})` : ""}
                          {preview.is_fallback_date ? " · Última hábil" : ""}
                        </span>
                      ) : null}
                    </div>
                    <Badge variant="secondary">Sin impuestos</Badge>
                  </div>
                </div>
              ) : null}

              <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handlePreview}
                  disabled={previewMutation.isPending}
                >
                  <Calculator data-icon="inline-start" />
                  {previewMutation.isPending ? "Calculando..." : "Calcular vista previa"}
                </Button>
                <Button type="submit" disabled={isSaving}>
                  {isSaving ? "Guardando..." : editing ? "Guardar cambios" : "Registrar ingreso"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setShowForm(false);
                    setEditing(null);
                    setPreview(null);
                  }}
                >
                  Cancelar
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Input
          aria-label="Buscar ingresos por concepto"
          placeholder="Buscar por concepto..."
          className="max-w-xs"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
        />
        <select
          aria-label="Filtrar ingresos por moneda"
          className={cn(SELECT_CLASS_NAME, "w-40")}
          value={currencyFilter}
          onChange={(e) => setCurrencyFilter(e.target.value as "" | "ARS" | "USD")}
        >
          <option value="">Todas las monedas</option>
          <option value="ARS">ARS</option>
          <option value="USD">USD</option>
        </select>
      </div>

      {incomesQuery.isPending ? (
        <PageSectionSkeleton rows={4} label="Cargando ingresos..." />
      ) : incomesQuery.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{incomesQuery.error.message}</AlertDescription>
        </Alert>
      ) : items.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
            <Wallet className="size-8 text-muted-foreground" />
            <p className="font-medium">No hay ingresos registrados en este período</p>
            <p className="text-sm text-muted-foreground">
              Cargá tu sueldo, cobros freelance o rentas para calcular tu balance mensual.
            </p>
            <Button type="button" onClick={openNewForm}>
              <Plus data-icon="inline-start" />
              Registrar primer ingreso
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="flex flex-col gap-2">
          <AnimatePresence initial={false}>
          {items.map((income) => (
            <DeleteCollapseItem key={income.id}>
              <SwipeActionRow
                actions={[
                  {
                    label: "Editar",
                    icon: <Pencil className="size-4" />,
                    onClick: () => openEditForm(income),
                  },
                  {
                    label: "Eliminar",
                    icon: <Trash2 className="size-4" />,
                    variant: "destructive",
                    onClick: () => void handleDelete(income),
                  },
                ]}
              >
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
                  <div className="flex min-w-0 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{income.concept}</span>
                      <Badge variant="outline">
                        {INCOME_SOURCE_LABELS[income.source_type] ?? income.source_type}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span>{formatDateAr(income.income_date)}</span>
                      {income.currency === "USD" && income.exchange_rate ? (
                        <span>
                          · {formatUsd(income.amount)} a {formatRateAr(income.exchange_rate)} (
                          {RATE_SOURCE_LABELS[income.rate_source ?? ""] ?? income.rate_source})
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-base font-semibold text-success tabular-nums">
                      {formatArs(income.amount_ars)}
                    </span>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Editar ${income.concept}`}
                        onClick={() => openEditForm(income)}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Eliminar ${income.concept}`}
                        onClick={() => handleDelete(income)}
                      >
                        <Trash2 className="size-4 text-destructive" />
                      </Button>
                    </div>
                  </div>
                </div>
              </SwipeActionRow>
            </DeleteCollapseItem>
          ))}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}
