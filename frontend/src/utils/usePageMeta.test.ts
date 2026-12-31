import { describe, expect, it } from "vitest";

import { env } from "@/config/env";
import { resolveCanonicalUrl, resolvePageMeta } from "@/utils/usePageMeta";

describe("usePageMeta helpers", () => {
  it("marks home route as indexable with canonical root URL", () => {
    const meta = resolvePageMeta("/");
    expect(meta.robots).toBe("index, follow");
    expect(meta.title).toContain("pag.ar");
    expect(resolveCanonicalUrl("/")).toBe(`${env.siteUrl}/`);
  });

  it("marks auth and private routes as noindex, nofollow with unique titles", () => {
    const loginMeta = resolvePageMeta("/login");
    const dashboardMeta = resolvePageMeta("/dashboard");
    const expensesMeta = resolvePageMeta("/expenses/");

    expect(loginMeta.robots).toBe("noindex, nofollow");
    expect(loginMeta.title).toBe("Iniciar sesión · pag.ar");

    expect(dashboardMeta.robots).toBe("noindex, nofollow");
    expect(dashboardMeta.title).toBe("Dashboard · pag.ar");
    expect(resolveCanonicalUrl("/dashboard")).toBe(`${env.siteUrl}/dashboard`);

    expect(expensesMeta.robots).toBe("noindex, nofollow");
    expect(expensesMeta.title).toBe("Gastos · pag.ar");
    expect(resolveCanonicalUrl("/expenses/")).toBe(`${env.siteUrl}/expenses`);
  });

  it("falls back to noindex for unknown paths", () => {
    const meta = resolvePageMeta("/ruta-inexistente");
    expect(meta.robots).toBe("noindex, nofollow");
  });
});
