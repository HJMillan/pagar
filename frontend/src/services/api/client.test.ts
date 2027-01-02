import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { apiClient, refreshSession } from "@/services/api/client";
import { server } from "@/test/server";

describe("apiClient automatic 401 refresh", () => {
  beforeEach(() => {
    document.cookie = "csrf_token=csrf-initial; path=/";
  });

  it("refreshes session once on 401 and retries the original request", async () => {
    let settingsCalls = 0;
    let refreshCalls = 0;
    let receivedCsrfHeader: string | null = null;

    server.use(
      http.get("*/api/v1/settings", () => {
        settingsCalls += 1;
        if (settingsCalls === 1) {
          return HttpResponse.json({ error: { code: "AUTH_UNAUTHORIZED" } }, { status: 401 });
        }
        return HttpResponse.json({
          name: "Jesús",
          email: "jesus@pag.ar",
          role: "admin",
          default_currency: "ARS",
          default_quote_kind: "billete",
          default_rate_side: "sell",
          province_code: "AR-C",
          theme: "dark",
          default_dashboard_view: "accrual",
        });
      }),
      http.post("*/api/v1/auth/refresh", ({ request }) => {
        refreshCalls += 1;
        receivedCsrfHeader = request.headers.get("X-CSRF-Token");
        document.cookie = "csrf_token=csrf-rotated; path=/";
        return HttpResponse.json({ id: "u1" });
      }),
    );

    const result = await apiClient.GET("/api/v1/settings");
    expect(result.response.status).toBe(200);
    expect(result.data?.province_code).toBe("AR-C");
    expect(settingsCalls).toBe(2);
    expect(refreshCalls).toBe(1);
    expect(receivedCsrfHeader).toBe("csrf-initial");
  });

  it("renews the session for the account endpoints under /auth too", async () => {
    let calls = 0;
    server.use(
      http.get("*/api/v1/auth/sessions", () => {
        calls += 1;
        return calls === 1 ? HttpResponse.json({}, { status: 401 }) : HttpResponse.json([]);
      }),
      http.post("*/api/v1/auth/refresh", () => {
        document.cookie = "csrf_token=csrf-account; path=/";
        return HttpResponse.json({ id: "u1" });
      }),
    );
    expect((await apiClient.GET("/api/v1/auth/sessions")).data).toEqual([]);
  });

  it("coalesces concurrent 401 responses into a single refresh request", async () => {
    let refreshCalls = 0;
    const seenCounts = new Map<string, number>();

    server.use(
      http.get("*/api/v1/settings", () => {
        const next = (seenCounts.get("settings") ?? 0) + 1;
        seenCounts.set("settings", next);
        if (next === 1) return HttpResponse.json({}, { status: 401 });
        return HttpResponse.json({ province_code: "AR-C" });
      }),
      http.get("*/api/v1/categories", () => {
        const next = (seenCounts.get("categories") ?? 0) + 1;
        seenCounts.set("categories", next);
        if (next === 1) return HttpResponse.json({}, { status: 401 });
        return HttpResponse.json([]);
      }),
      http.post("*/api/v1/auth/refresh", async () => {
        refreshCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 25));
        return HttpResponse.json({ id: "u1" });
      }),
    );

    const [r1, r2] = await Promise.all([
      apiClient.GET("/api/v1/settings"),
      apiClient.GET("/api/v1/categories"),
    ]);

    expect(r1.response.status).toBe(200);
    expect(r2.response.status).toBe(200);
    expect(refreshCalls).toBe(1);
  });

  it("returns original 401 when refresh fails without looping", async () => {
    let settingsCalls = 0;
    let refreshCalls = 0;

    server.use(
      http.get("*/api/v1/settings", () => {
        settingsCalls += 1;
        return HttpResponse.json({ error: { code: "AUTH_UNAUTHORIZED" } }, { status: 401 });
      }),
      http.post("*/api/v1/auth/refresh", () => {
        refreshCalls += 1;
        return HttpResponse.json({ error: { code: "AUTH_UNAUTHORIZED" } }, { status: 401 });
      }),
    );

    const result = await apiClient.GET("/api/v1/settings");
    expect(result.response.status).toBe(401);
    expect(settingsCalls).toBe(1);
    expect(refreshCalls).toBe(1);
  });

  it("does not renew again when another tab already did", async () => {
    let refreshCalls = 0;
    server.use(
      http.post("*/api/v1/auth/refresh", () => {
        refreshCalls += 1;
        return HttpResponse.json({ id: "u1" });
      }),
    );
    // Another tab holds the lock and rotates the cookies while this one waits.
    const request = vi.fn(async (_name: string, callback: () => Promise<unknown>) => {
      document.cookie = "csrf_token=csrf-other-tab; path=/";
      return callback();
    });
    vi.stubGlobal("navigator", { ...navigator, locks: { request } });

    await expect(refreshSession()).resolves.toEqual({ outcome: "renewed" });
    expect(request).toHaveBeenCalledOnce();
    expect(refreshCalls).toBe(0);
    vi.unstubAllGlobals();
  });
});
