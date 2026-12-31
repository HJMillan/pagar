import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { toast } from "@/components/ui/toast";
import {
  useCreateReminderMutation,
  useUpdateReminderMutation,
  type ReminderResponse,
} from "@/features/due-dates/useDueDates";
import {
  getTodayArIso,
  isValidPositiveDecimal,
  normalizeDecimalInput,
  toDecimalInput,
} from "@/utils/format";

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

function emptyReminder(): ReminderFormValues {
  return {
    title: "",
    due_date: getTodayArIso(),
    amount: "",
    currency: "ARS",
    category_id: "",
    remind_days_before: "3",
    notes: "",
  };
}

function toReminderFormValues(rem: ReminderResponse): ReminderFormValues {
  return {
    title: rem.title,
    due_date: rem.due_date,
    amount: toDecimalInput(rem.amount ?? ""),
    currency: rem.currency,
    category_id: rem.category_id ?? "",
    remind_days_before: String(rem.remind_days_before),
    notes: rem.notes ?? "",
  };
}

/**
 * Form state for one-off reminders. It lives above the tabs so switching between them
 * does not lose what the user already typed.
 */
export function useReminderEditor(onSaved: () => void) {
  const [isOpen, setIsOpen] = useState(false);
  const [editing, setEditing] = useState<ReminderResponse | null>(null);
  const createMutation = useCreateReminderMutation();
  const updateMutation = useUpdateReminderMutation();
  const form = useForm<ReminderFormValues>({
    resolver: zodResolver(reminderSchema),
    defaultValues: emptyReminder(),
  });

  const openNew = () => {
    setEditing(null);
    form.reset(emptyReminder());
    setIsOpen(true);
  };

  const openEdit = (rem: ReminderResponse) => {
    setEditing(rem);
    form.reset(toReminderFormValues(rem));
    setIsOpen(true);
  };

  const close = () => {
    setIsOpen(false);
    setEditing(null);
  };

  const onSubmit = form.handleSubmit(async (values) => {
    const body = {
      title: values.title.trim(),
      due_date: values.due_date,
      amount: values.amount.trim() ? normalizeDecimalInput(values.amount) : null,
      currency: values.currency,
      category_id: values.category_id || null,
      remind_days_before: Number(values.remind_days_before),
      notes: values.notes.trim() || null,
    };
    try {
      if (editing) {
        await updateMutation.mutateAsync({ id: editing.id, body });
        toast.success("Recordatorio actualizado.");
      } else {
        await createMutation.mutateAsync(body);
        toast.success("Recordatorio creado.");
      }
      close();
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo guardar el recordatorio.");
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

export type ReminderEditor = ReturnType<typeof useReminderEditor>;
