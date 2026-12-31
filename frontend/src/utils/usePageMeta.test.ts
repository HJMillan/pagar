import { createElement } from "react";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { env } from "@/config/env";
import {
  resolveCanonicalUrl,
  resolvePageMeta,
  RouteMetaSync,
} from "@/utils/usePageMeta";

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

  it("RouteMetaSync creates and updates document title, meta tags, and canonical link", () => {
    for (const el of document.head.querySelectorAll(
      'meta[name="description"], meta[name="robots"], meta[property^="og:"], link[rel="canonical"]',
    )) {
      el.remove();
    }

    const { unmount } = render(
      createElement(
        MemoryRouter,
        { initialEntries: ["/dashboard"] },
        createElement(RouteMetaSync),
      ),
    );

    expect(document.title).toBe("Dashboard · pag.ar");
    expect(
      document.head.querySelector('meta[name="robots"]')?.getAttribute("content"),
    ).toBe("noindex, nofollow");
    expect(
      document.head.querySelector('meta[name="description"]')?.getAttribute("content"),
    ).toBeTruthy();
    expect(
      document.head.querySelector('link[rel="canonical"]')?.getAttribute("href"),
    ).toBe(`${env.siteUrl}/dashboard`);
    expect(
      document.head.querySelector('meta[property="og:title"]')?.getAttribute("content"),
    ).toBe("Dashboard · pag.ar");
    expect(
      document.head
        .querySelector('meta[property="og:description"]')
        ?.getAttribute("content"),
    ).toBeTruthy();
    expect(
      document.head.querySelector('meta[property="og:url"]')?.getAttribute("content"),
    ).toBe(`${env.siteUrl}/dashboard`);

    unmount();

    render(
      createElement(
        MemoryRouter,
        { initialEntries: ["/"] },
        createElement(RouteMetaSync),
      ),
    );

    expect(
      document.head.querySelector('meta[name="robots"]')?.getAttribute("content"),
    ).toBe("index, follow");
    expect(
      document.head.querySelector('link[rel="canonical"]')?.getAttribute("href"),
    ).toBe(`${env.siteUrl}/`);
  });
});
