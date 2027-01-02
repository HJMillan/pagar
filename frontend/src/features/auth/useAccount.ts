import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { AUTH_QUERY_KEYS } from "@/features/auth/useAuth";
import { triggerBlobDownload } from "@/features/reports/useReports";
import { apiClient, extractApiErrorMessage } from "@/services/api/client";
import type { components } from "@/services/api/schema";
import { getTodayArIso } from "@/utils/format";

export type Session = components["schemas"]["SessionResponse"];

const SESSIONS_QUERY_KEY = ["auth", "sessions"] as const;

export function usePasswordResetRequest() {
  return useMutation({
    mutationFn: async (email: string) => {
      const { data, error } = await apiClient.POST("/api/v1/auth/password-reset", {
        body: { email },
      });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo pedir el enlace."));
      }
      return data.message;
    },
  });
}

export function usePasswordResetConfirm() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: components["schemas"]["PasswordResetConfirmRequest"]) => {
      const { data, error } = await apiClient.POST("/api/v1/auth/password-reset/confirm", {
        body,
      });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo cambiar la contraseña."));
      }
      return data.message;
    },
    // The server closes every session, this one included
    onSuccess: () => {
      queryClient.clear();
      queryClient.setQueryData(AUTH_QUERY_KEYS.me, null);
    },
  });
}

/** Opening the page is what confirms, so it is a query: it runs once per link. */
export function useEmailConfirmation(token: string | null) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: ["auth", "email-confirmation", token],
    enabled: token !== null,
    retry: false,
    staleTime: Infinity,
    queryFn: async () => {
      const { data, error } = await apiClient.POST("/api/v1/auth/email-verification/confirm", {
        body: { token: token ?? "" },
      });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo verificar el email."));
      }
      void queryClient.invalidateQueries({ queryKey: AUTH_QUERY_KEYS.me });
      return data.message;
    },
  });
}

export function useSendVerification() {
  return useMutation({
    mutationFn: async () => {
      const { data, error } = await apiClient.POST("/api/v1/auth/email-verification");
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo enviar el email."));
      }
      return data.message;
    },
  });
}

export function useChangePassword() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: components["schemas"]["ChangePasswordRequest"]) => {
      const { data, error } = await apiClient.PUT("/api/v1/auth/password", { body });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo cambiar la contraseña."));
      }
      return data.message;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: SESSIONS_QUERY_KEY }),
  });
}

export function useSessions() {
  return useQuery({
    queryKey: SESSIONS_QUERY_KEY,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/auth/sessions");
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudieron cargar tus sesiones."));
      }
      return data;
    },
  });
}

/** Closes one session or, without an id, all but this one. */
export function useCloseSessions() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (sessionId?: string) => {
      const { error } = sessionId
        ? await apiClient.DELETE("/api/v1/auth/sessions/{session_id}", {
            params: { path: { session_id: sessionId } },
          })
        : await apiClient.DELETE("/api/v1/auth/sessions");
      if (error) {
        throw new Error(extractApiErrorMessage(error, "No se pudo cerrar la sesión."));
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: SESSIONS_QUERY_KEY }),
  });
}

export function useExportAccountData() {
  return useMutation({
    mutationFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/auth/account/export", {
        parseAs: "blob",
      });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudieron descargar tus datos."));
      }
      triggerBlobDownload(data as unknown as Blob, `pagar_mis_datos_${getTodayArIso()}.json`);
    },
  });
}

export function useDeleteAccount() {
  return useMutation({
    mutationFn: async (password: string) => {
      const { data, error } = await apiClient.POST("/api/v1/auth/account/delete", {
        body: { password },
      });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo eliminar la cuenta."));
      }
      return data.message;
    },
  });
}
