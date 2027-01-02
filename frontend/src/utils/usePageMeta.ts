import { useEffect } from "react";
import { useLocation } from "react-router-dom";

import { env } from "@/config/env";
import { ROUTES } from "@/config/routes";

export interface PageMetaConfig {
  title: string;
  description: string;
  robots: "index, follow" | "noindex, nofollow";
}

export const ROUTE_META: Record<string, PageMetaConfig> = {
  [ROUTES.home]: {
    title: "pag.ar — Gestor de gastos personales en ARS y USD",
    description:
      "Gestor de gastos personales en pesos y dólares para Argentina. Cotización histórica del Banco Nación, impuestos configurables por provincia, tarjetas en cuotas y vista devengado vs. caja.",
    robots: "index, follow",
  },
  [ROUTES.login]: {
    title: "Iniciar sesión · pag.ar",
    description: "Ingresá a tu cuenta privada de pag.ar para gestionar tus gastos en ARS y USD.",
    robots: "noindex, nofollow",
  },
  [ROUTES.register]: {
    title: "Crear cuenta · pag.ar",
    description: "Creá tu cuenta independiente en pag.ar y configurá tu provincia fiscal.",
    robots: "noindex, nofollow",
  },
  [ROUTES.forgotPassword]: {
    title: "Recuperar contraseña · pag.ar",
    description: "Pedí un enlace para elegir una contraseña nueva en pag.ar.",
    robots: "noindex, nofollow",
  },
  [ROUTES.resetPassword]: {
    title: "Contraseña nueva · pag.ar",
    description: "Elegí una contraseña nueva para tu cuenta de pag.ar.",
    robots: "noindex, nofollow",
  },
  [ROUTES.verifyEmail]: {
    title: "Verificar email · pag.ar",
    description: "Confirmá que el email de tu cuenta de pag.ar es tuyo.",
    robots: "noindex, nofollow",
  },
  [ROUTES.help]: {
    title: "Ayuda · pag.ar",
    description:
      "Manual y preguntas frecuentes de pag.ar: gastos, dólares e impuestos, tarjetas, cuotas y vencimientos.",
    robots: "index, follow",
  },
  [ROUTES.terms]: {
    title: "Términos y condiciones · pag.ar",
    description: "Las reglas para usar pag.ar.",
    robots: "noindex, nofollow",
  },
  [ROUTES.privacy]: {
    title: "Política de privacidad · pag.ar",
    description: "Qué datos guarda pag.ar, para qué los usa y cómo borrarlos.",
    robots: "noindex, nofollow",
  },
  [ROUTES.dashboard]: {
    title: "Dashboard · pag.ar",
    description: "Resumen mensual de gastos en ARS y USD alternando entre devengado y caja.",
    robots: "noindex, nofollow",
  },
  [ROUTES.expenses]: {
    title: "Gastos · pag.ar",
    description: "Registrá, filtrá, editá, importá y exportá tus gastos y reintegros.",
    robots: "noindex, nofollow",
  },
  [ROUTES.incomes]: {
    title: "Ingresos · pag.ar",
    description: "Seguimiento de ingresos en ARS y USD y balance mensual devengado vs. caja.",
    robots: "noindex, nofollow",
  },
  [ROUTES.budgets]: {
    title: "Presupuestos · pag.ar",
    description: "Límites mensuales generales y por categoría con alertas de consumo.",
    robots: "noindex, nofollow",
  },
  [ROUTES.dueDates]: {
    title: "Vencimientos · pag.ar",
    description: "Calendario de tarjetas, gastos recurrentes, suscripciones y recordatorios.",
    robots: "noindex, nofollow",
  },
  [ROUTES.cards]: {
    title: "Tarjetas y cuotas · pag.ar",
    description: "Administrá tarjetas, resúmenes mensuales, confirmación USD y planes de cuotas.",
    robots: "noindex, nofollow",
  },
  [ROUTES.exchangeRates]: {
    title: "Cotizaciones e impuestos · pag.ar",
    description: "Pizarra histórica BNA billete y divisa y reglas fiscales por usuario.",
    robots: "noindex, nofollow",
  },
  [ROUTES.statistics]: {
    title: "Estadísticas e informes · pag.ar",
    description: "Evolución histórica, top categorías, interanual y reportes CSV, Excel y PDF.",
    robots: "noindex, nofollow",
  },
  [ROUTES.settings]: {
    title: "Ajustes · pag.ar",
    description: "Preferencias de moneda, cotización por defecto, provincia fiscal, tema y categorías.",
    robots: "noindex, nofollow",
  },
};

const DEFAULT_META = ROUTE_META[ROUTES.home]!;

function upsertMeta(attr: "name" | "property", key: string, content: string): void {
  if (typeof document === "undefined") return;
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

function upsertCanonical(href: string): void {
  if (typeof document === "undefined") return;
  let el = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!el) {
    el = document.createElement("link");
    el.setAttribute("rel", "canonical");
    document.head.appendChild(el);
  }
  el.setAttribute("href", href);
}

export function resolvePageMeta(pathname: string): PageMetaConfig {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, "") : "/";
  return ROUTE_META[normalized] ?? {
    ...DEFAULT_META,
    robots: "noindex, nofollow",
  };
}

export function resolveCanonicalUrl(pathname: string): string {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, "") : "/";
  return `${env.siteUrl}${normalized}`;
}

export function usePageMeta(pathname: string): void {
  useEffect(() => {
    const meta = resolvePageMeta(pathname);
    const canonicalUrl = resolveCanonicalUrl(pathname);

    document.title = meta.title;
    upsertMeta("name", "description", meta.description);
    upsertMeta("name", "robots", meta.robots);
    upsertCanonical(canonicalUrl);
    upsertMeta("property", "og:title", meta.title);
    upsertMeta("property", "og:description", meta.description);
    upsertMeta("property", "og:url", canonicalUrl);
  }, [pathname]);
}

export function RouteMetaSync() {
  const { pathname } = useLocation();
  usePageMeta(pathname);
  return null;
}
