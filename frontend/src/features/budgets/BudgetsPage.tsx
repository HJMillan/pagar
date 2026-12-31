import { useEffect, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { AnimatePresence } from "motion/react";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Pencil,
  Plus,
  Target,
  Trash2,
  X,
} from "lucide-react";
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
import { useConfirm } from "@/components/ui/confirm-dialog";
import { FieldError, fieldErrorProps } from "@/components/ui/field-error";
import { Select } from "@/components/ui/select";
import { RefreshingRegion } from "@/components/ui/refreshing-region";
import { PageSectionSkeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TabList } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import {
  BUDGET_STATUS_LABELS,
  getColorBadgeClass,
  getColorDotClass,
  VIEW_MODE_TABS,
} from "@/config/tokens";
import { useUserSettings } from "@/features/auth/useAuth";
import {
  useBudgets,
  useCopyPreviousBudgetsMutation,
  useCreateBudgetMutation,
  useDeleteBudgetMutation,
  useUpdateBudgetMutation,
  type BudgetStatusResponse,
  type ViewMode,
} from "@/features/budgets/useBudgets";
import { cn } from "@/lib/utils";
import { apiClient } from "@/services/api/client";
import {
  formatArs,
  formatPercentAr,
  getCurrentMonthAr,
  isValidPositiveDecimal,
  normalizeDecimalInput,
  toDecimalInput,
} from "@/utils/format";

const budgetSchema = z.object({
  category_id: z.string(),
  limit_ars: z
    .string()
    .trim()
    .refine((v) => isValidPositiveDecimal(v, 2), {
      message: "Ingresá un límite mayor a 0 con hasta 2 decimales.",
    }),
  alert_threshold_pct: z
    .string()
    .trim()
    .refine(
      (v) => {
        const normalized = normalizeDecimalInput(v);
        const n = Number(normalized);
        return /^\d{1,3}(\.\d{1,2})?$/.test(normalized) && Number.isFinite(n) && n > 0 && n <= 100;
      },
      { message: "El umbral debe estar entre 1 y 100%." },
    ),
  notes: z.string().max(1000, "Las notas no pueden superar 1000 caracteres."),
});

type BudgetFormValues = z.infer<typeof budgetSchema>;

function getStatusBadgeVariant(status: BudgetStatusResponse["status"]) {
  if (status === "exceeded") return "destructive" as const;
  if (status === "warning") return "secondary" as const;
  return "success" as const;
}

function getProgressBarClass(status: BudgetStatusResponse["status"]) {
  if (status === "exceeded") return "bg-destructive";
  if (status === "warning") return "bg-warning";
  return "bg-success";
}

export function BudgetsPage() {
  const [monthValue, setMonthValue] = useState(getCurrentMonthAr);
  const [viewMode, setViewMode] = useState<ViewMode>("accrual");
  const [hasPickedView, setHasPickedView] = useState(false);
  const [editing, setEditing] = useState<BudgetStatusResponse | null>(null);
  const [showForm, setShowForm] = useState(false);
  const settingsQuery = useUserSettings();

  useEffect(() => {
    if (!hasPickedView && settingsQuery.data?.default_dashboard_view) {
      setViewMode(settingsQuery.data.default_dashboard_view);
    }
  }, [hasPickedView, settingsQuery.data?.default_dashboard_view]);

  const [yearStr, monthStr] = monthValue.split("-");
  const year = Number(yearStr) || Number(getCurrentMonthAr().slice(0, 4));
  const month = Number(monthStr) || Number(getCurrentMonthAr().slice(5, 7));

  const budgetsQuery = useBudgets(year, month, viewMode);
  const categoriesQuery = useQuery({
    queryKey: ["categories"],
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/categories");
      if (error || !data) {
        throw new Error("No se pudieron cargar las categorías.");
      }
      return data;
    },
  });

  const createMutation = useCreateBudgetMutation();
  const updateMutation = useUpdateBudgetMutation();
  const deleteMutation = useDeleteBudgetMutation();
  const { confirm, confirmDialog } = useConfirm();
  const copyPrevMutation = useCopyPreviousBudgetsMutation();

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<BudgetFormValues>({
    resolver: zodResolver(budgetSchema),
    defaultValues: {
      category_id: "",
      limit_ars: "",
      alert_threshold_pct: "80",
      notes: "",
    },
  });

  const openNewForm = () => {
    setEditing(null);
    reset({ category_id: "", limit_ars: "", alert_threshold_pct: "80", notes: "" });
    setShowForm(true);
  };

  const openEditForm = (budget: BudgetStatusResponse) => {
    setEditing(budget);
    reset({
      category_id: budget.category_id ?? "",
      limit_ars: toDecimalInput(budget.limit_ars),
      alert_threshold_pct: toDecimalInput(budget.alert_threshold_pct),
      notes: budget.notes ?? "",
    });
    setShowForm(true);
  };

  const onSubmit = async (values: BudgetFormValues) => {
    try {
      if (editing) {
        await updateMutation.mutateAsync({
          budgetId: editing.id,
          payload: {
            limit_ars: normalizeDecimalInput(values.limit_ars),
            alert_threshold_pct: normalizeDecimalInput(values.alert_threshold_pct),
            notes: values.notes.trim() || null,
          },
        });
        toast.success("Presupuesto actualizado.");
      } else {
        await createMutation.mutateAsync({
          category_id: values.category_id || null,
          period_year: year,
          period_month: month,
          limit_ars: normalizeDecimalInput(values.limit_ars),
          alert_threshold_pct: normalizeDecimalInput(values.alert_threshold_pct),
          notes: values.notes.trim() || null,
        });
        toast.success("Presupuesto creado.");
      }
      setShowForm(false);
      setEditing(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo guardar el presupuesto.");
    }
  };

  const handleDelete = async (budget: BudgetStatusResponse) => {
    const label = budget.category ? budget.category.name : "Presupuesto general";
    const accepted = await confirm({
      title: `¿Eliminar «${label}»?`,
      description: "Se quita el límite de este mes y sus alertas. Tus gastos no cambian.",
      confirmLabel: "Eliminar",
    });
    if (!accepted) return;
    try {
      await deleteMutation.mutateAsync(budget.id);
      toast.success(`«${label}» eliminado.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo eliminar el presupuesto.");
    }
  };

  const handleCopyPrevious = async () => {
    try {
      const result = await copyPrevMutation.mutateAsync({
        targetYear: year,
        targetMonth: month,
      });
      toast.success(
        `Copiados: ${result.copied_count} · Omitidos (ya existentes): ${result.skipped_count}.`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudieron copiar los presupuestos.");
    }
  };

  const data = budgetsQuery.data;
  const general = data?.general_budget ?? null;
  const categories = data?.category_budgets ?? [];
  const isSaving = createMutation.isPending || updateMutation.isPending;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Presupuestos</h1>
          <p className="text-sm text-muted-foreground">
            Definí límites mensuales en ARS y recibí alertas según el modo activo del dashboard.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Input
            aria-label="Seleccionar período"
            type="month"
            className="min-w-56 flex-1 md:w-52 md:min-w-0 md:flex-none"
            value={monthValue}
            onChange={(e) => {
              if (e.target.value) setMonthValue(e.target.value);
            }}
          />

          <TabList
            ariaLabel="Modo de imputación de presupuestos"
            items={VIEW_MODE_TABS}
            value={viewMode}
            onValueChange={(next) => {
              setHasPickedView(true);
              setViewMode(next);
            }}
          />

          <Button
            type="button"
            variant="outline"
            onClick={handleCopyPrevious}
            disabled={copyPrevMutation.isPending}
          >
            <Copy data-icon="inline-start" />
            Copiar mes anterior
          </Button>

          <Button type="button" onClick={openNewForm}>
            <Plus data-icon="inline-start" />
            Nuevo presupuesto
          </Button>
        </div>
      </div>

      {showForm ? (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-4">
            <div>
              <CardTitle className="text-base">
                {editing ? "Editar presupuesto" : "Nuevo presupuesto mensual"}
              </CardTitle>
              <CardDescription>
                Período {String(month).padStart(2, "0")}/{year} · En pesos argentinos (ARS).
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
              }}
            >
              <X className="size-4" />
            </Button>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={handleSubmit(onSubmit)}
              className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
              noValidate
            >
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="budget-category">Alcance / Categoría</Label>
                <Select
                  id="budget-category"
                  disabled={Boolean(editing)}
                  {...register("category_id")}
                >
                  <option value="">General (todos los gastos)</option>
                  {(categoriesQuery.data ?? []).map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="budget-limit">Límite mensual (ARS)</Label>
                <Input
                  id="budget-limit"
                  type="text"
                  inputMode="decimal"
                  placeholder="250.000,00"
                  {...fieldErrorProps("budget-limit", errors.limit_ars)}
                  {...register("limit_ars")}
                />
                <FieldError fieldId="budget-limit" message={errors.limit_ars?.message} />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="budget-threshold">Alerta al (%)</Label>
                <Input
                  id="budget-threshold"
                  type="text"
                  inputMode="decimal"
                  placeholder="80"
                  {...fieldErrorProps("budget-threshold", errors.alert_threshold_pct)}
                  {...register("alert_threshold_pct")}
                />
                <FieldError fieldId="budget-threshold" message={errors.alert_threshold_pct?.message} />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="budget-notes">Notas (opcional)</Label>
                <Input id="budget-notes" type="text" placeholder="Ej. Tope verano" {...register("notes")} />
              </div>

              <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-4">
                <Button type="submit" disabled={isSaving}>
                  {isSaving ? "Guardando..." : editing ? "Guardar cambios" : "Crear presupuesto"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setShowForm(false);
                    setEditing(null);
                  }}
                >
                  Cancelar
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {budgetsQuery.isPending ? (
        <PageSectionSkeleton rows={4} label="Cargando presupuestos..." />
      ) : budgetsQuery.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{budgetsQuery.error.message}</AlertDescription>
        </Alert>
      ) : (
        <RefreshingRegion
          busy={budgetsQuery.isPlaceholderData}
          label="Actualizando presupuestos..."
          className="flex flex-col gap-6"
        >
          <AnimatePresence initial={false}>
          {general ? (
            // Same key every month, so the figures roll instead of swapping the whole card
            <DeleteCollapseItem key="general-budget">
              <Card>
                <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4 pb-3">
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center gap-2">
                      <Target className="size-4 text-muted-foreground" />
                      <CardTitle className="text-lg">Presupuesto general</CardTitle>
                      <Badge variant={getStatusBadgeVariant(general.status)}>
                        {general.status === "ok" ? (
                          <CheckCircle2 className="size-3" />
                        ) : (
                          <AlertTriangle className="size-3" />
                        )}
                        {BUDGET_STATUS_LABELS[general.status] ?? general.status}
                      </Badge>
                    </div>
                    <CardDescription>
                      Alerta configurada al {formatPercentAr(general.alert_threshold_pct)} · Vista{" "}
                      {viewMode === "accrual" ? "Devengado" : "Caja"}
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-1 max-sm:-ml-3">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="Editar presupuesto general"
                      onClick={() => openEditForm(general)}
                    >
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="Eliminar presupuesto general"
                      onClick={() => handleDelete(general)}
                    >
                      <Trash2 className="size-4 text-destructive" />
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                  <div className="grid gap-4 sm:grid-cols-3">
                    <div>
                      <p className="text-xs text-muted-foreground">Gastado</p>
                      <p className="text-xl font-semibold">
                        <NumberOdometer value={formatArs(general.spent_ars)} />
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Límite</p>
                      <p className="text-xl font-semibold">
                        <NumberOdometer value={formatArs(general.limit_ars)} />
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Disponible</p>
                      <p
                        className={cn(
                          "text-xl font-semibold",
                          Number(general.remaining_ars) < 0 ? "text-destructive" : "text-success",
                        )}
                      >
                        <NumberOdometer value={formatArs(general.remaining_ars)} />
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-secondary">
                      <div
                        className={cn(
                          "h-full rounded-full transition-all duration-200 motion-reduce:transition-none",
                          getProgressBarClass(general.status),
                        )}
                        style={{
                          width: `${Math.min(Math.max(Number(general.spent_pct), 0), 100)}%`,
                        }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span>{formatPercentAr(general.spent_pct)} utilizado</span>
                      {general.notes ? <span>{general.notes}</span> : null}
                    </div>
                  </div>
                </CardContent>
              </Card>
            </DeleteCollapseItem>
          ) : null}
          </AnimatePresence>

          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Por categoría</h2>
              {data && data.alerts_count > 0 ? (
                <Badge variant="destructive">
                  <AlertTriangle className="size-3" />
                  {data.alerts_count} {data.alerts_count === 1 ? "alerta" : "alertas"}
                </Badge>
              ) : null}
            </div>

            {categories.length === 0 && !general ? (
              <Card>
                <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
                  <Target className="size-8 text-muted-foreground" />
                  <p className="font-medium">No hay presupuestos cargados para este período</p>
                  <p className="text-sm text-muted-foreground">
                    Creá un presupuesto general o por categoría, o copiá los del mes anterior.
                  </p>
                  <Button type="button" onClick={openNewForm}>
                    <Plus data-icon="inline-start" />
                    Crear primer presupuesto
                  </Button>
                </CardContent>
              </Card>
            ) : categories.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Aún no definiste presupuestos específicos por categoría para este mes.
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                <AnimatePresence initial={false}>
                {categories.map((item) => {
                  const pctWidth = Math.min(Math.max(Number(item.spent_pct), 0), 100);
                  const catName = item.category?.name ?? "Categoría";
                  return (
                    <DeleteCollapseItem key={item.category_id ?? item.id}>
                      <SwipeActionRow
                        actions={[
                          {
                            label: "Editar",
                            icon: <Pencil className="size-4" />,
                            onClick: () => openEditForm(item),
                          },
                          {
                            label: "Eliminar",
                            icon: <Trash2 className="size-4" />,
                            variant: "destructive",
                            onClick: () => void handleDelete(item),
                          },
                        ]}
                      >
                        <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              {item.category ? (
                                <span
                                  className={cn(
                                    "size-2.5 shrink-0 rounded-full",
                                    getColorDotClass(item.category.color_token),
                                  )}
                                />
                              ) : null}
                              <span className="font-medium">{catName}</span>
                              {item.category ? (
                                <Badge
                                  className={cn(
                                    "text-xs",
                                    getColorBadgeClass(item.category.color_token),
                                  )}
                                >
                                  {formatPercentAr(item.spent_pct)}
                                </Badge>
                              ) : null}
                              <Badge variant={getStatusBadgeVariant(item.status)}>
                                {BUDGET_STATUS_LABELS[item.status] ?? item.status}
                              </Badge>
                            </div>
                            <div className="flex items-center gap-3">
                              <span className="font-mono text-sm tabular-nums">
                                {formatArs(item.spent_ars)} / {formatArs(item.limit_ars)}
                              </span>
                              <div className="flex items-center gap-1">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  aria-label={`Editar presupuesto ${catName}`}
                                  onClick={() => openEditForm(item)}
                                >
                                  <Pencil className="size-4" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  aria-label={`Eliminar presupuesto ${catName}`}
                                  onClick={() => handleDelete(item)}
                                >
                                  <Trash2 className="size-4 text-destructive" />
                                </Button>
                              </div>
                            </div>
                          </div>

                          <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
                            <div
                              className={cn(
                                "h-full rounded-full transition-all duration-200 motion-reduce:transition-none",
                                getProgressBarClass(item.status),
                              )}
                              style={{ width: `${pctWidth}%` }}
                            />
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                            <span>
                              Disponible:{" "}
                              <strong
                                className={
                                  Number(item.remaining_ars) < 0
                                    ? "text-destructive"
                                    : "text-foreground"
                                }
                              >
                                {formatArs(item.remaining_ars)}
                              </strong>
                            </span>
                            <span>Alerta al {formatPercentAr(item.alert_threshold_pct)}</span>
                          </div>
                        </div>
                      </SwipeActionRow>
                    </DeleteCollapseItem>
                  );
                })}
                </AnimatePresence>
              </div>
            )}
          </div>
        </RefreshingRegion>
      )}
      {confirmDialog}
    </div>
  );
}
