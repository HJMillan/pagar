import { Pencil, Repeat, Trash2, TrendingDown, TrendingUp, X } from "lucide-react";
import { AnimatePresence } from "motion/react";

import { DeleteCollapseItem } from "@/components/motion/DeleteCollapseItem";
import { SwipeActionRow } from "@/components/motion/SwipeActionRow";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { FieldError, fieldErrorProps } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { PageSectionSkeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import {
  DUE_STATUS_LABELS,
  EXPENSE_ORIGIN_LABELS,
  PAYMENT_METHOD_LABELS,
  RECURRING_FREQUENCY_LABELS,
  RECURRING_KIND_LABELS,
  USD_SETTLEMENT_LABELS,
  getColorBadgeClass,
} from "@/config/tokens";
import { useCards } from "@/features/cards/useCards";
import {
  describePriceChange,
  getDueBadgeVariant,
  type GenerateTarget,
} from "@/features/due-dates/dueDateHelpers";
import { type DueActions } from "@/features/due-dates/useDueActions";
import {
  useDeleteRecurringMutation,
  useRecurringExpenses,
  type RecurringExpenseResponse,
} from "@/features/due-dates/useDueDates";
import { type RecurringEditor } from "@/features/due-dates/useRecurringEditor";
import { useCategories } from "@/features/expenses/useExpenses";
import { formatArs, formatDateAr, formatUsd } from "@/utils/format";

interface RecurringTabProps {
  editor: RecurringEditor;
  onGenerate: (target: GenerateTarget) => void;
  actions: DueActions;
}

export function RecurringTab({ editor, onGenerate, actions }: RecurringTabProps) {
  const { form } = editor;
  const categoriesQuery = useCategories();
  const cardsQuery = useCards();
  const recurringQuery = useRecurringExpenses();
  const deleteMutation = useDeleteRecurringMutation();
  const { confirm, confirmDialog } = useConfirm();
  const recurringList = recurringQuery.data ?? [];
  const watchedCurrency = form.watch("currency");
  const watchedPaymentMethod = form.watch("payment_method");

  const handleDelete = async (rec: RecurringExpenseResponse) => {
    const accepted = await confirm({
      title: `¿Eliminar «${rec.concept}»?`,
      description: "No se van a generar más vencimientos. Los gastos ya registrados se conservan.",
      confirmLabel: "Eliminar",
    });
    if (!accepted) return;
    try {
      await deleteMutation.mutateAsync(rec.id);
      toast.success(`"${rec.concept}" eliminado.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo eliminar.");
    }
  };

  return (
    <>
      <AnimatePresence initial={false}>
        {editor.isOpen ? (
          <DeleteCollapseItem key="recurring-form">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
                <div>
                  <CardTitle className="text-base">
                    {editor.editing
                      ? "Editar gasto recurrente"
                      : "Nuevo gasto recurrente o suscripción"}
                  </CardTitle>
                  <CardDescription>
                    Elegí si lo registrás vos con un clic o si se carga solo en cada vencimiento.
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Cerrar formulario"
                  onClick={editor.close}
                >
                  <X />
                </Button>
              </CardHeader>
              <CardContent>
                <form onSubmit={editor.onSubmit} noValidate className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="rec-concept">Concepto</Label>
                    <Input
                      id="rec-concept"
                      placeholder="Ej. Netflix, Alquiler, Luz"
                      {...fieldErrorProps("rec-concept", form.formState.errors.concept)}
                      {...form.register("concept")}
                    />
                    <FieldError fieldId="rec-concept" message={form.formState.errors.concept?.message} />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="rec-kind">Tipo</Label>
                    <Select
                      id="rec-kind"
                      {...form.register("kind")}
                    >
                      {Object.entries(RECURRING_KIND_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="rec-amount">Importe</Label>
                    <Input
                      id="rec-amount"
                      inputMode="decimal"
                      placeholder="0,00"
                      {...fieldErrorProps("rec-amount", form.formState.errors.amount)}
                      {...form.register("amount")}
                    />
                    <FieldError fieldId="rec-amount" message={form.formState.errors.amount?.message} />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="rec-currency">Moneda</Label>
                    <Select
                      id="rec-currency"
                      {...form.register("currency")}
                    >
                      <option value="ARS">ARS</option>
                      <option value="USD">USD</option>
                    </Select>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="rec-payment-method">Medio de pago</Label>
                    <Select
                      id="rec-payment-method"
                      {...form.register("payment_method")}
                    >
                      {Object.entries(PAYMENT_METHOD_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="rec-category">Categoría</Label>
                    <Select
                      id="rec-category"
                      {...form.register("category_id")}
                    >
                      <option value="">Sin categoría</option>
                      {(categoriesQuery.data ?? []).map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name}
                        </option>
                      ))}
                    </Select>
                  </div>

                  {watchedPaymentMethod === "credit_card" ? (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="rec-card">Tarjeta</Label>
                      <Select
                        id="rec-card"
                        {...fieldErrorProps("rec-card", form.formState.errors.card_id)}
                        {...form.register("card_id")}
                      >
                        <option value="">Seleccionar tarjeta</option>
                        {(cardsQuery.data ?? []).map((card) => (
                          <option key={card.id} value={card.id}>
                            {card.name}
                          </option>
                        ))}
                      </Select>
                      <FieldError fieldId="rec-card" message={form.formState.errors.card_id?.message} />
                    </div>
                  ) : null}

                  {watchedCurrency === "USD" ? (
                    <>
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="rec-origin">Origen legal USD</Label>
                        <Select
                          id="rec-origin"
                          {...form.register("expense_origin")}
                        >
                          {Object.entries(EXPENSE_ORIGIN_LABELS).map(([k, label]) => (
                            <option key={k} value={k}>
                              {label}
                            </option>
                          ))}
                        </Select>
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="rec-settlement">Liquidación USD</Label>
                        <Select
                          id="rec-settlement"
                          {...form.register("usd_settlement")}
                        >
                          {Object.entries(USD_SETTLEMENT_LABELS).map(([k, label]) => (
                            <option key={k} value={k}>
                              {label}
                            </option>
                          ))}
                        </Select>
                      </div>
                    </>
                  ) : null}

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="rec-frequency">Frecuencia</Label>
                    <Select
                      id="rec-frequency"
                      {...form.register("frequency")}
                    >
                      {Object.entries(RECURRING_FREQUENCY_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="rec-start-date">Fecha de inicio</Label>
                    <Input
                      id="rec-start-date"
                      type="date"
                      {...fieldErrorProps("rec-start-date", form.formState.errors.start_date)}
                      {...form.register("start_date")}
                    />
                    <FieldError fieldId="rec-start-date" message={form.formState.errors.start_date?.message} />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="rec-next-due">Próximo vencimiento</Label>
                    <Input
                      id="rec-next-due"
                      type="date"
                      {...fieldErrorProps("rec-next-due", form.formState.errors.next_due_date)}
                      {...form.register("next_due_date")}
                    />
                    <FieldError fieldId="rec-next-due" message={form.formState.errors.next_due_date?.message} />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="rec-end-date">Fecha de fin (opcional)</Label>
                    <Input
                      id="rec-end-date"
                      type="date"
                      {...fieldErrorProps("rec-end-date", form.formState.errors.end_date)}
                      {...form.register("end_date")}
                    />
                    <FieldError fieldId="rec-end-date" message={form.formState.errors.end_date?.message} />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="rec-remind">Avisar días antes</Label>
                    <Input
                      id="rec-remind"
                      type="number"
                      min={0}
                      max={60}
                      {...fieldErrorProps("rec-remind", form.formState.errors.remind_days_before)}
                      {...form.register("remind_days_before")}
                    />
                    <FieldError fieldId="rec-remind" message={form.formState.errors.remind_days_before?.message} />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="rec-notes">Notas (opcional)</Label>
                    <Input
                      id="rec-notes"
                      {...fieldErrorProps("rec-notes", form.formState.errors.notes)}
                      {...form.register("notes")}
                    />
                    <FieldError fieldId="rec-notes" message={form.formState.errors.notes?.message} />
                  </div>

                  <div className="flex flex-wrap items-center gap-6 sm:col-span-2 lg:col-span-3">
                    <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="size-4 accent-primary"
                        {...form.register("auto_create")}
                      />
                      Cargar automáticamente en cada vencimiento (importe fijo)
                    </label>
                    <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="size-4 accent-primary"
                        {...form.register("active")}
                      />
                      Regla activa
                    </label>
                  </div>

                  <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-3">
                    <Button
                      type="submit"
                      disabled={editor.isSaving}
                    >
                      {editor.editing ? "Guardar cambios" : "Crear recurrente"}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={editor.close}
                    >
                      Cancelar
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          </DeleteCollapseItem>
        ) : null}
      </AnimatePresence>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Reglas configuradas</CardTitle>
          <CardDescription>
            Deslizá una fila para acciones rápidas o usá los botones.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {recurringQuery.isPending ? (
            <PageSectionSkeleton rows={3} label="Cargando gastos recurrentes..." />
          ) : recurringList.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-8 text-center">
              <Repeat className="size-7 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">
                Todavía no cargaste gastos recurrentes ni suscripciones.
              </p>
            </div>
          ) : (
            <AnimatePresence initial={false}>
              {recurringList.map((rec) => (
                <DeleteCollapseItem key={rec.id}>
                  <SwipeActionRow
                    actions={[
                      {
                        label: "Editar",
                        icon: <Pencil className="size-4" />,
                        onClick: () => editor.openEdit(rec),
                      },
                      {
                        label: "Eliminar",
                        icon: <Trash2 className="size-4" />,
                        variant: "destructive",
                        onClick: () => void handleDelete(rec),
                      },
                    ]}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/70 px-3 py-2.5">
                      <div className="flex min-w-0 flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">{rec.concept}</span>
                          <Badge variant="outline">
                            {RECURRING_KIND_LABELS[rec.kind] ?? rec.kind}
                          </Badge>
                          <Badge variant="outline">
                            {RECURRING_FREQUENCY_LABELS[rec.frequency] ?? rec.frequency}
                          </Badge>
                          <Badge variant={getDueBadgeVariant(rec.due_status)}>
                            {rec.active
                              ? (DUE_STATUS_LABELS[rec.due_status] ?? rec.due_status)
                              : "Inactivo"}
                          </Badge>
                          {rec.auto_create ? (
                            <Badge variant="secondary">Automático</Badge>
                          ) : null}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          <span>
                            Próximo: <strong className="font-mono">{formatDateAr(rec.next_due_date)}</strong>
                          </span>
                          <span>· {PAYMENT_METHOD_LABELS[rec.payment_method] ?? rec.payment_method}</span>
                          {rec.card_name ? <span>({rec.card_name})</span> : null}
                          {rec.category ? (
                            <Badge className={getColorBadgeClass(rec.category.color_token)}>
                              {rec.category.name}
                            </Badge>
                          ) : null}
                        </div>
                        {rec.price_change ? (
                          <p className="flex items-center gap-1.5 text-xs font-medium">
                            {rec.price_change.change_percentage.startsWith("-") ? (
                              <TrendingDown className="size-3.5 shrink-0 text-success" />
                            ) : (
                              <TrendingUp className="size-3.5 shrink-0 text-destructive" />
                            )}
                            {describePriceChange(rec)}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-medium max-sm:w-full">
                          {rec.currency === "USD"
                            ? formatUsd(rec.amount)
                            : formatArs(rec.amount)}
                        </span>
                        {rec.active ? (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              onClick={() =>
                                onGenerate({
                                  id: rec.id,
                                  title: rec.concept,
                                  amount: rec.amount,
                                  currency: rec.currency,
                                  dueDate: rec.next_due_date,
                                })
                              }
                            >
                              Registrar
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => void actions.skipCycle(rec.id, rec.concept)}
                            >
                              Omitir
                            </Button>
                          </>
                        ) : null}
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Editar ${rec.concept}`}
                          onClick={() => editor.openEdit(rec)}
                        >
                          <Pencil className="size-4" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Eliminar ${rec.concept}`}
                          onClick={() => void handleDelete(rec)}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
                    </div>
                  </SwipeActionRow>
                </DeleteCollapseItem>
              ))}
            </AnimatePresence>
          )}
        </CardContent>
      </Card>
      {confirmDialog}
    </>
  );
}
