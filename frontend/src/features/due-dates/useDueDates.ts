import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiClient, extractApiErrorMessage } from "@/services/api/client";
import type { components } from "@/services/api/schema";

export type RecurringExpenseResponse = components["schemas"]["RecurringExpenseResponse"];
export type RecurringExpenseCreateRequest = components["schemas"]["RecurringExpenseCreateRequest"];
export type RecurringExpenseUpdateRequest = components["schemas"]["RecurringExpenseUpdateRequest"];
export type RecurringGenerateRequest = components["schemas"]["RecurringGenerateRequest"];
export type RecurringKind = RecurringExpenseResponse["kind"];
export type RecurringFrequency = RecurringExpenseResponse["frequency"];
export type ReminderResponse = components["schemas"]["ReminderResponse"];
export type ReminderCreateRequest = components["schemas"]["ReminderCreateRequest"];
export type ReminderUpdateRequest = components["schemas"]["ReminderUpdateRequest"];
export type DueCalendarItem = components["schemas"]["DueCalendarItem"];
export type DueCalendarResponse = components["schemas"]["DueCalendarResponse"];
export type DueAlertsSummaryResponse = components["schemas"]["DueAlertsSummaryResponse"];
export type DueStatus = DueCalendarItem["due_status"];
export type DueSourceType = DueCalendarItem["source_type"];

export const DUE_DATES_QUERY_KEYS = {
  calendar: (year: number, month: number, includeCompleted: boolean) =>
    ["due-dates", year, month, includeCompleted] as const,
  alerts: ["due-alerts"] as const,
  recurring: ["recurring-expenses"] as const,
  reminders: ["reminders"] as const,
};

function invalidateDueRelated(queryClient: ReturnType<typeof useQueryClient>) {
  queryClient.invalidateQueries({ queryKey: ["due-dates"] });
  queryClient.invalidateQueries({ queryKey: DUE_DATES_QUERY_KEYS.alerts });
  queryClient.invalidateQueries({ queryKey: DUE_DATES_QUERY_KEYS.recurring });
  queryClient.invalidateQueries({ queryKey: DUE_DATES_QUERY_KEYS.reminders });
  queryClient.invalidateQueries({ queryKey: ["expenses"] });
  queryClient.invalidateQueries({ queryKey: ["dashboard"] });
  queryClient.invalidateQueries({ queryKey: ["budgets"] });
  queryClient.invalidateQueries({ queryKey: ["card-statements"] });
}

export function useDueCalendar(year: number, month: number, includeCompleted: boolean) {
  return useQuery({
    queryKey: DUE_DATES_QUERY_KEYS.calendar(year, month, includeCompleted),
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/due-dates", {
        params: { query: { year, month, include_completed: includeCompleted } },
      });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo cargar el calendario."));
      }
      return data;
    },
  });
}

export function useDueAlerts(enabled = true) {
  return useQuery({
    queryKey: DUE_DATES_QUERY_KEYS.alerts,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/due-dates/alerts", {
        params: { query: { limit: 6 } },
      });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudieron cargar las alertas."));
      }
      return data;
    },
    enabled,
    staleTime: 60_000,
  });
}

export function useRecurringExpenses() {
  return useQuery({
    queryKey: DUE_DATES_QUERY_KEYS.recurring,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/recurring-expenses");
      if (error || !data) {
        throw new Error(
          extractApiErrorMessage(error, "No se pudieron cargar los gastos recurrentes."),
        );
      }
      return data;
    },
  });
}

export function useCreateRecurringMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: RecurringExpenseCreateRequest) => {
      const { data, error } = await apiClient.POST("/api/v1/recurring-expenses", { body });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo crear el gasto recurrente."));
      }
      return data;
    },
    onSuccess: () => invalidateDueRelated(queryClient),
  });
}

export function useUpdateRecurringMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      body,
    }: {
      id: string;
      body: RecurringExpenseUpdateRequest;
    }) => {
      const { data, error } = await apiClient.PUT("/api/v1/recurring-expenses/{recurring_id}", {
        params: { path: { recurring_id: id } },
        body,
      });
      if (error || !data) {
        throw new Error(
          extractApiErrorMessage(error, "No se pudo actualizar el gasto recurrente."),
        );
      }
      return data;
    },
    onSuccess: () => invalidateDueRelated(queryClient),
  });
}

export function useDeleteRecurringMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await apiClient.DELETE("/api/v1/recurring-expenses/{recurring_id}", {
        params: { path: { recurring_id: id } },
      });
      if (error) {
        throw new Error(
          extractApiErrorMessage(error, "No se pudo eliminar el gasto recurrente."),
        );
      }
    },
    onSuccess: () => invalidateDueRelated(queryClient),
  });
}

export function useGenerateRecurringMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      body,
    }: {
      id: string;
      body: RecurringGenerateRequest;
    }) => {
      const { data, error } = await apiClient.POST(
        "/api/v1/recurring-expenses/{recurring_id}/generate",
        {
          params: { path: { recurring_id: id } },
          body,
        },
      );
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo registrar el gasto."));
      }
      return data;
    },
    onSuccess: () => invalidateDueRelated(queryClient),
  });
}

export function useSkipRecurringMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await apiClient.POST(
        "/api/v1/recurring-expenses/{recurring_id}/skip",
        {
          params: { path: { recurring_id: id } },
        },
      );
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo omitir el ciclo."));
      }
      return data;
    },
    onSuccess: () => invalidateDueRelated(queryClient),
  });
}

export function useReminders() {
  return useQuery({
    queryKey: DUE_DATES_QUERY_KEYS.reminders,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/reminders");
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudieron cargar los recordatorios."));
      }
      return data;
    },
  });
}

export function useCreateReminderMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: ReminderCreateRequest) => {
      const { data, error } = await apiClient.POST("/api/v1/reminders", { body });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo crear el recordatorio."));
      }
      return data;
    },
    onSuccess: () => invalidateDueRelated(queryClient),
  });
}

export function useUpdateReminderMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, body }: { id: string; body: ReminderUpdateRequest }) => {
      const { data, error } = await apiClient.PUT("/api/v1/reminders/{reminder_id}", {
        params: { path: { reminder_id: id } },
        body,
      });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo actualizar el recordatorio."));
      }
      return data;
    },
    onSuccess: () => invalidateDueRelated(queryClient),
  });
}

export function useCompleteReminderMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await apiClient.POST("/api/v1/reminders/{reminder_id}/complete", {
        params: { path: { reminder_id: id } },
      });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo completar el recordatorio."));
      }
      return data;
    },
    onSuccess: () => invalidateDueRelated(queryClient),
  });
}

export function useReopenReminderMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await apiClient.POST("/api/v1/reminders/{reminder_id}/reopen", {
        params: { path: { reminder_id: id } },
      });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo reabrir el recordatorio."));
      }
      return data;
    },
    onSuccess: () => invalidateDueRelated(queryClient),
  });
}

export function useDeleteReminderMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await apiClient.DELETE("/api/v1/reminders/{reminder_id}", {
        params: { path: { reminder_id: id } },
      });
      if (error) {
        throw new Error(extractApiErrorMessage(error, "No se pudo eliminar el recordatorio."));
      }
    },
    onSuccess: () => invalidateDueRelated(queryClient),
  });
}
