import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { EXPENSE_QUERY_KEYS } from "@/features/expenses/useExpenses";
import { apiClient, extractApiErrorMessage } from "@/services/api/client";
import type { components } from "@/services/api/schema";

export type CreditCard = components["schemas"]["CardResponse"];
export type CardCreatePayload = components["schemas"]["CardCreateRequest"];
export type CardStatement = components["schemas"]["CardStatementResponse"];
export type CardStatementForDate = components["schemas"]["CardStatementForDateResponse"];
export type CardStatementDetail = components["schemas"]["CardStatementDetailResponse"];
export type StatementStatus = components["schemas"]["CardStatementResponse"]["status"];
export type InstallmentPlan = components["schemas"]["InstallmentPlanResponse"];
export type InstallmentPlanDetail = components["schemas"]["InstallmentPlanDetailResponse"];
export type InstallmentPlanCreatePayload = components["schemas"]["InstallmentPlanCreateRequest"];
export type MonthlyCommitment = components["schemas"]["MonthlyCommitmentResponse"];

export const CARDS_QUERY_KEYS = {
  cards: ["cards"] as const,
  statements: ["card-statements"] as const,
  statementForDate: (cardId: string, date: string) =>
    ["card-statements", "for-date", cardId, date] as const,
  statementDetail: (id: string) => ["card-statements", "detail", id] as const,
  plans: ["installment-plans"] as const,
  commitments: ["installment-plans", "commitments"] as const,
};

export function useCards() {
  return useQuery({
    queryKey: CARDS_QUERY_KEYS.cards,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/cards");
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudieron cargar las tarjetas."));
      }
      return data;
    },
  });
}

/** Statement that a purchase on that date goes to. Without a card it does not ask. */
export function useStatementForDate(cardId: string, expenseDate: string) {
  return useQuery({
    queryKey: CARDS_QUERY_KEYS.statementForDate(cardId, expenseDate),
    enabled: cardId !== "" && expenseDate.length === 10,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/cards/{card_id}/statement-for-date", {
        params: { path: { card_id: cardId }, query: { expense_date: expenseDate } },
      });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo calcular el resumen."));
      }
      return data;
    },
  });
}

export function useCreateCardMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: CardCreatePayload) => {
      const { data, error } = await apiClient.POST("/api/v1/cards", { body: payload });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo crear la tarjeta."));
      }
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CARDS_QUERY_KEYS.cards });
    },
  });
}

export function useDeleteCardMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await apiClient.DELETE("/api/v1/cards/{card_id}", {
        params: { path: { card_id: id } },
      });
      if (error) {
        throw new Error(extractApiErrorMessage(error, "No se pudo eliminar la tarjeta."));
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CARDS_QUERY_KEYS.cards });
    },
  });
}

export function useCardStatements(cardId?: string, statusFilter?: StatementStatus | "") {
  return useQuery({
    queryKey: [...CARDS_QUERY_KEYS.statements, cardId ?? "", statusFilter ?? ""],
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/card-statements", {
        params: {
          query: {
            card_id: cardId || undefined,
            status: statusFilter || undefined,
          },
        },
      });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudieron cargar los resúmenes."));
      }
      return data;
    },
  });
}

export function useCardStatementDetail(statementId: string | null) {
  return useQuery({
    queryKey: CARDS_QUERY_KEYS.statementDetail(statementId ?? ""),
    enabled: Boolean(statementId),
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/card-statements/{statement_id}", {
        params: { path: { statement_id: statementId! } },
      });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo cargar el detalle del resumen."));
      }
      return data;
    },
  });
}

export function useConfirmStatementMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      officialExchangeRate,
    }: {
      id: string;
      officialExchangeRate?: string | null;
    }) => {
      const { data, error } = await apiClient.POST(
        "/api/v1/card-statements/{statement_id}/confirm",
        {
          params: { path: { statement_id: id } },
          body: {
            official_exchange_rate: officialExchangeRate || null,
          },
        },
      );
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo confirmar el resumen."));
      }
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CARDS_QUERY_KEYS.statements });
      void queryClient.invalidateQueries({ queryKey: CARDS_QUERY_KEYS.plans });
      void queryClient.invalidateQueries({ queryKey: CARDS_QUERY_KEYS.commitments });
      void queryClient.invalidateQueries({ queryKey: EXPENSE_QUERY_KEYS.expenses });
    },
  });
}

export function useConfirmStatementExpenseMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      statementId,
      expenseId,
      officialExchangeRate,
      usdSettlement,
    }: {
      statementId: string;
      expenseId: string;
      officialExchangeRate: string;
      usdSettlement?: "own_usd" | "ars_card" | null;
    }) => {
      const { data, error } = await apiClient.POST(
        "/api/v1/card-statements/{statement_id}/expenses/{expense_id}/confirm",
        {
          params: { path: { statement_id: statementId, expense_id: expenseId } },
          body: {
            official_exchange_rate: officialExchangeRate,
            usd_settlement: usdSettlement ?? null,
          },
        },
      );
      if (error || !data) {
        throw new Error(
          extractApiErrorMessage(error, "No se pudo confirmar el consumo USD."),
        );
      }
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CARDS_QUERY_KEYS.statements });
      void queryClient.invalidateQueries({ queryKey: CARDS_QUERY_KEYS.plans });
      void queryClient.invalidateQueries({ queryKey: CARDS_QUERY_KEYS.commitments });
      void queryClient.invalidateQueries({ queryKey: EXPENSE_QUERY_KEYS.expenses });
    },
  });
}

export function useMarkStatementPaidMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await apiClient.POST(
        "/api/v1/card-statements/{statement_id}/mark-paid",
        { params: { path: { statement_id: id } } },
      );
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo marcar como pagado."));
      }
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CARDS_QUERY_KEYS.statements });
      void queryClient.invalidateQueries({ queryKey: CARDS_QUERY_KEYS.plans });
      void queryClient.invalidateQueries({ queryKey: CARDS_QUERY_KEYS.commitments });
      void queryClient.invalidateQueries({ queryKey: EXPENSE_QUERY_KEYS.expenses });
    },
  });
}

export function useReopenStatementMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await apiClient.POST(
        "/api/v1/card-statements/{statement_id}/reopen",
        { params: { path: { statement_id: id } } },
      );
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo reabrir el resumen."));
      }
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CARDS_QUERY_KEYS.statements });
      void queryClient.invalidateQueries({ queryKey: CARDS_QUERY_KEYS.plans });
      void queryClient.invalidateQueries({ queryKey: CARDS_QUERY_KEYS.commitments });
      void queryClient.invalidateQueries({ queryKey: EXPENSE_QUERY_KEYS.expenses });
    },
  });
}

export function useInstallmentPlans(cardId?: string) {
  return useQuery({
    queryKey: [...CARDS_QUERY_KEYS.plans, cardId ?? ""],
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/installment-plans", {
        params: { query: { card_id: cardId || undefined } },
      });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudieron cargar los planes."));
      }
      return data;
    },
  });
}

export function useInstallmentCommitments(cardId?: string) {
  return useQuery({
    queryKey: [...CARDS_QUERY_KEYS.commitments, cardId ?? ""],
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/installment-plans/commitments", {
        params: { query: { card_id: cardId || undefined } },
      });
      if (error || !data) {
        throw new Error(
          extractApiErrorMessage(error, "No se pudieron cargar los compromisos futuros."),
        );
      }
      return data;
    },
  });
}

export function useCreateInstallmentPlanMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: InstallmentPlanCreatePayload) => {
      const { data, error } = await apiClient.POST("/api/v1/installment-plans", {
        body: payload,
      });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo crear el plan de cuotas."));
      }
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CARDS_QUERY_KEYS.plans });
      void queryClient.invalidateQueries({ queryKey: CARDS_QUERY_KEYS.statements });
      void queryClient.invalidateQueries({ queryKey: CARDS_QUERY_KEYS.commitments });
      void queryClient.invalidateQueries({ queryKey: EXPENSE_QUERY_KEYS.expenses });
    },
  });
}

export function useCancelInstallmentPlanMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await apiClient.POST(
        "/api/v1/installment-plans/{plan_id}/cancel",
        { params: { path: { plan_id: id } } },
      );
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo anular el plan."));
      }
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CARDS_QUERY_KEYS.plans });
      void queryClient.invalidateQueries({ queryKey: CARDS_QUERY_KEYS.statements });
      void queryClient.invalidateQueries({ queryKey: CARDS_QUERY_KEYS.commitments });
      void queryClient.invalidateQueries({ queryKey: EXPENSE_QUERY_KEYS.expenses });
    },
  });
}
