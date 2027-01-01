import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";

import {
  AUTH_QUERY_KEYS,
  useCurrentUser,
  useLoginMutation,
  useLogoutMutation,
  useRegisterMutation,
} from "@/features/auth/useAuth";
import { apiClient } from "@/services/api/client";
import { server } from "@/test/server";

const USER_B = {
  id: "00000000-0000-0000-0000-000000000002",
  name: "User B",
  email: "b@pag.ar",
  role: "user" as const,
  created_at: "2026-12-30T00:00:00Z",
};

function createSeededQueryClient(): QueryClient {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  queryClient.setQueryData(AUTH_QUERY_KEYS.me, {
    id: "00000000-0000-0000-0000-000000000001",
    name: "User A",
    email: "a@pag.ar",
    role: "user",
    created_at: "2026-12-29T00:00:00Z",
  });
  queryClient.setQueryData(["expenses"], [{ id: "exp-a" }]);
  queryClient.setQueryData(["dashboard"], { total: "50000.00" });
  queryClient.setQueryData(["cards"], [{ id: "card-a" }]);
  queryClient.setQueryData(["budgets"], [{ id: "bud-a" }]);
  queryClient.setQueryData(["incomes"], [{ id: "inc-a" }]);
  queryClient.setQueryData(["due-alerts"], { alert_count: 2 });
  queryClient.setQueryData(AUTH_QUERY_KEYS.settings, { province_code: "AR-C" });
  return queryClient;
}

function makeWrapper(queryClient: QueryClient) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

describe("useAuth cache isolation", () => {
  it("clears all user-scoped cached queries on logout and sets me to null", async () => {
    server.use(
      http.post("*/api/v1/auth/logout", () =>
        HttpResponse.json({ message: "Sesión cerrada correctamente." }),
      ),
    );
    const queryClient = createSeededQueryClient();
    const { result } = renderHook(() => useLogoutMutation(), {
      wrapper: makeWrapper(queryClient),
    });

    await act(async () => {
      await result.current.mutateAsync();
    });

    expect(queryClient.getQueryData(AUTH_QUERY_KEYS.me)).toBeNull();
    expect(queryClient.getQueryData(["expenses"])).toBeUndefined();
    expect(queryClient.getQueryData(["dashboard"])).toBeUndefined();
    expect(queryClient.getQueryData(["cards"])).toBeUndefined();
    expect(queryClient.getQueryData(["budgets"])).toBeUndefined();
    expect(queryClient.getQueryData(["incomes"])).toBeUndefined();
    expect(queryClient.getQueryData(["due-alerts"])).toBeUndefined();
    expect(queryClient.getQueryData(AUTH_QUERY_KEYS.settings)).toBeUndefined();
  });

  it("clears stale user cache before setting new user on login", async () => {
    server.use(http.post("*/api/v1/auth/login", () => HttpResponse.json(USER_B)));
    const queryClient = createSeededQueryClient();
    const { result } = renderHook(() => useLoginMutation(), {
      wrapper: makeWrapper(queryClient),
    });

    await act(async () => {
      await result.current.mutateAsync({ email: "b@pag.ar", password: "Password123!" });
    });

    expect(queryClient.getQueryData(AUTH_QUERY_KEYS.me)).toEqual(USER_B);
    expect(queryClient.getQueryData(["expenses"])).toBeUndefined();
    expect(queryClient.getQueryData(["dashboard"])).toBeUndefined();
    expect(queryClient.getQueryData(["cards"])).toBeUndefined();
    expect(queryClient.getQueryData(["budgets"])).toBeUndefined();
    expect(queryClient.getQueryData(["incomes"])).toBeUndefined();
    expect(queryClient.getQueryData(["due-alerts"])).toBeUndefined();
  });

  it("clears stale user cache before setting new user on register", async () => {
    server.use(http.post("*/api/v1/auth/register", () => HttpResponse.json(USER_B, { status: 201 })));
    const queryClient = createSeededQueryClient();
    const { result } = renderHook(() => useRegisterMutation(), {
      wrapper: makeWrapper(queryClient),
    });

    await act(async () => {
      await result.current.mutateAsync({
        name: "User B",
        email: "b@pag.ar",
        password: "Password123!",
        province_code: "AR-B",
      });
    });

    expect(queryClient.getQueryData(AUTH_QUERY_KEYS.me)).toEqual(USER_B);
    expect(queryClient.getQueryData(["expenses"])).toBeUndefined();
    expect(queryClient.getQueryData(["dashboard"])).toBeUndefined();
    expect(queryClient.getQueryData(["cards"])).toBeUndefined();
    expect(queryClient.getQueryData(["budgets"])).toBeUndefined();
    expect(queryClient.getQueryData(["incomes"])).toBeUndefined();
    expect(queryClient.getQueryData(["due-alerts"])).toBeUndefined();
  });
});

describe("useCurrentUser session renewal", () => {
  function renderCurrentUser() {
    const queryClient = new QueryClient();
    return renderHook(() => useCurrentUser(), { wrapper: makeWrapper(queryClient) });
  }

  it("shares one renewal with the other requests of the page", async () => {
    let renewed = false;
    let refreshCalls = 0;
    const unauthorized = () => HttpResponse.json({}, { status: 401 });
    server.use(
      http.get("*/api/v1/auth/me", () => (renewed ? HttpResponse.json(USER_B) : unauthorized())),
      http.get("*/api/v1/categories", () => (renewed ? HttpResponse.json([]) : unauthorized())),
      http.post("*/api/v1/auth/refresh", async () => {
        refreshCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 25));
        renewed = true;
        return HttpResponse.json(USER_B);
      }),
    );

    const { result } = renderCurrentUser();
    const categories = await apiClient.GET("/api/v1/categories");

    await waitFor(() => expect(result.current.data).toEqual(USER_B));
    expect(categories.response.status).toBe(200);
    expect(refreshCalls).toBe(1);
  });

  it("signs out only when the server rejects the session", async () => {
    server.use(
      http.get("*/api/v1/auth/me", () => HttpResponse.json({}, { status: 401 })),
      http.post("*/api/v1/auth/refresh", () => HttpResponse.json({}, { status: 401 })),
    );
    const { result } = renderCurrentUser();
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBeNull();
  });

  it.each([
    ["the session check", 503, 200],
    ["the renewal", 401, 503],
  ])("keeps the session unknown when %s fails temporarily", async (_name, me, refresh) => {
    server.use(
      http.get("*/api/v1/auth/me", () => HttpResponse.json({}, { status: me })),
      http.post("*/api/v1/auth/refresh", () => HttpResponse.json({}, { status: refresh })),
    );
    const { result } = renderCurrentUser();
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data).toBeUndefined();
  });
});
