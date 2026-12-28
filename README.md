# pag.ar

**Gestor de gastos personales en ARS y USD para Argentina**

* **Autor:** Jesús Millán
* **Fecha:** 28 de diciembre de 2026
* **Dominio:** `pag.ar`
* **Estado:** Documentación previa al código (Etapa 0)

> [!IMPORTANT]
> Este repositorio contiene actualmente **únicamente la documentación de especificación** de **pag.ar**. Ninguna línea de código de aplicación debe escribirse sin respetar estas definiciones, que constituyen la fuente de verdad del proyecto.

---

## Resumen ejecutivo

**pag.ar** es una aplicación web de uso personal con cuentas independientes para registrar gastos en **pesos argentinos (ARS)** y **dólares estadounidenses (USD)**, convertirlos con la cotización histórica del **Banco Nación (BNA)**, calcular los recargos impositivos según la **legislación argentina vigente** (RG 5617, IVA Servicios Digitales e IIBB provincial), gestionar **tarjetas de crédito, resúmenes y planes de cuotas**, y analizar la evolución mes a mes.

* **Aislamiento multiusuario:** cada usuario ve y modifica exclusivamente sus propios datos.
* **Cálculo 100% en backend:** todo cálculo monetario, impositivo y de vista previa se resuelve en FastAPI con `Decimal` / `NUMERIC` y redondeo único `ROUND_HALF_UP`. El frontend solo renderiza datos procesados.
* **Snapshot histórico inmutable:** cada gasto conserva la cotización base y el desglose exacto de impuestos aplicados al momento de registrarse o confirmarse.
* **Portabilidad \$0 → VPS sin vendor lock-in:** Vercel y Neon son estrictamente **temporales** hasta pasar a producción 100% dockerizada en VPS. Prohibidos SDKs o servicios propietarios de Vercel/Neon (`@vercel/*`, Blob, Queues, Schedules, KV).
* **Preparada para app móvil:** API REST versionada (`/api/v1`), documentada con OpenAPI y pensada para admitir autenticación Bearer + refresh además de cookies `HttpOnly`.

---

## Índice de documentación

| Documento | Contenido principal |
| --- | --- |
| [01-analisis-funcional.md](docs/01-analisis-funcional.md) | Alcance por versión (v1.0 / v1.5 / v2.0), actores y roles, requisitos funcionales (`RF-01` a `RF-08`) y criterios de aceptación por etapa. |
| [02-reglas-de-negocio.md](docs/02-reglas-de-negocio.md) | Reglas normativas (`RN-01` a `RN-10`): precisión y redondeo, matriz legal USD, padrón inicial de 24 jurisdicciones IIBB, cotizaciones BNA, tarjetas/resúmenes/cuotas, estados, devengado vs. caja, seguridad y CSV. |
| [03-modelo-de-datos.md](docs/03-modelo-de-datos.md) | Diagrama ER, definición completa de las 15 tablas de la v1.0, constraints, índices críticos, tablas reservadas para v1.5/v2.0 y política de migraciones Alembic. |
| [04-contrato-api.md](docs/04-contrato-api.md) | Convenciones de `/api/v1`, paginación, autenticación/CSRF, catálogo único de códigos de error y especificación de endpoints con ejemplos JSON. |
| [05-arquitectura-infra.md](docs/05-arquitectura-infra.md) | Diagrama de arquitectura, stack, estructura del monorepo, reglas de centralización, portabilidad serverless ↔ VPS, variables de entorno, backups y monitoreo. |
| [06-ui-flujos.md](docs/06-ui-flujos.md) | Sitemap, detalle de pantallas v1.0, diagramas de flujos críticos y lineamientos del sistema de diseño basado en tokens CSS. |
| [07-estrategia-testing.md](docs/07-estrategia-testing.md) | Pirámide integral de testing (6 niveles): unitarios, integración en PostgreSQL real, contrato OpenAPI, Vitest, Playwright y calidad estática/operativa. |

---

## Resumen del stack tecnológico

| Capa | Tecnología |
| --- | --- |
| **Frontend** | React, Vite, TypeScript, Tailwind CSS, shadcn/ui, React Router, TanStack Query, React Hook Form, Zod, Recharts, `motion` (app interna), `GSAP + ScrollTrigger` (lazy-load solo en `/`) |
| **Backend** | Python, FastAPI, Pydantic, SQLAlchemy 2, Alembic |
| **Base de datos** | PostgreSQL (`16-alpine` en local/VPS, Neon en Etapa 1 \$0) |
| **Autenticación** | JWT en cookies `HttpOnly` (`SameSite=Lax`, `Secure` en producción), Argon2, CSRF Double Submit Cookie, rate-limit y refresh tokens en PostgreSQL |
| **Contrato compartido** | Cliente TypeScript autogenerado desde el OpenAPI de FastAPI |
| **Herramientas y calidad** | `uv`, Docker Compose, Ruff, ESLint, Pytest, Vitest, Playwright (flujo login + carga de gasto) |
| **Operación y CI/CD** | GitHub Actions (CI, cron BNA y backups semanales), Vercel (Etapa 1), Sentry |

---

## Hoja de ruta (v1.0 MVP)

| Etapa | Entregable | Criterio de cierre |
| --- | --- | --- |
| **1. Base** | Monorepo, Docker Compose, `vercel.json`, `api/index.py`, tokens CSS, Home `/` conectado, API y frontend conectados, CI | El health check responde desde el frontend en local y Vercel. |
| **2. Usuarios** | Modelos base, migraciones en Neon, seed CLI de admin, login/logout/refresh con cookies `HttpOnly`, CSRF y rate-limit | Dos usuarios no pueden ver ni editar datos del otro. |
| **3. Gastos** | CRUD de gastos, categorías (soft-delete + set inicial), etiquetas, plantillas de carga rápida y repetir gasto | Se carga, edita y borra un gasto en ARS y se verifica el aislamiento. |
| **4. Cambio** | `exchange_rates`, `ProveedorCotizacion` (scraper BNA + fallback), cron, `charge_rules` por usuario y vista previa backend | Todos los casos de la matriz legal USD pasan como tests automatizados. |
| **5. Cuotas** | Tarjetas, `card_statements`, planes de cuotas (nuevos y en curso) y confirmación de resumen USD | Las cuotas suman el total exacto y se puede confirmar un resumen USD. |
| **6. Análisis** | Dashboard (devengado vs. caja), gráficos, estadísticas, filtros e importación CSV todo-o-nada | Los totales del dashboard y gráficos coinciden exactamente con los listados y filtros. |
| **7. Publicación** | Home visual premium con GSAP (+ ScrollTrigger), deploy estable \$0 en `pag.ar`, backups semanales por GitHub Actions, prueba de restauración y Sentry | Landing premium fluida publicada y app operando en producción lista para migración a VPS Docker. |

---

## Evolución planificada

* **v1.5:** gastos recurrentes, adjuntos (Cloudflare R2 / `StorageProvider`), recordatorios de pago, presupuestos con alertas, ingresos/balance/ahorros, exportación Excel/PDF e informes mensuales, recuperación de contraseña por email al habilitar registro público.
* **v2.0:** lectura automática de tickets (OCR), ajuste por IPC (gasto nominal vs. real), objetivos de ahorro, deudas y patrimonio, asistente de anomalías y sugerencias, PWA instalable y app móvil nativa (React Native + Expo) sobre el mismo backend.

---

## Reglas y skills del repositorio

* **[AGENTS.md](AGENTS.md):** reglas de arquitectura e invariantes obligatorias de **pag.ar** (dinero con `Decimal`/`NUMERIC`, matriz fiscal, aislamiento multiusuario, cliente OpenAPI único, tokens CSS y portabilidad serverless ↔ VPS).
* **`.agents/skills/`:** skills de flujo de trabajo para asistentes de código:
  * [`pagar-testing`](.agents/skills/pagar-testing/SKILL.md): checklist y procedimiento de verificación integral según la pirámide de testing.
  * `shadcn`: skill oficial de `shadcn/ui` para composición de componentes respetando `components.json` y Tailwind.

---

## Convenciones de idioma y nombres

* **Documentación e interfaz de usuario (UI):** español (Argentina), con formato numérico `\$ 1.234,56`, fechas `DD/MM/YYYY` y zona horaria `America/Argentina/Buenos_Aires`.
* **Código fuente, base de datos, endpoints y variables de entorno:** inglés (`snake_case` en JSON/SQL/Python, `camelCase` en TypeScript/React cuando corresponda a código de frontend).
