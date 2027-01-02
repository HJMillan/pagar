# pag.ar

**Gestor de gastos personales en ARS y USD para Argentina**

* **Autor:** Jesús Millán
* **Última actualización:** 2 de enero de 2027
* **Dominio:** `pag.ar` *(URL temporal: `https://pagar-eight.vercel.app/`)*
* **Estado:** v1.0 completa y casi toda la v1.5 (ver [Hoja de ruta](#hoja-de-ruta)). En desarrollo, con el registro público cerrado.

---

## Resumen ejecutivo

**pag.ar** es una aplicación web de uso personal con cuentas independientes para registrar gastos en **pesos argentinos (ARS)** y **dólares estadounidenses (USD)**, convertirlos con la cotización histórica del **Banco Nación (BNA)**, calcular los recargos impositivos según la **legislación argentina vigente** (RG 5617, IVA Servicios Digitales e IIBB provincial), gestionar **tarjetas de crédito, resúmenes y planes de cuotas**, y analizar la evolución mes a mes entre **devengado** y **caja**.

* **Aislamiento multiusuario:** cada usuario ve y modifica exclusivamente sus propios datos (`404` ante acceso cruzado).
* **Cálculo 100% en backend:** todo cálculo monetario, impositivo y de vista previa se resuelve en FastAPI con `Decimal` / `NUMERIC` y redondeo único `ROUND_HALF_UP`. El frontend solo renderiza datos procesados.
* **Snapshot histórico inmutable:** cada gasto conserva la cotización base y el desglose exacto de impuestos aplicados al momento de registrarse o confirmarse.
* **Portabilidad \$0 → VPS sin vendor lock-in:** Vercel y Neon son estrictamente **temporales** hasta pasar a producción 100% dockerizada en VPS. Prohibidos SDKs o servicios propietarios de Vercel/Neon (`@vercel/*`, Blob, Queues, Schedules, KV).
* **Preparada para app móvil:** API REST versionada (`/api/v1`), documentada con OpenAPI y pensada para admitir autenticación Bearer + refresh además de cookies `HttpOnly`.

---

## Índice de documentación

| Documento | Contenido principal |
| --- | --- |
| [01-analisis-funcional.md](docs/01-analisis-funcional.md) | Alcance por versión (v1.0 / v1.5 / v2.0), actores y roles, requisitos funcionales (`RF-01` a `RF-08`) y criterios de aceptación por etapa. |
| [02-reglas-de-negocio.md](docs/02-reglas-de-negocio.md) | Reglas normativas (`RN-01` a `RN-10` y `RN-19`): precisión y redondeo, matriz legal USD, padrón inicial de 24 jurisdicciones IIBB, cotizaciones BNA, tarjetas/resúmenes/cuotas, estados, devengado vs. caja, seguridad y CSV. |
| [03-modelo-de-datos.md](docs/03-modelo-de-datos.md) | Diagrama ER, definición completa de las tablas de la v1.0, constraints, índices críticos, tablas reservadas para v1.5/v2.0 y política de migraciones Alembic. |
| [04-contrato-api.md](docs/04-contrato-api.md) | Convenciones de `/api/v1`, paginación, autenticación/CSRF, catálogo único de códigos de error y especificación de endpoints con ejemplos JSON. |
| [05-arquitectura-infra.md](docs/05-arquitectura-infra.md) | Diagrama de arquitectura, stack, estructura del monorepo, reglas de centralización, portabilidad serverless ↔ VPS, variables de entorno, backups y monitoreo. |
| [06-ui-flujos.md](docs/06-ui-flujos.md) | Sitemap, detalle de pantallas v1.0, diagramas de flujos críticos, estándar de animaciones y lineamientos del sistema de diseño basado en tokens CSS. |
| [07-estrategia-testing.md](docs/07-estrategia-testing.md) | Pirámide integral de testing (6 niveles): unitarios, integración en PostgreSQL real, contrato OpenAPI, Vitest, Playwright y calidad estática/operativa. |
| [08-deploy-vps-oracle.md](docs/08-deploy-vps-oracle.md) | Guía paso a paso para desplegar **pag.ar** en Oracle Cloud Free Tier (Docker Compose + Caddy HTTPS automático + cron + backups). |
| [09-v15-presupuestos-ingresos.md](docs/09-v15-presupuestos-ingresos.md) | Especificación v1.5 (Etapa 8): presupuestos mensuales en ARS con alertas, ingresos ARS/USD sin impuestos y balance mensual (`devengado` vs. `caja`). |
| [10-v15-recurrentes-vencimientos.md](docs/10-v15-recurrentes-vencimientos.md) | Especificación v1.5 (Etapa 9): gastos recurrentes y suscripciones ARS/USD, recordatorios puntuales y calendario unificado de vencimientos. |
| [11-v15-reportes-estadisticas.md](docs/11-v15-reportes-estadisticas.md) | Especificación v1.5 (Etapa 10): exportación CSV/Excel/PDF, informe mensual y estadísticas avanzadas (promedio diario, top categorías, interanual y aumentos inusuales). |
| [12-v15-reintegros-confirmacion-mixta-pwa.md](docs/12-v15-reintegros-confirmacion-mixta-pwa.md) | Especificación v1.5 (Etapa 11): reintegros y descuentos (`refund`), confirmación mixta USD en resúmenes y PWA instalable. |
| [13-guia-administracion.md](docs/13-guia-administracion.md) | Guía para quien administra el sitio: registro, tareas automáticas, claves, copias de seguridad, publicación y qué revisar si algo falla. |

El manual para quienes usan la app está en la propia app, en `/help` (código en `frontend/src/features/help/`).

---

## Stack tecnológico

| Capa | Tecnología |
| --- | --- |
| **Frontend** | React 19, Vite, TypeScript, Tailwind CSS v4, shadcn/ui, React Router, TanStack Query, React Hook Form, Zod, Recharts, `motion` (app interna), `GSAP + ScrollTrigger` (lazy-load solo en `/`) |
| **Backend** | Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2 (async + `psycopg` v3), Alembic |
| **Base de datos** | PostgreSQL (`16-alpine` en local/VPS, Neon en Etapa 1 \$0) |
| **Autenticación** | JWT en cookies `HttpOnly` (`SameSite=Lax`, `Secure` en producción), Argon2, CSRF Double Submit Cookie, rate-limit y refresh tokens en PostgreSQL |
| **Contrato compartido** | Cliente TypeScript autogenerado desde `/api/v1/openapi.json` |
| **Calidad y testing** | `uv`, Docker Compose, Ruff, ESLint (regla anti-colores literales), Pytest, Vitest + RTL + MSW, Playwright |
| **Operación y CI/CD** | GitHub Actions (CI + E2E, cron BNA y backups semanales cifrables), Sentry (opcional via DSN), `pg_dump` / `pg_restore` |

---

## Guía de operación

### 1. Desarrollo local con Docker

```bash
# Levantar PostgreSQL + backend (corre migraciones en entrypoint.sh) + frontend (Nginx)
# En Windows si el puerto 8080 está ocupado: FRONTEND_PORT=8088 FRONTEND_ORIGIN=http://localhost:8088
docker compose up -d --build

# Crear usuario administrador inicial
docker compose exec -T \
  -e ADMIN_EMAIL=admin@pag.ar \
  -e ADMIN_PASSWORD='tu-password-seguro' \
  -e ADMIN_NAME='Admin' \
  -e ADMIN_PROVINCE=AR-C \
  backend uv run --no-sync python -m app.jobs.create_admin

# Sincronizar cotizaciones BNA manualmente
docker compose exec -T backend uv run --no-sync python -m app.jobs.sync_rates
```

### 2. Verificación (pirámide de testing — 6 niveles)

```bash
# Backend (Niveles 1, 2 y 6)
docker compose exec -T backend uv run --no-sync ruff check .
docker compose exec -T backend sh -c "uv run --no-sync alembic upgrade head && uv run --no-sync alembic downgrade base && uv run --no-sync alembic upgrade head"
docker compose exec -T backend uv run --no-sync pytest -q

# Frontend (Niveles 4 y 6)
npm --prefix frontend run lint
npm --prefix frontend run typecheck
npm --prefix frontend test -- --run
npm --prefix frontend run build

# E2E (Nivel 5)
E2E_BASE_URL=http://localhost:8088 npm --prefix e2e exec playwright -- test --config playwright.config.ts --workers=1
```

### 3. Despliegue transitorio \$0 (Vercel + Neon + GitHub Actions)

1. Configurar en **Vercel** las variables de entorno de [`.env.example`](.env.example):
   * `ENV=production`
   * `APP_DOMAIN=pag.ar` (o `pagar-eight.vercel.app`)
   * `FRONTEND_ORIGIN=https://pag.ar` (la dirección real del sitio; hoy, `https://pagar-eight.vercel.app`)
   * `DATABASE_URL=<neon-pooler-url>`
   * `DATABASE_POOL_MODE=null_pool`
   * `JWT_SECRET`, `CSRF_SECRET`, `CRON_SECRET` (mínimo 32 caracteres aleatorios; el backend **rechaza arrancar** en `production` con valores por defecto o cortos)
   * `ALLOW_PUBLIC_REGISTRATION=false`
   * `SENTRY_DSN` *(opcional)* y `VITE_SENTRY_DSN` *(opcional)*
   * `VITE_LEGAL_NAME`, `VITE_LEGAL_ADDRESS` y `VITE_LEGAL_EMAIL`: quién responde por el servicio. Son públicos y habilitan los enlaces a `/terms` y `/privacy`
   * `SMTP_*` y `EMAIL_FROM` *(opcional, ver «Conectar el envío de emails»)*
2. Ejecutar migraciones desde CI/CD o máquina local (nunca en arranque serverless):
   ```bash
   DATABASE_URL="<neon-direct-url>" uv run alembic upgrade head
   ```
   Hacelo **antes** de subir a `main` un cambio que incluya una migración: Vercel publica `main` enseguida y el código nuevo falla sin sus columnas.
3. Configurar en **GitHub Actions** (Settings → Secrets and variables):
   * **Tareas automáticas** (`sync-rates.yml` y `process-recurring.yml`): secreto `CRON_SECRET`, con el mismo valor que en Vercel, y variable `APP_DOMAIN`, que las habilita.
   * **Backup semanal** (`backup-db.yml`): secretos `DATABASE_URL`, `BACKUP_ENCRYPTION_KEY` (32 caracteres o más), `BACKUP_S3_ACCESS_KEY_ID` y `BACKUP_S3_SECRET_ACCESS_KEY`; variables `BACKUP_S3_BUCKET`, que lo habilita, `BACKUP_S3_ENDPOINT` y `BACKUP_S3_REGION`.
   * El paso a paso está en la [guía de administración](docs/13-guia-administracion.md).

#### Conectar el envío de emails

Sirve cualquier proveedor con SMTP; no hay que tocar código. Sin configurarlo, la app oculta la recuperación de contraseña y la verificación de email.

1. En el proveedor, verificar el dominio remitente (registros SPF y DKIM en el DNS) y crear credenciales SMTP.
2. Cargar las variables y volver a publicar:
   * `SMTP_HOST`, `SMTP_PORT=587`, `SMTP_SECURITY=starttls` (o `465` y `ssl`)
   * `SMTP_USERNAME`, `SMTP_PASSWORD`
   * `EMAIL_FROM="pag.ar <no-responder@pag.ar>"`
   * `FRONTEND_ORIGIN` tiene que ser la dirección real del sitio: con ella se arman los enlaces.
3. Probar el envío desde `backend/`, con esas mismas variables:
   ```bash
   uv run python -m app.jobs.send_test_email tu@email.com
   ```

### 4. Migración a producción VPS (Docker, cero vendor lock-in)

```bash
# 1. Generar backup desde Neon (o desde Postgres en VPS)
DATABASE_URL="<origen>" BACKUP_ENCRYPTION_KEY="<clave de 32+ caracteres>" sh scripts/backup_db.sh

# 2. En la VPS: levantar Postgres + backend + frontend con .env de producción (DATABASE_POOL_MODE=queue_pool)
docker compose up -d --build

# 3. Restaurar el backup en el Postgres de la VPS
BACKUP_ENCRYPTION_KEY="<la misma clave>" sh scripts/restore_db.sh backups/pagar_YYYYMMDD_HHMMSSZ.dump.enc "postgresql://pagar:<pass>@<host>:5432/pagar"

# 4. Programar en cron del host las cotizaciones, los recurrentes, la limpieza y el backup:
#    líneas exactas en docs/08-deploy-vps-oracle.md, sección 7
# 5. Eliminar los adaptadores temporales vercel.json y api/index.py si ya no se usan.
```

---

## Hoja de ruta

| Etapa | Entregable | Estado |
| --- | --- | --- |
| **1. Base** | Monorepo, Docker Compose, `vercel.json`, `api/index.py`, tokens CSS, API y frontend conectados, CI | Completada |
| **2. Usuarios** | Modelos base, migraciones, seed CLI de admin, login/logout/refresh `HttpOnly`, CSRF y rate-limit | Completada |
| **3. Gastos** | CRUD de gastos, categorías (soft-delete + set inicial), etiquetas, plantillas y repetir gasto | Completada |
| **4. Cambio** | `exchange_rates`, `ProveedorCotizacion` (scraper BNA + fallback), cron, `charge_rules` y vista previa backend | Completada |
| **5. Cuotas** | Tarjetas, `card_statements`, planes de cuotas (nuevos y en curso) y confirmación de resumen USD | Completada |
| **6. Análisis** | Dashboard (devengado vs. caja), gráficos, estadísticas, filtros e importación CSV todo-o-nada | Completada |
| **7. Publicación** | Home visual premium con GSAP (+ ScrollTrigger), headers de seguridad, PWA manifest, Sentry, backups semanales + prueba real `pg_dump`/`pg_restore`, CI E2E y runbook VPS | Completada |
| **8. Presupuestos e ingresos** (v1.5) | Presupuestos con alertas, ingresos ARS/USD y balance mensual | Completada |
| **9. Vencimientos** (v1.5) | Gastos recurrentes, suscripciones, recordatorios y calendario | Completada |
| **10. Reportes** (v1.5) | Exportación CSV, Excel y PDF, estadísticas avanzadas | Completada |
| **11. Reintegros y PWA** (v1.5) | Reintegros, confirmación USD gasto por gasto y app instalable | Completada |
| **Cuenta** (v1.5) | Sesiones, cambio de contraseña, descarga de datos y baja. Recuperar la contraseña y verificar el email esperan un proveedor de email | Completada |

---

## Evolución planificada

* **v1.5, lo que falta:** adjuntos (Cloudflare R2 / `StorageProvider`), alertas de variación del dólar y personalización del dashboard.
* **v2.0:** lectura automática de tickets (OCR), ajuste por IPC (gasto nominal vs. real), objetivos de ahorro, deudas y patrimonio, asistente de anomalías y sugerencias, app móvil nativa (React Native + Expo) sobre el mismo backend.

---

## Reglas y skills del repositorio

* **[AGENTS.md](AGENTS.md):** reglas de arquitectura e invariantes obligatorias de **pag.ar**.
* **`.agents/skills/`:** [`pagar-testing`](.agents/skills/pagar-testing/SKILL.md) y `shadcn`.
