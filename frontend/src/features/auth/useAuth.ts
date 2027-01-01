import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiClient, extractApiErrorMessage, refreshSession } from "@/services/api/client";
import type { components } from "@/services/api/schema";

export type User = components["schemas"]["UserResponse"];
export type LoginPayload = components["schemas"]["LoginRequest"];
export type RegisterPayload = components["schemas"]["RegisterRequest"];

export const AUTH_QUERY_KEYS = {
  me: ["auth", "me"] as const,
  config: ["auth", "config"] as const,
  settings: ["settings"] as const,
  provinces: ["charge-rules", "provinces"] as const,
};

async function fetchCurrentUser(): Promise<User | null> {
  const initial = await apiClient.GET("/api/v1/auth/me");
  if (initial.data) {
    return initial.data;
  }

  // Only a rejected session signs the user out: a server failure says nothing about it.
  if (initial.response.status === 401) {
    const { outcome, user } = await refreshSession();
    if (outcome === "expired") return null;
    if (user) return user;
    if (outcome === "renewed") {
      const retried = await apiClient.GET("/api/v1/auth/me");
      if (retried.data) return retried.data;
      if (retried.response.status === 401) return null;
    }
  }
  throw new Error("No se pudo verificar tu sesión.");
}

export function useAuthConfig() {
  return useQuery({
    queryKey: AUTH_QUERY_KEYS.config,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/auth/config");
      if (error || !data) {
        throw new Error("No se pudo obtener la configuración de acceso.");
      }
      return data;
    },
  });
}

export function useProvinces() {
  return useQuery({
    queryKey: AUTH_QUERY_KEYS.provinces,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/charge-rules/provinces");
      if (error || !data) {
        throw new Error("No se pudieron cargar las provincias.");
      }
      return data;
    },
    staleTime: 1000 * 60 * 60,
  });
}

export function useCurrentUser() {
  return useQuery({
    queryKey: AUTH_QUERY_KEYS.me,
    queryFn: fetchCurrentUser,
    retry: false,
    staleTime: 60_000,
  });
}

export function useUserSettings(enabled = true) {
  return useQuery({
    queryKey: AUTH_QUERY_KEYS.settings,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/settings");
      if (error || !data) {
        throw new Error("No se pudieron cargar los ajustes.");
      }
      return data;
    },
    enabled,
    staleTime: 60_000,
  });
}

export function useLoginMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: LoginPayload) => {
      const { data, error } = await apiClient.POST("/api/v1/auth/login", { body: payload });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo iniciar sesión."));
      }
      return data;
    },
    onSuccess: (user) => {
      queryClient.clear();
      queryClient.setQueryData(AUTH_QUERY_KEYS.me, user);
      void queryClient.invalidateQueries({ queryKey: AUTH_QUERY_KEYS.settings });
    },
  });
}

export function useRegisterMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: RegisterPayload) => {
      const { data, error } = await apiClient.POST("/api/v1/auth/register", { body: payload });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudo crear la cuenta."));
      }
      return data;
    },
    onSuccess: (user) => {
      queryClient.clear();
      queryClient.setQueryData(AUTH_QUERY_KEYS.me, user);
      void queryClient.invalidateQueries({ queryKey: AUTH_QUERY_KEYS.settings });
    },
  });
}

export function useLogoutMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      await apiClient.POST("/api/v1/auth/logout");
    },
    onSettled: () => {
      queryClient.clear();
      queryClient.setQueryData(AUTH_QUERY_KEYS.me, null);
    },
  });
}
