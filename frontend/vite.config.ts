import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { loadEnv, type Plugin } from "vite";
import { defineConfig } from "vitest/config";

const DEFAULT_SITE_URL = "https://pag.ar";

function normalizeSiteUrl(value?: string): string {
  const trimmed = value?.trim();
  const base = trimmed && trimmed.length > 0 ? trimmed : DEFAULT_SITE_URL;
  return base.replace(/\/+$/, "");
}

function buildRobotsTxt(siteUrl: string): string {
  return [
    "User-agent: *",
    "Allow: /",
    "Disallow: /api/",
    "Disallow: /login",
    "Disallow: /register",
    "Disallow: /dashboard",
    "Disallow: /expenses",
    "Disallow: /incomes",
    "Disallow: /budgets",
    "Disallow: /due-dates",
    "Disallow: /cards",
    "Disallow: /exchange-rates",
    "Disallow: /statistics",
    "Disallow: /settings",
    "",
    `Sitemap: ${siteUrl}/sitemap.xml`,
    "",
  ].join("\n");
}

function buildSitemapXml(siteUrl: string): string {
  const lastmod = new Date().toISOString().slice(0, 10);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    "  <url>",
    `    <loc>${siteUrl}/</loc>`,
    `    <lastmod>${lastmod}</lastmod>`,
    "    <changefreq>weekly</changefreq>",
    "    <priority>1.0</priority>",
    "  </url>",
    "  <url>",
    `    <loc>${siteUrl}/help</loc>`,
    `    <lastmod>${lastmod}</lastmod>`,
    "    <changefreq>monthly</changefreq>",
    "    <priority>0.6</priority>",
    "  </url>",
    "</urlset>",
    "",
  ].join("\n");
}

function buildLlmsTxt(siteUrl: string): string {
  return [
    "# pag.ar",
    "",
    "> Gestor de gastos personales en ARS y USD para Argentina, con cotización histórica del Banco Nación, impuestos configurables por provincia, tarjetas en cuotas y análisis entre devengado y caja.",
    "",
    `- Sitio oficial: ${siteUrl}/`,
    `- Manual y preguntas frecuentes: ${siteUrl}/help`,
    "- Idioma y zona horaria: Español (Argentina), es-AR, America/Argentina/Buenos_Aires (UTC-3)",
    "- Formato monetario: $ 1.234,56 | Fechas: DD/MM/YYYY",
    "",
    "## Qué resuelve",
    "- Registro de gastos, ingresos y reintegros (entry_type = refund) en pesos (ARS) y dólares (USD).",
    "- Cálculo 100% en backend con Decimal / NUMERIC y redondeo comercial ROUND_HALF_UP.",
    "- Matriz fiscal argentina para USD según origen legal (local_usd, foreign_goods_travel, foreign_digital_service, exempt) y medio de pago (dólares propios vs. dólar tarjeta en ARS).",
    "- Percepción RG 5617 (30%), IVA Servicios Digitales (21%) e Ingresos Brutos (IIBB) configurables por usuario según las 24 jurisdicciones argentinas, congelados como snapshot inmutable en cada gasto.",
    "- Cotizaciones del Banco Nación (billete y divisa, compra y venta) obtenidas por un job desacoplado (ProveedorCotizacion) con fallback a API pública y última fecha hábil en feriados.",
    "- Tarjetas de crédito, resúmenes mensuales (open, closed, paid), planes de cuotas nuevos o ya en curso (ejemplo 5/12) con ajuste de centavos en la última cuota y confirmación USD mixta por gasto.",
    "- Análisis simultáneo entre Devengado (mes de consumo) y Caja (vencimiento real del resumen).",
    "- Presupuestos mensuales ARS con alertas, calendario unificado de vencimientos y gastos recurrentes/suscripciones.",
    "- Estadísticas (promedio diario, top categorías, comparación interanual y aumentos inusuales) y exportación filtrada en CSV, Excel (.xlsx) y PDF ejecutivo A4.",
    "- Aplicación web progresiva (PWA) instalable, con aislamiento multiusuario en PostgreSQL y arquitectura Docker-first sin vendor lock-in.",
    "",
    "## Seguridad y privacidad",
    "- Todas las rutas privadas de la aplicación (/dashboard, /expenses, /incomes, /budgets, /due-dates, /cards, /exchange-rates, /statistics, /settings) requieren autenticación y llevan noindex, nofollow.",
    "- Aislamiento estricto por user_id en PostgreSQL, cookies HttpOnly, contraseñas con Argon2 y protección CSRF Double Submit.",
    "",
  ].join("\n");
}

function siteMetaPlugin(): Plugin {
  let siteUrl = DEFAULT_SITE_URL;

  return {
    name: "pagar-site-meta",
    configResolved(resolved) {
      const fileEnv = loadEnv(resolved.mode, resolved.root, "VITE_");
      siteUrl = normalizeSiteUrl(process.env.VITE_SITE_URL ?? fileEnv.VITE_SITE_URL);
    },
    transformIndexHtml: {
      order: "pre",
      handler(html) {
        return html.replaceAll("%VITE_SITE_URL%", siteUrl);
      },
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const reqPath = req.url?.split("?")[0];
        if (reqPath === "/robots.txt") {
          res.setHeader("Content-Type", "text/plain; charset=utf-8");
          res.end(buildRobotsTxt(siteUrl));
          return;
        }
        if (reqPath === "/sitemap.xml") {
          res.setHeader("Content-Type", "application/xml; charset=utf-8");
          res.end(buildSitemapXml(siteUrl));
          return;
        }
        if (reqPath === "/llms.txt") {
          res.setHeader("Content-Type", "text/plain; charset=utf-8");
          res.end(buildLlmsTxt(siteUrl));
          return;
        }
        next();
      });
    },
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "robots.txt",
        source: buildRobotsTxt(siteUrl),
      });
      this.emitFile({
        type: "asset",
        fileName: "sitemap.xml",
        source: buildSitemapXml(siteUrl),
      });
      this.emitFile({
        type: "asset",
        fileName: "llms.txt",
        source: buildLlmsTxt(siteUrl),
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), siteMetaPlugin()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
      },
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: "./src/test/setup.ts",
    css: false,
    coverage: {
      provider: "v8",
      reporter: ["text-summary", "text"],
      exclude: [
        "src/services/api/schema.d.ts",
        "src/test/**",
        "**/*.test.{ts,tsx}",
        "dist/**",
      ],
      thresholds: {
        lines: 70,
        statements: 70,
      },
    },
  },
});
