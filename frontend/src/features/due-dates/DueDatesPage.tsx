import { useEffect, useMemo, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import {
  Bell,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Pencil,
  Plus,
  Repeat,
  RotateCcw,
  SkipForward,
  Trash2,
  X,
} from "lucide-react";
import { AnimatePresence } from "motion/react";
import { useForm } from "react-hook-form";
import { Link } from "react-router-dom";
import { z } from "zod";

import { CheckmarkDraw } from "@/components/motion/CheckmarkDraw";
import { DeleteCollapseItem } from "@/components/motion/DeleteCollapseItem";
import { NumberOdometer } from "@/components/motion/NumberOdometer";
import { SwipeActionRow } from "@/components/motion/SwipeActionRow";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageSectionSkeleton } from "@/components/ui/skeleton";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/components/ui/toast";
import { ROUTES } from "@/config/routes";
import {
  DUE_SOURCE_LABELS,
  DUE_STATUS_LABELS,
  EXPENSE_ORIGIN_LABELS,
  PAYMENT_METHOD_LABELS,
  RECURRING_FREQUENCY_LABELS,
  RECURRING_KIND_LABELS,
  REMINDER_STATUS_LABELS,
  USD_SETTLEMENT_LABELS,
  getColorBadgeClass,
} from "@/config/tokens";
import {
  useCompleteReminderMutation,
  useCreateRecurringMutation,
  useCreateReminderMutation,
  useDeleteRecurringMutation,
  useDeleteReminderMutation,
  useDueCalendar,
  useGenerateRecurringMutation,
  useRecurringExpenses,
  useReminders,
  useReopenReminderMutation,
  useSkipRecurringMutation,
  useUpdateRecurringMutation,
  useUpdateReminderMutation,
  type DueCalendarItem,
  type DueSourceType,
  type DueStatus,
  type RecurringExpenseResponse,
  type RecurringFrequency,
  type RecurringKind,
  type ReminderResponse,
} from "@/features/due-dates/useDueDates";
import { cn } from "@/lib/utils";
import { apiClient } from "@/services/api/client";
import {
  formatArs,
  formatDateAr,
  formatUsd,
  getCurrentMonthAr,
  getTodayArIso,
  isValidPositiveDecimal,
} from "@/utils/format";

const SELECT_CLASS_NAME =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const WEEKDAY_LABELS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"] as const;

type ActiveTab = "calendar" | "recurring" | "reminders";

const recurringSchema = z
  .object({
    concept: z.string().trim().min(1, "Ingresá un concepto.").max(160),
    kind: z.enum(["recurring", "subscription"]),
    amount: z
      .string()
      .trim()
      .refine((v) => isValidPositiveDecimal(v, 2), {
        message: "Ingresá un importe mayor a 0 con hasta 2 decimales.",
      }),
    currency: z.enum(["ARS", "USD"]),
    payment_method: z.enum(["cash", "debit", "transfer_wallet", "credit_card"]),
    category_id: z.string(),
    card_id: z.string(),
    expense_origin: z.string(),
    usd_settlement: z.string(),
    frequency: z.enum(["weekly", "biweekly", "monthly", "quarterly", "semiannual", "annual"]),
    start_date: z.string().min(1, "Seleccioná fecha de inicio."),
    next_due_date: z.string().min(1, "Seleccioná próximo vencimiento."),
    end_date: z.string(),
    auto_create: z.boolean(),
    remind_days_before: z
      .string()
      .trim()
      .refine((v) => {
        const n = Number(v);
        return Number.isInteger(n) && n >= 0 && n <= 60;
      }, "Entre 0 y 60 días."),
    active: z.boolean(),
    notes: z.string().max(1000),
  })
  .superRefine((data, ctx) => {
    if (data.payment_method === "credit_card" && !data.card_id) {
      ctx.addIssue({
        code: "custom",
        path: ["card_id"],
        message: "Seleccioná una tarjeta.",
      });
    }
    if (data.currency === "USD") {
      if (!data.expense_origin) {
        ctx.addIssue({
          code: "custom",
          path: ["expense_origin"],
          message: "Indicá el origen legal USD.",
        });
      }
      if (!data.usd_settlement) {
        ctx.addIssue({
          code: "custom",
          path: ["usd_settlement"],
          message: "Indicá la liquidación USD.",
        });
      }
    }
  });

type RecurringFormValues = z.infer<typeof recurringSchema>;

const reminderSchema = z.object({
  title: z.string().trim().min(1, "Ingresá un título.").max(160),
  due_date: z.string().min(1, "Seleccioná la fecha de vencimiento."),
  amount: z
    .string()
    .trim()
    .refine((v) => v === "" || isValidPositiveDecimal(v, 2),
      "Ingresá un monto positivo o dejalo vacío.",
    ),
  currency: z.enum(["ARS", "USD"]),
  category_id: z.string(),
  remind_days_before: z
    .string()
    .trim()
    .refine((v) => {
      const n = Number(v);
      return Number.isInteger(n) && n >= 0 && n <= 60;
    }, "Entre 0 y 60 días."),
  notes: z.string().max(1000),
});

type ReminderFormValues = z.infer<typeof reminderSchema>;

function normalizeNumeric(raw: string): string {
  return raw.trim().replace(",", ".");
}

function getDueBadgeVariant(status: DueStatus) {
  if (status === "overdue") return "destructive" as const;
  if (status === "due_today" || status === "due_soon") return "secondary" as const;
  if (status === "completed") return "success" as const;
  return "outline" as const;
}

function getDueDotClass(status: DueStatus) {
  if (status === "overdue") return "bg-destructive";
  if (status === "due_today") return "bg-warning";
  if (status === "due_soon") return "bg-category-3";
  if (status === "completed") return "bg-success";
  return "bg-category-1";
}

function formatMoney(amount: string | null, currency: "ARS" | "USD" | null): string | null {
  if (!amount || !currency) return null;
  return currency === "USD" ? formatUsd(amount) : formatArs(amount);
}

function formatDaysLabel(daysUntil: number, status: DueStatus): string {
  if (status === "completed") return "Finalizado";
  if (daysUntil < 0) {
    const abs = Math.abs(daysUntil);
    return abs === 1 ? "Venció hace 1 día" : `Venció hace ${abs} días`;
  }
  if (daysUntil === 0) return "Vence hoy";
  if (daysUntil === 1) return "Vence mañana";
  return `En ${daysUntil} días`;
}

function buildMonthGridCells(year: number, month: number): Array<string | null> {
  const firstDay = new Date(year, month - 1, 1);
  const daysInMonth = new Date(year, month, 0).getDate();
  const startWeekday = (firstDay.getDay() + 6) % 7; // Monday = 0
  const cells: Array<string | null> = [];
  for (let i = 0; i < startWeekday; i += 1) {
    cells.push(null);
  }
  for (let d = 1; d <= daysInMonth; d += 1) {
    cells.push(`${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
  }
  while (cells.length % 7 !== 0) {
    cells.push(null);
  }
  return cells;
}

export function DueDatesPage() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("calendar");
  const [monthValue, setMonthValue] = useState(getCurrentMonthAr);
  const [includeCompleted, setIncludeCompleted] = useState(false);
  const [sourceFilter, setSourceFilter] = useState<"all" | DueSourceType>("all");
  const [selectedDay, setSelectedDay] = useState<string | null>(null);

  const [showRecurringForm, setShowRecurringForm] = useState(false);
  const [editingRecurring, setEditingRecurring] = useState<RecurringExpenseResponse | null>(null);
  const [showReminderForm, setShowReminderForm] = useState(false);
  const [editingReminder, setEditingReminder] = useState<ReminderResponse | null>(null);
  const [showSavedCheck, setShowSavedCheck] = useState(false);

  // Inline 1-click generate dialog state
  const [generateTarget, setGenerateTarget] = useState<{
    id: string;
    title: string;
    amount: string;
    currency: "ARS" | "USD";
    dueDate: string;
  } | null>(null);
  const [genAmount, setGenAmount] = useState("");
  const [genDate, setGenDate] = useState("");
  const [genManualRate, setGenManualRate] = useState("");

  const [yearStr, monthStr] = monthValue.split("-");
  const year = Number(yearStr) || new Date().getFullYear();
  const month = Number(monthStr) || new Date().getMonth() + 1;

  const calendarQuery = useDueCalendar(year, month, includeCompleted);
  const recurringQuery = useRecurringExpenses();
  const remindersQuery = useReminders();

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

  const cardsQuery = useQuery({
    queryKey: ["cards"],
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/cards");
      if (error || !data) {
        throw new Error("No se pudieron cargar las tarjetas.");
      }
      return data;
    },
  });

  const createRecurring = useCreateRecurringMutation();
  const updateRecurring = useUpdateRecurringMutation();
  const deleteRecurring = useDeleteRecurringMutation();
  const generateRecurring = useGenerateRecurringMutation();
  const skipRecurring = useSkipRecurringMutation();

  const createReminder = useCreateReminderMutation();
  const updateReminder = useUpdateReminderMutation();
  const completeReminder = useCompleteReminderMutation();
  const reopenReminder = useReopenReminderMutation();
  const deleteReminder = useDeleteReminderMutation();

  const todayIso = getTodayArIso();

  const recurringForm = useForm<RecurringFormValues>({
    resolver: zodResolver(recurringSchema),
    defaultValues: {
      concept: "",
      kind: "recurring",
      amount: "",
      currency: "ARS",
      payment_method: "debit",
      category_id: "",
      card_id: "",
      expense_origin: "foreign_digital_service",
      usd_settlement: "ars_card",
      frequency: "monthly",
      start_date: todayIso,
      next_due_date: todayIso,
      end_date: "",
      auto_create: false,
      remind_days_before: "3",
      active: true,
      notes: "",
    },
  });

  const reminderForm = useForm<ReminderFormValues>({
    resolver: zodResolver(reminderSchema),
    defaultValues: {
      title: "",
      due_date: todayIso,
      amount: "",
      currency: "ARS",
      category_id: "",
      remind_days_before: "3",
      notes: "",
    },
  });

  const watchedCurrency = recurringForm.watch("currency");
  const watchedPaymentMethod = recurringForm.watch("payment_method");

  useEffect(() => {
    if (!showSavedCheck) return;
    const timer = setTimeout(() => setShowSavedCheck(false), 1800);
    return () => clearTimeout(timer);
  }, [showSavedCheck]);

  const calendarItems = useMemo(
    () => calendarQuery.data?.items ?? [],
    [calendarQuery.data?.items],
  );
  const filteredCalendarItems = useMemo(() => {
    return calendarItems.filter((item) => {
      if (sourceFilter !== "all" && item.source_type !== sourceFilter) return false;
      if (selectedDay && item.due_date !== selectedDay) return false;
      return true;
    });
  }, [calendarItems, sourceFilter, selectedDay]);

  const itemsByDay = useMemo(() => {
    const map = new Map<string, DueCalendarItem[]>();
    calendarItems.forEach((item) => {
      if (sourceFilter !== "all" && item.source_type !== sourceFilter) return;
      const existing = map.get(item.due_date) ?? [];
      existing.push(item);
      map.set(item.due_date, existing);
    });
    return map;
  }, [calendarItems, sourceFilter]);

  const gridCells = useMemo(() => buildMonthGridCells(year, month), [year, month]);

  const openNewRecurring = () => {
    setEditingRecurring(null);
    const today = getTodayArIso();
    recurringForm.reset({
      concept: "",
      kind: "recurring",
      amount: "",
      currency: "ARS",
      payment_method: "debit",
      category_id: "",
      card_id: "",
      expense_origin: "foreign_digital_service",
      usd_settlement: "ars_card",
      frequency: "monthly",
      start_date: today,
      next_due_date: today,
      end_date: "",
      auto_create: false,
      remind_days_before: "3",
      active: true,
      notes: "",
    });
    setShowRecurringForm(true);
  };

  const openEditRecurring = (rec: RecurringExpenseResponse) => {
    setEditingRecurring(rec);
    recurringForm.reset({
      concept: rec.concept,
      kind: rec.kind,
      amount: rec.amount,
      currency: rec.currency,
      payment_method: rec.payment_method,
      category_id: rec.category_id ?? "",
      card_id: rec.card_id ?? "",
      expense_origin: rec.expense_origin ?? "foreign_digital_service",
      usd_settlement: rec.usd_settlement ?? "ars_card",
      frequency: rec.frequency,
      start_date: rec.start_date,
      next_due_date: rec.next_due_date,
      end_date: rec.end_date ?? "",
      auto_create: rec.auto_create,
      remind_days_before: String(rec.remind_days_before),
      active: rec.active,
      notes: rec.notes ?? "",
    });
    setActiveTab("recurring");
    setShowRecurringForm(true);
  };

  const openNewReminder = () => {
    setEditingReminder(null);
    reminderForm.reset({
      title: "",
      due_date: getTodayArIso(),
      amount: "",
      currency: "ARS",
      category_id: "",
      remind_days_before: "3",
      notes: "",
    });
    setShowReminderForm(true);
  };

  const openEditReminder = (rem: ReminderResponse) => {
    setEditingReminder(rem);
    reminderForm.reset({
      title: rem.title,
      due_date: rem.due_date,
      amount: rem.amount ?? "",
      currency: rem.currency,
      category_id: rem.category_id ?? "",
      remind_days_before: String(rem.remind_days_before),
      notes: rem.notes ?? "",
    });
    setActiveTab("reminders");
    setShowReminderForm(true);
  };

  const openGeneratePanel = (target: {
    id: string;
    title: string;
    amount: string;
    currency: "ARS" | "USD";
    dueDate: string;
  }) => {
    setGenerateTarget(target);
    setGenAmount(target.amount);
    setGenDate(target.dueDate);
    setGenManualRate("");
  };

  const onSubmitRecurring = recurringForm.handleSubmit(async (values) => {
    const commonBody = {
      concept: values.concept.trim(),
      kind: values.kind as RecurringKind,
      amount: normalizeNumeric(values.amount),
      currency: values.currency,
      payment_method: values.payment_method,
      category_id: values.category_id || null,
      card_id: values.payment_method === "credit_card" ? values.card_id || null : null,
      expense_origin:
        values.currency === "USD"
          ? (values.expense_origin as RecurringExpenseResponse["expense_origin"])
          : null,
      usd_settlement:
        values.currency === "USD"
          ? (values.usd_settlement as RecurringExpenseResponse["usd_settlement"])
          : null,
      frequency: values.frequency as RecurringFrequency,
      day_of_month: editingRecurring?.day_of_month ?? null,
      start_date: values.start_date,
      next_due_date: values.next_due_date,
      end_date: values.end_date || null,
      auto_create: values.auto_create,
      remind_days_before: Number(values.remind_days_before),
      active: values.active,
      notes: values.notes.trim() || null,
    };

    try {
      if (editingRecurring) {
        await updateRecurring.mutateAsync({ id: editingRecurring.id, body: commonBody });
        toast.success("Gasto recurrente actualizado.");
      } else {
        await createRecurring.mutateAsync(commonBody);
        toast.success("Gasto recurrente creado.");
      }
      setShowRecurringForm(false);
      setEditingRecurring(null);
      setShowSavedCheck(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo guardar la regla.");
    }
  });

  const onSubmitReminder = reminderForm.handleSubmit(async (values) => {
    const body = {
      title: values.title.trim(),
      due_date: values.due_date,
      amount: values.amount.trim() ? normalizeNumeric(values.amount) : null,
      currency: values.currency,
      category_id: values.category_id || null,
      remind_days_before: Number(values.remind_days_before),
      notes: values.notes.trim() || null,
    };
    try {
      if (editingReminder) {
        await updateReminder.mutateAsync({ id: editingReminder.id, body });
        toast.success("Recordatorio actualizado.");
      } else {
        await createReminder.mutateAsync(body);
        toast.success("Recordatorio creado.");
      }
      setShowReminderForm(false);
      setEditingReminder(null);
      setShowSavedCheck(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo guardar el recordatorio.");
    }
  });

  const handleConfirmGenerate = async () => {
    if (!generateTarget) return;
    const normalizedAmount = normalizeNumeric(genAmount);
    if (Number.isNaN(Number(normalizedAmount)) || Number(normalizedAmount) <= 0) {
      toast.error("Ingresá un monto válido mayor a 0.");
      return;
    }
    const normalizedRate = genManualRate.trim() ? normalizeNumeric(genManualRate) : undefined;
    if (
      normalizedRate !== undefined &&
      (Number.isNaN(Number(normalizedRate)) || Number(normalizedRate) <= 0)
    ) {
      toast.error("La cotización manual debe ser mayor a 0.");
      return;
    }

    try {
      const result = await generateRecurring.mutateAsync({
        id: generateTarget.id,
        body: {
          amount: normalizedAmount,
          expense_date: genDate || undefined,
          manual_exchange_rate: normalizedRate,
        },
      });
      toast.success(
        `Gasto "${result.expense.concept}" registrado (${formatArs(result.expense.total_ars)}).`,
      );
      setGenerateTarget(null);
      setShowSavedCheck(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo registrar el gasto.");
    }
  };

  const handleSkipCycle = async (id: string, title: string) => {
    try {
      await skipRecurring.mutateAsync(id);
      toast.info(`Ciclo omitido para "${title}".`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo omitir el ciclo.");
    }
  };

  const handleDeleteRecurring = async (rec: RecurringExpenseResponse) => {
    try {
      await deleteRecurring.mutateAsync(rec.id);
      toast.success(`"${rec.concept}" eliminado.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo eliminar.");
    }
  };

  const handleCompleteReminder = async (id: string, title: string) => {
    try {
      await completeReminder.mutateAsync(id);
      toast.success(`"${title}" marcado como completado.`);
      setShowSavedCheck(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo completar el recordatorio.");
    }
  };

  const handleReopenReminder = async (id: string, title: string) => {
    try {
      await reopenReminder.mutateAsync(id);
      toast.info(`"${title}" reabierto.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo reabrir el recordatorio.");
    }
  };

  const handleDeleteReminder = async (rem: ReminderResponse) => {
    try {
      await deleteReminder.mutateAsync(rem.id);
      toast.success(`"${rem.title}" eliminado.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo eliminar el recordatorio.");
    }
  };

  const recurringList = recurringQuery.data ?? [];
  const activeRecurringCount = recurringList.filter((r) => r.active).length;
  const remindersList = remindersQuery.data ?? [];

  const overdueCount = calendarQuery.data?.overdue_count ?? 0;
  const dueTodayCount = calendarQuery.data?.due_today_count ?? 0;
  const dueSoonCount = calendarQuery.data?.due_soon_count ?? 0;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex flex-col gap-1">
            <h1 className="text-2xl font-semibold tracking-tight">Vencimientos</h1>
            <p className="text-sm text-muted-foreground">
              Calendario unificado de gastos recurrentes, suscripciones, tarjetas y recordatorios.
            </p>
          </div>
          {showSavedCheck ? <CheckmarkDraw className="text-success" size={22} /> : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setActiveTab("reminders");
              openNewReminder();
            }}
          >
            <Bell data-icon="inline-start" />
            Nuevo recordatorio
          </Button>
          <Button
            type="button"
            onClick={() => {
              setActiveTab("recurring");
              openNewRecurring();
            }}
          >
            <Plus data-icon="inline-start" />
            Nuevo recurrente
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Vencidos</CardDescription>
            <CardTitle className={cn("text-2xl font-mono", overdueCount > 0 && "text-destructive")}>
              <NumberOdometer value={String(overdueCount)} />
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Vencen hoy</CardDescription>
            <CardTitle className={cn("text-2xl font-mono", dueTodayCount > 0 && "text-warning")}>
              <NumberOdometer value={String(dueTodayCount)} />
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Próximos en alerta</CardDescription>
            <CardTitle className="text-2xl font-mono">
              <NumberOdometer value={String(dueSoonCount)} />
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Recurrentes activos</CardDescription>
            <CardTitle className="text-2xl font-mono">
              <NumberOdometer value={String(activeRecurringCount)} />
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      {/* Inline 1-click generate panel */}
      <AnimatePresence initial={false}>
        {generateTarget ? (
          <DeleteCollapseItem key="generate-panel">
            <Card className="border-primary/40">
              <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
                <div>
                  <CardTitle className="text-base">
                    Registrar gasto: {generateTarget.title}
                  </CardTitle>
                  <CardDescription>
                    Ajustá el importe real si es variable antes de confirmar.
                    {generateTarget.currency === "USD"
                      ? " Se aplicará la cotización BNA vigente en base y tus reglas fiscales activas."
                      : ""}
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Cerrar panel de registro"
                  onClick={() => setGenerateTarget(null)}
                >
                  <X />
                </Button>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-4">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="gen-amount">
                    Importe real ({generateTarget.currency})
                  </Label>
                  <Input
                    id="gen-amount"
                    inputMode="decimal"
                    value={genAmount}
                    onChange={(e) => setGenAmount(e.target.value)}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="gen-date">Fecha del gasto</Label>
                  <Input
                    id="gen-date"
                    type="date"
                    value={genDate}
                    onChange={(e) => setGenDate(e.target.value)}
                  />
                </div>
                {generateTarget.currency === "USD" ? (
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="gen-rate">Cotización manual (opcional)</Label>
                    <Input
                      id="gen-rate"
                      inputMode="decimal"
                      placeholder="BNA vigente"
                      value={genManualRate}
                      onChange={(e) => setGenManualRate(e.target.value)}
                    />
                  </div>
                ) : null}
                <div className="flex items-end gap-2">
                  <Button
                    type="button"
                    disabled={generateRecurring.isPending}
                    onClick={handleConfirmGenerate}
                  >
                    <CheckCircle2 data-icon="inline-start" />
                    Confirmar gasto
                  </Button>
                </div>
              </CardContent>
            </Card>
          </DeleteCollapseItem>
        ) : null}
      </AnimatePresence>

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Secciones de vencimientos"
        className="inline-flex w-fit flex-wrap rounded-lg border border-border bg-secondary/40 p-1"
      >
        {(
          [
            { id: "calendar", label: "Calendario" },
            { id: "recurring", label: "Recurrentes y suscripciones" },
            { id: "reminders", label: "Recordatorios" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
              activeTab === tab.id
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Calendar Tab */}
      {activeTab === "calendar" ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <Input
                aria-label="Mes del calendario"
                type="month"
                className="w-44"
                value={monthValue}
                onChange={(e) => {
                  if (e.target.value) {
                    setMonthValue(e.target.value);
                    setSelectedDay(null);
                  }
                }}
              />
              <select
                aria-label="Filtrar por tipo de vencimiento"
                className={cn(SELECT_CLASS_NAME, "w-48")}
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value as "all" | DueSourceType)}
              >
                <option value="all">Todas las fuentes</option>
                <option value="recurring_expense">Recurrentes</option>
                <option value="subscription">Suscripciones</option>
                <option value="card_closing">Cierres de tarjeta</option>
                <option value="card_due">Vencimientos de tarjeta</option>
                <option value="reminder">Recordatorios</option>
              </select>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-muted-foreground">
              <input
                type="checkbox"
                checked={includeCompleted}
                onChange={(e) => setIncludeCompleted(e.target.checked)}
                className="size-4 accent-primary"
              />
              Incluir completados
            </label>
          </div>

          {calendarQuery.isError ? (
            <Alert variant="destructive">
              <AlertDescription>{calendarQuery.error.message}</AlertDescription>
            </Alert>
          ) : null}

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Vista mensual</CardTitle>
              <CardDescription>
                Tocá un día para filtrar la agenda inferior.
                {selectedDay ? (
                  <button
                    type="button"
                    className="ml-2 font-medium text-primary underline-offset-4 hover:underline"
                    onClick={() => setSelectedDay(null)}
                  >
                    Ver todo el mes
                  </button>
                ) : null}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-7 gap-1 text-center text-xs font-medium text-muted-foreground">
                {WEEKDAY_LABELS.map((label) => (
                  <div key={label} className="py-1">
                    {label}
                  </div>
                ))}
              </div>
              <div className="mt-1 grid grid-cols-7 gap-1">
                {gridCells.map((cellDate, idx) => {
                  if (!cellDate) {
                    return <div key={`empty-${idx}`} className="h-14 rounded-md bg-muted/20" />;
                  }
                  const dayNum = Number(cellDate.slice(-2));
                  const dayItems = itemsByDay.get(cellDate) ?? [];
                  const isToday = cellDate === todayIso;
                  const isSelected = cellDate === selectedDay;
                  return (
                    <button
                      key={cellDate}
                      type="button"
                      aria-label={`${formatDateAr(cellDate)} (${dayItems.length} ${dayItems.length === 1 ? "evento" : "eventos"})`}
                      aria-pressed={isSelected}
                      onClick={() => setSelectedDay(isSelected ? null : cellDate)}
                      className={cn(
                        "flex h-14 flex-col items-center justify-between rounded-md border p-1.5 text-xs transition-colors",
                        isSelected
                          ? "border-primary bg-primary/10 text-foreground"
                          : isToday
                            ? "border-warning/60 bg-secondary/40 text-foreground"
                            : "border-border/60 bg-card hover:bg-accent/50",
                      )}
                    >
                      <span className={cn("font-mono", isToday && "font-semibold")}>{dayNum}</span>
                      {dayItems.length > 0 ? (
                        <span className="flex flex-wrap justify-center gap-0.5">
                          {dayItems.slice(0, 4).map((it) => (
                            <span
                              key={it.id}
                              className={cn("size-1.5 rounded-full", getDueDotClass(it.due_status))}
                            />
                          ))}
                        </span>
                      ) : (
                        <span className="h-1.5" />
                      )}
                    </button>
                  );
                })}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">
                {selectedDay
                  ? `Vencimientos del ${formatDateAr(selectedDay)}`
                  : "Agenda unificada del mes"}
              </CardTitle>
              <CardDescription>
                {filteredCalendarItems.length === 1
                  ? "1 evento listado."
                  : `${filteredCalendarItems.length} eventos listados.`}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              {calendarQuery.isPending ? (
                <PageSectionSkeleton rows={4} label="Cargando calendario..." />
              ) : filteredCalendarItems.length === 0 ? (
                <div className="flex flex-col items-center gap-2 py-8 text-center">
                  <CalendarClock className="size-7 text-muted-foreground" />
                  <p className="text-sm text-muted-foreground">
                    No hay vencimientos para los filtros seleccionados.
                  </p>
                </div>
              ) : (
                filteredCalendarItems.map((item) => {
                  const formattedAmount = formatMoney(item.amount, item.currency);
                  const isRecurringSource =
                    item.source_type === "recurring_expense" ||
                    item.source_type === "subscription";
                  const isCardSource =
                    item.source_type === "card_closing" || item.source_type === "card_due";
                  return (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/70 px-3 py-2.5"
                    >
                      <div className="flex min-w-0 flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">{item.title}</span>
                          <Badge variant="outline">
                            {DUE_SOURCE_LABELS[item.source_type] ?? item.source_type}
                          </Badge>
                          <Badge variant={getDueBadgeVariant(item.due_status)}>
                            {DUE_STATUS_LABELS[item.due_status] ?? item.due_status}
                          </Badge>
                          {item.auto_create ? <Badge variant="secondary">Automático</Badge> : null}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          <span className="font-mono">{formatDateAr(item.due_date)}</span>
                          <span>· {formatDaysLabel(item.days_until_due, item.due_status)}</span>
                          {item.category ? (
                            <Badge className={getColorBadgeClass(item.category.color_token)}>
                              {item.category.name}
                            </Badge>
                          ) : null}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {formattedAmount ? (
                          <span className="font-mono text-sm font-medium">{formattedAmount}</span>
                        ) : null}
                        {isRecurringSource && item.can_action && item.amount && item.currency ? (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              onClick={() =>
                                openGeneratePanel({
                                  id: item.entity_id,
                                  title: item.title,
                                  amount: item.amount!,
                                  currency: item.currency!,
                                  dueDate: item.due_date,
                                })
                              }
                            >
                              Registrar
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={skipRecurring.isPending}
                              onClick={() => handleSkipCycle(item.entity_id, item.title)}
                            >
                              <SkipForward data-icon="inline-start" />
                              Omitir ciclo
                            </Button>
                          </>
                        ) : null}
                        {item.source_type === "reminder" && item.can_action ? (
                          item.due_status === "completed" ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={reopenReminder.isPending}
                              onClick={() => handleReopenReminder(item.entity_id, item.title)}
                            >
                              <RotateCcw data-icon="inline-start" />
                              Reabrir
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              size="sm"
                              disabled={completeReminder.isPending}
                              onClick={() => handleCompleteReminder(item.entity_id, item.title)}
                            >
                              <CheckCircle2 data-icon="inline-start" />
                              Completar
                            </Button>
                          )
                        ) : null}
                        {isCardSource ? (
                          <Link to={ROUTES.cards}>
                            <Button type="button" size="sm" variant="outline">
                              <CreditCard data-icon="inline-start" />
                              Ver tarjetas
                            </Button>
                          </Link>
                        ) : null}
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* Recurring Tab */}
      {activeTab === "recurring" ? (
        <div className="flex flex-col gap-4">
          <AnimatePresence initial={false}>
            {showRecurringForm ? (
              <DeleteCollapseItem key="recurring-form">
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
                    <div>
                      <CardTitle className="text-base">
                        {editingRecurring
                          ? "Editar gasto recurrente"
                          : "Nuevo gasto recurrente o suscripción"}
                      </CardTitle>
                      <CardDescription>
                        Configurá si se genera en 1 clic (manual) o automáticamente por cron diario.
                      </CardDescription>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="Cerrar formulario"
                      onClick={() => {
                        setShowRecurringForm(false);
                        setEditingRecurring(null);
                      }}
                    >
                      <X />
                    </Button>
                  </CardHeader>
                  <CardContent>
                    <form onSubmit={onSubmitRecurring} noValidate className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="rec-concept">Concepto</Label>
                        <Input
                          id="rec-concept"
                          placeholder="Ej. Netflix, Alquiler, Luz"
                          {...recurringForm.register("concept")}
                        />
                        {recurringForm.formState.errors.concept ? (
                          <p className="text-xs text-destructive">
                            {recurringForm.formState.errors.concept.message}
                          </p>
                        ) : null}
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="rec-kind">Tipo</Label>
                        <select
                          id="rec-kind"
                          className={SELECT_CLASS_NAME}
                          {...recurringForm.register("kind")}
                        >
                          {Object.entries(RECURRING_KIND_LABELS).map(([k, label]) => (
                            <option key={k} value={k}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="rec-amount">Importe</Label>
                        <Input
                          id="rec-amount"
                          inputMode="decimal"
                          placeholder="0.00"
                          {...recurringForm.register("amount")}
                        />
                        {recurringForm.formState.errors.amount ? (
                          <p className="text-xs text-destructive">
                            {recurringForm.formState.errors.amount.message}
                          </p>
                        ) : null}
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="rec-currency">Moneda</Label>
                        <select
                          id="rec-currency"
                          className={SELECT_CLASS_NAME}
                          {...recurringForm.register("currency")}
                        >
                          <option value="ARS">ARS</option>
                          <option value="USD">USD</option>
                        </select>
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="rec-payment-method">Medio de pago</Label>
                        <select
                          id="rec-payment-method"
                          className={SELECT_CLASS_NAME}
                          {...recurringForm.register("payment_method")}
                        >
                          {Object.entries(PAYMENT_METHOD_LABELS).map(([k, label]) => (
                            <option key={k} value={k}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="rec-category">Categoría</Label>
                        <select
                          id="rec-category"
                          className={SELECT_CLASS_NAME}
                          {...recurringForm.register("category_id")}
                        >
                          <option value="">Sin categoría</option>
                          {(categoriesQuery.data ?? []).map((cat) => (
                            <option key={cat.id} value={cat.id}>
                              {cat.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      {watchedPaymentMethod === "credit_card" ? (
                        <div className="flex flex-col gap-1.5">
                          <Label htmlFor="rec-card">Tarjeta</Label>
                          <select
                            id="rec-card"
                            className={SELECT_CLASS_NAME}
                            {...recurringForm.register("card_id")}
                          >
                            <option value="">Seleccionar tarjeta</option>
                            {(cardsQuery.data ?? []).map((card) => (
                              <option key={card.id} value={card.id}>
                                {card.name}
                              </option>
                            ))}
                          </select>
                          {recurringForm.formState.errors.card_id ? (
                            <p className="text-xs text-destructive">
                              {recurringForm.formState.errors.card_id.message}
                            </p>
                          ) : null}
                        </div>
                      ) : null}

                      {watchedCurrency === "USD" ? (
                        <>
                          <div className="flex flex-col gap-1.5">
                            <Label htmlFor="rec-origin">Origen legal USD</Label>
                            <select
                              id="rec-origin"
                              className={SELECT_CLASS_NAME}
                              {...recurringForm.register("expense_origin")}
                            >
                              {Object.entries(EXPENSE_ORIGIN_LABELS).map(([k, label]) => (
                                <option key={k} value={k}>
                                  {label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="flex flex-col gap-1.5">
                            <Label htmlFor="rec-settlement">Liquidación USD</Label>
                            <select
                              id="rec-settlement"
                              className={SELECT_CLASS_NAME}
                              {...recurringForm.register("usd_settlement")}
                            >
                              {Object.entries(USD_SETTLEMENT_LABELS).map(([k, label]) => (
                                <option key={k} value={k}>
                                  {label}
                                </option>
                              ))}
                            </select>
                          </div>
                        </>
                      ) : null}

                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="rec-frequency">Frecuencia</Label>
                        <select
                          id="rec-frequency"
                          className={SELECT_CLASS_NAME}
                          {...recurringForm.register("frequency")}
                        >
                          {Object.entries(RECURRING_FREQUENCY_LABELS).map(([k, label]) => (
                            <option key={k} value={k}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="rec-start-date">Fecha de inicio</Label>
                        <Input
                          id="rec-start-date"
                          type="date"
                          aria-invalid={Boolean(recurringForm.formState.errors.start_date)}
                          {...recurringForm.register("start_date")}
                        />
                        {recurringForm.formState.errors.start_date ? (
                          <p className="text-xs text-destructive">
                            {recurringForm.formState.errors.start_date.message}
                          </p>
                        ) : null}
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="rec-next-due">Próximo vencimiento</Label>
                        <Input
                          id="rec-next-due"
                          type="date"
                          aria-invalid={Boolean(recurringForm.formState.errors.next_due_date)}
                          {...recurringForm.register("next_due_date")}
                        />
                        {recurringForm.formState.errors.next_due_date ? (
                          <p className="text-xs text-destructive">
                            {recurringForm.formState.errors.next_due_date.message}
                          </p>
                        ) : null}
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="rec-end-date">Fecha de fin (opcional)</Label>
                        <Input
                          id="rec-end-date"
                          type="date"
                          aria-invalid={Boolean(recurringForm.formState.errors.end_date)}
                          {...recurringForm.register("end_date")}
                        />
                        {recurringForm.formState.errors.end_date ? (
                          <p className="text-xs text-destructive">
                            {recurringForm.formState.errors.end_date.message}
                          </p>
                        ) : null}
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="rec-remind">Avisar días antes</Label>
                        <Input
                          id="rec-remind"
                          type="number"
                          min={0}
                          max={60}
                          aria-invalid={Boolean(recurringForm.formState.errors.remind_days_before)}
                          {...recurringForm.register("remind_days_before")}
                        />
                        {recurringForm.formState.errors.remind_days_before ? (
                          <p className="text-xs text-destructive">
                            {recurringForm.formState.errors.remind_days_before.message}
                          </p>
                        ) : null}
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="rec-notes">Notas (opcional)</Label>
                        <Input
                          id="rec-notes"
                          aria-invalid={Boolean(recurringForm.formState.errors.notes)}
                          {...recurringForm.register("notes")}
                        />
                        {recurringForm.formState.errors.notes ? (
                          <p className="text-xs text-destructive">
                            {recurringForm.formState.errors.notes.message}
                          </p>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-6 sm:col-span-2 lg:col-span-3">
                        <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            className="size-4 accent-primary"
                            {...recurringForm.register("auto_create")}
                          />
                          Generar automáticamente en cron diario (suscripción fija)
                        </label>
                        <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            className="size-4 accent-primary"
                            {...recurringForm.register("active")}
                          />
                          Regla activa
                        </label>
                      </div>

                      <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-3">
                        <Button
                          type="submit"
                          disabled={createRecurring.isPending || updateRecurring.isPending}
                        >
                          {editingRecurring ? "Guardar cambios" : "Crear recurrente"}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => {
                            setShowRecurringForm(false);
                            setEditingRecurring(null);
                          }}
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
                            onClick: () => openEditRecurring(rec),
                          },
                          {
                            label: "Eliminar",
                            icon: <Trash2 className="size-4" />,
                            variant: "destructive",
                            onClick: () => handleDeleteRecurring(rec),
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
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-sm font-medium">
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
                                    openGeneratePanel({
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
                                  onClick={() => handleSkipCycle(rec.id, rec.concept)}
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
                              onClick={() => openEditRecurring(rec)}
                            >
                              <Pencil className="size-4" />
                            </Button>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              aria-label={`Eliminar ${rec.concept}`}
                              onClick={() => handleDeleteRecurring(rec)}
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
        </div>
      ) : null}

      {/* Reminders Tab */}
      {activeTab === "reminders" ? (
        <div className="flex flex-col gap-4">
          <AnimatePresence initial={false}>
            {showReminderForm ? (
              <DeleteCollapseItem key="reminder-form">
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
                    <div>
                      <CardTitle className="text-base">
                        {editingReminder ? "Editar recordatorio" : "Nuevo recordatorio puntual"}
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
                      onClick={() => {
                        setShowReminderForm(false);
                        setEditingReminder(null);
                      }}
                    >
                      <X />
                    </Button>
                  </CardHeader>
                  <CardContent>
                    <form onSubmit={onSubmitReminder} noValidate className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="rem-title">Título</Label>
                        <Input
                          id="rem-title"
                          placeholder="Ej. Pagar patente"
                          {...reminderForm.register("title")}
                        />
                        {reminderForm.formState.errors.title ? (
                          <p className="text-xs text-destructive">
                            {reminderForm.formState.errors.title.message}
                          </p>
                        ) : null}
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="rem-due-date">Fecha de vencimiento</Label>
                        <Input
                          id="rem-due-date"
                          type="date"
                          aria-invalid={Boolean(reminderForm.formState.errors.due_date)}
                          {...reminderForm.register("due_date")}
                        />
                        {reminderForm.formState.errors.due_date ? (
                          <p className="text-xs text-destructive">
                            {reminderForm.formState.errors.due_date.message}
                          </p>
                        ) : null}
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="rem-amount">Importe estimado (opcional)</Label>
                        <Input
                          id="rem-amount"
                          inputMode="decimal"
                          placeholder="Opcional"
                          aria-invalid={Boolean(reminderForm.formState.errors.amount)}
                          {...reminderForm.register("amount")}
                        />
                        {reminderForm.formState.errors.amount ? (
                          <p className="text-xs text-destructive">
                            {reminderForm.formState.errors.amount.message}
                          </p>
                        ) : null}
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="rem-currency">Moneda</Label>
                        <select
                          id="rem-currency"
                          className={SELECT_CLASS_NAME}
                          {...reminderForm.register("currency")}
                        >
                          <option value="ARS">ARS</option>
                          <option value="USD">USD</option>
                        </select>
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="rem-category">Categoría</Label>
                        <select
                          id="rem-category"
                          className={SELECT_CLASS_NAME}
                          {...reminderForm.register("category_id")}
                        >
                          <option value="">Sin categoría</option>
                          {(categoriesQuery.data ?? []).map((cat) => (
                            <option key={cat.id} value={cat.id}>
                              {cat.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="rem-remind">Avisar días antes</Label>
                        <Input
                          id="rem-remind"
                          type="number"
                          min={0}
                          max={60}
                          aria-invalid={Boolean(reminderForm.formState.errors.remind_days_before)}
                          {...reminderForm.register("remind_days_before")}
                        />
                        {reminderForm.formState.errors.remind_days_before ? (
                          <p className="text-xs text-destructive">
                            {reminderForm.formState.errors.remind_days_before.message}
                          </p>
                        ) : null}
                      </div>

                      <div className="flex flex-col gap-1.5 sm:col-span-2 lg:col-span-3">
                        <Label htmlFor="rem-notes">Notas (opcional)</Label>
                        <Input
                          id="rem-notes"
                          aria-invalid={Boolean(reminderForm.formState.errors.notes)}
                          {...reminderForm.register("notes")}
                        />
                        {reminderForm.formState.errors.notes ? (
                          <p className="text-xs text-destructive">
                            {reminderForm.formState.errors.notes.message}
                          </p>
                        ) : null}
                      </div>

                      <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-3">
                        <Button
                          type="submit"
                          disabled={createReminder.isPending || updateReminder.isPending}
                        >
                          {editingReminder ? "Guardar cambios" : "Crear recordatorio"}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => {
                            setShowReminderForm(false);
                            setEditingReminder(null);
                          }}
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
                            onClick: () => openEditReminder(rem),
                          },
                          {
                            label: "Eliminar",
                            icon: <Trash2 className="size-4" />,
                            variant: "destructive",
                            onClick: () => handleDeleteReminder(rem),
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
                              <span className="font-mono text-sm font-medium">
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
                                onClick={() => handleReopenReminder(rem.id, rem.title)}
                              >
                                <RotateCcw data-icon="inline-start" />
                                Reabrir
                              </Button>
                            ) : (
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => handleCompleteReminder(rem.id, rem.title)}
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
                              onClick={() => openEditReminder(rem)}
                            >
                              <Pencil className="size-4" />
                            </Button>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              aria-label={`Eliminar ${rem.title}`}
                              onClick={() => handleDeleteReminder(rem)}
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
        </div>
      ) : null}
    </div>
  );
}
