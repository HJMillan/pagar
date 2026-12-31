import { toast } from "@/components/ui/toast";
import {
  useCompleteReminderMutation,
  useReopenReminderMutation,
  useSkipRecurringMutation,
} from "@/features/due-dates/useDueDates";

/** Quick actions offered both in the calendar and in each list. */
export function useDueActions(onSaved: () => void) {
  const skipMutation = useSkipRecurringMutation();
  const completeMutation = useCompleteReminderMutation();
  const reopenMutation = useReopenReminderMutation();

  const skipCycle = async (id: string, title: string) => {
    try {
      await skipMutation.mutateAsync(id);
      toast.info(`Ciclo omitido para "${title}".`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo omitir el ciclo.");
    }
  };

  const completeReminder = async (id: string, title: string) => {
    try {
      await completeMutation.mutateAsync(id);
      toast.success(`"${title}" marcado como completado.`);
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo completar el recordatorio.");
    }
  };

  const reopenReminder = async (id: string, title: string) => {
    try {
      await reopenMutation.mutateAsync(id);
      toast.info(`"${title}" reabierto.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo reabrir el recordatorio.");
    }
  };

  return {
    skipCycle,
    completeReminder,
    reopenReminder,
    isSkipping: skipMutation.isPending,
    isCompleting: completeMutation.isPending,
    isReopening: reopenMutation.isPending,
  };
}

export type DueActions = ReturnType<typeof useDueActions>;
