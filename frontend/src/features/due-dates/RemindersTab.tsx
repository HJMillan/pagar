import { Bell, CheckCircle2, Pencil, RotateCcw, Trash2, X } from "lucide-react";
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
import { DUE_STATUS_LABELS, REMINDER_STATUS_LABELS, getColorBadgeClass } from "@/config/tokens";
import { formatDaysLabel, getDueBadgeVariant } from "@/features/due-dates/dueDateHelpers";
import { type DueActions } from "@/features/due-dates/useDueActions";
import {
  useDeleteReminderMutation,
  useReminders,
  type ReminderResponse,
} from "@/features/due-dates/useDueDates";
import { type ReminderEditor } from "@/features/due-dates/useReminderEditor";
import { useCategories } from "@/features/expenses/useExpenses";
import { cn } from "@/lib/utils";
import { formatArs, formatDateAr, formatUsd } from "@/utils/format";

interface RemindersTabProps {
  editor: ReminderEditor;
  actions: DueActions;
}

export function RemindersTab({ editor, actions }: RemindersTabProps) {
  const { form } = editor;
  const categoriesQuery = useCategories();
  const remindersQuery = useReminders();
  const deleteMutation = useDeleteReminderMutation();
  const { confirm, confirmDialog } = useConfirm();
  const remindersList = remindersQuery.data ?? [];

  const handleDelete = async (rem: ReminderResponse) => {
    const accepted = await confirm({
      title: `¿Eliminar «${rem.title}»?`,
      description: "El recordatorio se quita de tu agenda y no vas a poder recuperarlo.",
      confirmLabel: "Eliminar",
    });
    if (!accepted) return;
    try {
      await deleteMutation.mutateAsync(rem.id);
      toast.success(`"${rem.title}" eliminado.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo eliminar el recordatorio.");
    }
  };

  return (
    <>
      <AnimatePresence initial={false}>
        {editor.isOpen ? (
          <DeleteCollapseItem key="reminder-form">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
                <div>
                  <CardTitle className="text-base">
                    {editor.editing ? "Editar recordatorio" : "Nuevo recordatorio puntual"}
                  </CardTitle>
                  <CardDescription>
                    Anotá vencimientos manuales que no se repiten todos los meses.
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Cerrar formulario de recordatorio"
                  onClick={editor.close}
                >
                  <X />
                </Button>
              </CardHeader>
              <CardContent>
                <form onSubmit={editor.onSubmit} noValidate className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="rem-title">Título</Label>
                    <Input
                      id="rem-title"
                      placeholder="Ej. Pagar patente"
                      {...fieldErrorProps("rem-title", form.formState.errors.title)}
                      {...form.register("title")}
                    />
                    <FieldError fieldId="rem-title" message={form.formState.errors.title?.message} />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="rem-due-date">Fecha de vencimiento</Label>
                    <Input
                      id="rem-due-date"
                      type="date"
                      {...fieldErrorProps("rem-due-date", form.formState.errors.due_date)}
                      {...form.register("due_date")}
                    />
                    <FieldError fieldId="rem-due-date" message={form.formState.errors.due_date?.message} />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="rem-amount">Importe estimado (opcional)</Label>
                    <Input
                      id="rem-amount"
                      inputMode="decimal"
                      placeholder="Opcional"
                      {...fieldErrorProps("rem-amount", form.formState.errors.amount)}
                      {...form.register("amount")}
                    />
                    <FieldError fieldId="rem-amount" message={form.formState.errors.amount?.message} />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="rem-currency">Moneda</Label>
                    <Select
                      id="rem-currency"
                      {...form.register("currency")}
                    >
                      <option value="ARS">ARS</option>
                      <option value="USD">USD</option>
                    </Select>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="rem-category">Categoría</Label>
                    <Select
                      id="rem-category"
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

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="rem-remind">Avisar días antes</Label>
                    <Input
                      id="rem-remind"
                      type="number"
                      min={0}
                      max={60}
                      {...fieldErrorProps("rem-remind", form.formState.errors.remind_days_before)}
                      {...form.register("remind_days_before")}
                    />
                    <FieldError fieldId="rem-remind" message={form.formState.errors.remind_days_before?.message} />
                  </div>

                  <div className="flex flex-col gap-1.5 sm:col-span-2 lg:col-span-3">
                    <Label htmlFor="rem-notes">Notas (opcional)</Label>
                    <Input
                      id="rem-notes"
                      {...fieldErrorProps("rem-notes", form.formState.errors.notes)}
                      {...form.register("notes")}
                    />
                    <FieldError fieldId="rem-notes" message={form.formState.errors.notes?.message} />
                  </div>

                  <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-3">
                    <Button
                      type="submit"
                      disabled={editor.isSaving}
                    >
                      {editor.editing ? "Guardar cambios" : "Crear recordatorio"}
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
          <CardTitle className="text-base">Tus recordatorios</CardTitle>
          <CardDescription>
            Marcá como completado o reabrí en un clic.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {remindersQuery.isPending ? (
            <PageSectionSkeleton rows={3} label="Cargando recordatorios..." />
          ) : remindersList.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-8 text-center">
              <Bell className="size-7 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">
                No tenés recordatorios cargados todavía.
              </p>
            </div>
          ) : (
            <AnimatePresence initial={false}>
              {remindersList.map((rem) => (
                <DeleteCollapseItem key={rem.id}>
                  <SwipeActionRow
                    actions={[
                      {
                        label: "Editar",
                        icon: <Pencil className="size-4" />,
                        onClick: () => editor.openEdit(rem),
                      },
                      {
                        label: "Eliminar",
                        icon: <Trash2 className="size-4" />,
                        variant: "destructive",
                        onClick: () => void handleDelete(rem),
                      },
                    ]}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/70 px-3 py-2.5">
                      <div className="flex min-w-0 flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={cn(
                              "font-medium",
                              rem.status === "completed" && "text-muted-foreground line-through",
                            )}
                          >
                            {rem.title}
                          </span>
                          <Badge variant={getDueBadgeVariant(rem.due_status)}>
                            {rem.status === "completed"
                              ? REMINDER_STATUS_LABELS.completed
                              : (DUE_STATUS_LABELS[rem.due_status] ?? rem.due_status)}
                          </Badge>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          <span className="font-mono">{formatDateAr(rem.due_date)}</span>
                          <span>· {formatDaysLabel(rem.days_until_due, rem.due_status)}</span>
                          {rem.category ? (
                            <Badge className={getColorBadgeClass(rem.category.color_token)}>
                              {rem.category.name}
                            </Badge>
                          ) : null}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {rem.amount ? (
                          <span className="font-mono text-sm font-medium max-sm:w-full">
                            {rem.currency === "USD"
                              ? formatUsd(rem.amount)
                              : formatArs(rem.amount)}
                          </span>
                        ) : null}
                        {rem.status === "completed" ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => void actions.reopenReminder(rem.id, rem.title)}
                          >
                            <RotateCcw data-icon="inline-start" />
                            Reabrir
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => void actions.completeReminder(rem.id, rem.title)}
                          >
                            <CheckCircle2 data-icon="inline-start" />
                            Completar
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Editar ${rem.title}`}
                          onClick={() => editor.openEdit(rem)}
                        >
                          <Pencil className="size-4" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Eliminar ${rem.title}`}
                          onClick={() => void handleDelete(rem)}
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
