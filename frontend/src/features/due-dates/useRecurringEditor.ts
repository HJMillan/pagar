import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { toast } from "@/components/ui/toast";
import {
  useCreateRecurringMutation,
  useUpdateRecurringMutation,
  type RecurringExpenseResponse,
  type RecurringFrequency,
  type RecurringKind,
} from "@/features/due-dates/useDueDates";
import {
  getTodayArIso,
  isValidPositiveDecimal,
  normalizeDecimalInput,
  toDecimalInput,
} from "@/utils/format";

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

function emptyRecurring(): RecurringFormValues {
  const today = getTodayArIso();
  return {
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
  };
}

function toRecurringFormValues(rec: RecurringExpenseResponse): RecurringFormValues {
  return {
    concept: rec.concept,
    kind: rec.kind,
    amount: toDecimalInput(rec.amount),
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
  };
}

/**
 * Form state for recurring expenses and subscriptions. It lives above the tabs so switching between them
 * does not lose what the user already typed.
 */
export function useRecurringEditor(onSaved: () => void) {
  const [isOpen, setIsOpen] = useState(false);
  const [editing, setEditing] = useState<RecurringExpenseResponse | null>(null);
  const createMutation = useCreateRecurringMutation();
  const updateMutation = useUpdateRecurringMutation();
  const form = useForm<RecurringFormValues>({
    resolver: zodResolver(recurringSchema),
    defaultValues: emptyRecurring(),
  });

  const openNew = () => {
    setEditing(null);
    form.reset(emptyRecurring());
    setIsOpen(true);
  };

  const openEdit = (rec: RecurringExpenseResponse) => {
    setEditing(rec);
    form.reset(toRecurringFormValues(rec));
    setIsOpen(true);
  };

  const close = () => {
    setIsOpen(false);
    setEditing(null);
  };

  const onSubmit = form.handleSubmit(async (values) => {
    const commonBody = {
      concept: values.concept.trim(),
      kind: values.kind as RecurringKind,
      amount: normalizeDecimalInput(values.amount),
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
      day_of_month: editing?.day_of_month ?? null,
      start_date: values.start_date,
      next_due_date: values.next_due_date,
      end_date: values.end_date || null,
      auto_create: values.auto_create,
      remind_days_before: Number(values.remind_days_before),
      active: values.active,
      notes: values.notes.trim() || null,
    };

    try {
      if (editing) {
        await updateMutation.mutateAsync({ id: editing.id, body: commonBody });
        toast.success("Gasto recurrente actualizado.");
      } else {
        await createMutation.mutateAsync(commonBody);
        toast.success("Gasto recurrente creado.");
      }
      close();
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo guardar la regla.");
    }
  });

  return {
    form,
    isOpen,
    editing,
    isSaving: createMutation.isPending || updateMutation.isPending,
    openNew,
    openEdit,
    close,
    onSubmit,
  };
}

export type RecurringEditor = ReturnType<typeof useRecurringEditor>;
