import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiClient, extractApiErrorMessage } from "@/services/api/client";
import type { components } from "@/services/api/schema";

export type ExchangeRate = components["schemas"]["ExchangeRateResponse"];
export type LatestExchangeRate = components["schemas"]["LatestExchangeRateResponse"];
export type ManualExchangeRatePayload = components["schemas"]["ManualExchangeRateCreateRequest"];
export type QuoteKind = components["schemas"]["ExchangeRateResponse"]["quote_kind"];
export type ChargeRule = components["schemas"]["ChargeRuleResponse"];
export type ChargeRuleCreatePayload = components["schemas"]["ChargeRuleCreateRequest"];
export type ChargeRuleUpdatePayload = components["schemas"]["ChargeRuleUpdateRequest"];

export interface ExchangeRateFilters {
  page: number;
  pageSize: number;
  quoteKind?: QuoteKind | "";
}

export const EXCHANGE_QUERY_KEYS = {
  all: ["exchange-rates"] as const,
  latest: (quoteKind: QuoteKind) => ["exchange-rates", "latest", quoteKind] as const,
  list: (filters: ExchangeRateFilters) => ["exchange-rates", "list", filters] as const,
  chargeRules: ["charge-rules"] as const,
};

export function useLatestExchangeRate(quoteKind: QuoteKind) {
  return useQuery({
    queryKey: EXCHANGE_QUERY_KEYS.latest(quoteKind),
    retry: false,
    queryFn: async () => {
      const { data, error, response } = await apiClient.GET("/api/v1/exchange-rates/latest", {
        params: { query: { quote_kind: quoteKind } },
      });
      if (response.status === 404) {
        return null;
      }
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo obtener la cotización."));
      }
      return data;
    },
  });
}

export function useExchangeRatesHistory(filters: ExchangeRateFilters) {
  return useQuery({
    queryKey: EXCHANGE_QUERY_KEYS.list(filters),
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/exchange-rates", {
        params: {
          query: {
            page: filters.page,
            page_size: filters.pageSize,
            quote_kind: filters.quoteKind || undefined,
          },
        },
      });
      if (error || !data) {
        throw new Error(
          extractApiErrorMessage(error, "No se pudo cargar el historial de cotizaciones."),
        );
      }
      return data;
    },
  });
}

export function useCreateManualExchangeRateMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: ManualExchangeRatePayload) => {
      const { data, error } = await apiClient.POST("/api/v1/exchange-rates", { body: payload });
      if (error || !data) {
        throw new Error(
          extractApiErrorMessage(error, "No se pudo guardar la cotización manual."),
        );
      }
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: EXCHANGE_QUERY_KEYS.all });
    },
  });
}

export function useChargeRules() {
  return useQuery({
    queryKey: EXCHANGE_QUERY_KEYS.chargeRules,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/charge-rules");
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudieron cargar las reglas fiscales."));
      }
      return data;
    },
  });
}

export function useCreateChargeRuleMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: ChargeRuleCreatePayload) => {
      const { data, error } = await apiClient.POST("/api/v1/charge-rules", { body: payload });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo crear la regla fiscal."));
      }
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: EXCHANGE_QUERY_KEYS.chargeRules });
    },
  });
}

export function useUpdateChargeRuleMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: ChargeRuleUpdatePayload }) => {
      const { data, error } = await apiClient.PUT("/api/v1/charge-rules/{rule_id}", {
        params: { path: { rule_id: id } },
        body: payload,
      });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo actualizar la regla fiscal."));
      }
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: EXCHANGE_QUERY_KEYS.chargeRules });
    },
  });
}

export function useDeleteChargeRuleMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await apiClient.DELETE("/api/v1/charge-rules/{rule_id}", {
        params: { path: { rule_id: id } },
      });
      if (error) {
        throw new Error(extractApiErrorMessage(error, "No se pudo eliminar la regla fiscal."));
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: EXCHANGE_QUERY_KEYS.chargeRules });
    },
  });
}
