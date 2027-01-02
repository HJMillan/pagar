# 05 — Arquitectura e Infraestructura

* **Proyecto:** **pag.ar** (`https://pag.ar`)
* **Estrategia:** Arrancar en **\$0/mes** sin *vendor lock-in*, portable a **VPS con Docker**
* **Última actualización:** 2 de enero de 2027

---

## 1. Arquitectura lógica y despliegue progresivo

```mermaid
flowchart LR
    U["Navegador / Futuro móvil"] --> R["pag.ar (mismo dominio)"]
    R -->|"/"| FE["React + Vite + TS (SPA)"]
    R -->|"/api/v1/*"| BE["FastAPI (Python + uv)"]
    BE --> DB[("PostgreSQL 16 (Neon / Docker)")]
    BE --> S["Sentry (errores)"]
    CRON["GitHub Actions / Host cron"] -->|"POST /internal/sync-rates"| BE
    BE -.->|"solo en job sync_rates"| BNA["Scraper BNA + fallback API pública"]
    BAK["GitHub Actions semanal / cron"] -->|"pg_dump"| BK[("Backup privado")]
```

### Equivalencia Etapa 1 (\$0/mes transitoria) ↔ Etapa 2 (VPS Docker definitiva)

> [!IMPORTANT]
> **Docker es el ciudadano de primera clase desde el día 1.** El despliegue en Vercel + Neon es estrictamente **temporal** hasta pasar a producción 100% dockerizada en VPS. Está **prohibido** usar SDKs o servicios propietarios de Vercel o Neon (`@vercel/functions`, Vercel Blob/Queues/Schedules/KV, etc.).

| Componente | Etapa 1: Gratis (\$0/mes) | Etapa 2: Producción VPS (Docker) |
| --- | --- | --- |
| **Frontend + Backend** | **Vercel (Hobby)** bajo `pag.ar` (evita problemas de CORS y cookies `SameSite`). | **Nginx** (archivos estáticos React) + **FastAPI (`uv`)** detrás de proxy inverso HTTPS. |
| **Base de datos** | **Neon (Free)**: PostgreSQL estándar con pooler, escala a cero sin vencimiento a 30 días. | Contenedor **`postgres:16-alpine`** (migración vía `pg_dump` / `pg_restore`). |
| **Cron cotizaciones BNA** | **GitHub Actions** (`schedule`) llamando a `POST /api/v1/internal/sync-rates` con `X-Cron-Secret`. | `cron` del host o contenedor dedicado ejecutando `python -m app.jobs.sync_rates`. |
| **Gastos recurrentes automáticos** | **GitHub Actions** diario llamando a `POST /api/v1/internal/process-recurring`. También limpia sesiones vencidas. | `cron` del host: `python -m app.jobs.process_recurring` y `python -m app.jobs.cleanup_auth`. |
| **Migraciones Alembic** | Paso manual antes de publicar (`uv run alembic upgrade head`); CI solo prueba que suban y bajen bien. **Nunca** al iniciar un request serverless. | Ejecutadas en `entrypoint.sh` del contenedor backend antes de levantar el servidor. |
| **Backups** | **GitHub Action semanal** ejecutando `pg_dump` hacia almacenamiento privado. | Backup programado del contenedor PostgreSQL. |
| **Adjuntos (v1.5)** | **Cloudflare R2** (10 GB/mes gratis, API S3). | Interfaz `StorageProvider` (`local` en disco o mantener Cloudflare R2). |
| **Monitoreo** | **Sentry** (Free tier). | Sentry o stack self-hosted. |

> [!WARNING]
> **Límite de Vercel Hobby a considerar:** los bundles serverless tienen un límite aproximado de ~250 MB descomprimidos. Para la v1.0 (MVP) es más que suficiente; los PDF y Excel de la v1.5 entran sin problema. Cuando en v2.0 (OCR) las dependencias crezcan, ese será el punto natural para migrar el backend a VPS Docker (o Render/Railway).

---

## 2. Stack tecnológico

| Capa | Tecnología |
| --- | --- |
| **Frontend** | React, Vite, TypeScript, Tailwind CSS, shadcn/ui |
| **Estado, formularios y gráficos** | React Router, TanStack Query, React Hook Form, Zod, Recharts |
| **Animaciones (híbrido)** | **CSS/Tailwind + `motion`** (`motion/react`) en la app interna; **`GSAP + ScrollTrigger`** con *lazy-load* exclusivo en el Home público `/` |
| **Backend** | Python, FastAPI, Pydantic v2, SQLAlchemy 2, Alembic |
| **Autenticación y seguridad** | JWT en cookies `HttpOnly` + Argon2 + CSRF Double Submit + `refresh_tokens` y `login_attempts` en PostgreSQL |
| **Base de datos** | PostgreSQL (`NUMERIC` / `TIMESTAMPTZ` / índices parciales) |
| **Contrato compartido** | Cliente TypeScript autogenerado desde `/openapi.json` de FastAPI |
| **Gestión de entorno y local** | `uv` (Python), Docker Compose |
| **Calidad y testing** | Ruff, ESLint, Pytest, Vitest, Playwright (flujo login + carga de gasto) |
| **CI/CD y operación** | GitHub Actions, Sentry, `pg_dump` + pruebas de restauración |

---

## 3. Estructura del monorepo

```text
pag-ar/
├── .github/
│   └── workflows/
│       ├── ci.yml                  # Lint, tests (Pytest/Vitest/Playwright) y build en PRs
│       ├── sync-rates.yml          # Cotizaciones BNA, lunes a viernes -> POST /api/v1/internal/sync-rates
│       ├── process-recurring.yml   # Recurrentes automáticos, todos los días -> POST /api/v1/internal/process-recurring
│       └── backup-db.yml           # pg_dump semanal cifrado hacia almacenamiento privado
├── api/
│   └── index.py                    # Adaptador temporal de Vercel (descartable al pasar a VPS Docker)
├── deploy/                         # Configuración de Caddy para el VPS
├── docs/                           # Especificación y guías (índice en README.md)
├── e2e/                            # Pruebas Playwright
├── frontend/
│   ├── Dockerfile                  # Build estático + Nginx (local/VPS)
│   ├── package.json
│   └── src/
│       ├── app/                    # Rutas y providers
│       ├── features/               # Un directorio por módulo: home/ (lazy-load con GSAP), auth, dashboard, expenses, cards, etc.
│       ├── components/             # Componentes UI compartidos
│       ├── services/
│       │   └── api/                # Único cliente HTTP (autogenerado desde OpenAPI)
│       ├── styles/                 # Tokens CSS y tema claro/oscuro
│       ├── config/                 # Constantes, rutas y validación de env vars
│       └── utils/                  # Formateo es-AR de dinero y fechas
├── backend/
│   ├── Dockerfile                  # Python + uv + FastAPI (local/VPS)
│   ├── entrypoint.sh               # Corre alembic upgrade head y arranca uvicorn (solo Docker/VPS)
│   ├── pyproject.toml
│   ├── app/
│   │   ├── api/v1/routes/          # Endpoints REST + internal/sync-rates
│   │   ├── core/                   # Config, seguridad, CSRF, errores, DB/pooling, timezone
│   │   ├── models/                 # SQLAlchemy 2
│   │   ├── schemas/                # Pydantic v2
│   │   ├── services/               # Reglas de negocio (cálculo USD, cuotas, CSV, auth)
│   │   ├── repositories/           # Acceso a datos (filtro obligatorio por user_id)
│   │   ├── integrations/           # ProveedorCotizacion (BNA scraper + fallback), envío de emails, futuro OCR/IPC
│   │   ├── jobs/
│   │   │   ├── sync_rates.py       # Cotizaciones BNA
│   │   │   ├── process_recurring.py # Gastos recurrentes automáticos
│   │   │   ├── cleanup_auth.py     # Borra sesiones y contadores vencidos
│   │   │   ├── create_admin.py     # Primer usuario administrador
│   │   │   ├── send_test_email.py  # Prueba el envío de emails
│   │   │   └── seed_demo_data.py   # Datos de ejemplo para desarrollo
│   │   └── main.py
│   ├── migrations/                 # Alembic
│   └── tests/                      # Unitarios, integración y aislamiento multiusuario
├── scripts/                        # Backup, restauración, instalación del VPS y esquema OpenAPI
├── docker-compose.yml              # Entorno local
├── docker-compose.prod.yml         # Producción en VPS, con Caddy
├── vercel.json                     # Adaptador temporal de Vercel (descartable al pasar a VPS Docker)
└── README.md
```

---

## 4. Reglas de centralización

| Elemento | Ubicación única | Regla estricta |
| --- | --- | --- |
| Colores, espaciado, radios, tipografía | `frontend/src/styles/` (tokens CSS → Tailwind) | Prohibidos colores literales en componentes (bloqueado por lint). Los archivos de tipografía se sirven desde la app (`styles/fonts/`): la CSP no permite pedirlos a otro sitio. |
| Colores de categorías y gráficos | Paleta de tokens semánticos | La base guarda `color_token`, nunca códigos hexadecimales. |
| Impuestos y alícuotas | Tabla `charge_rules` (seed inicial en backend) | Nunca hardcodeados en el cálculo del dominio. |
| Llamadas HTTP y tipos de API | `frontend/src/services/api/` (generado desde OpenAPI) | Sin `fetch` sueltos ni tipos duplicados a mano. |
| Configuración y secretos | Módulo único de config por proyecto (validado al iniciar) | Cero secretos en código o repositorio. |
| Rutas, constantes y textos | Archivos dedicados en `config/` | Sin cadenas mágicas repetidas. |
| Errores | Catálogo de códigos en `backend/app/core/` | Mismo contrato `{ error: { code, message, details, request_id } }` en toda la API. |

---

## 5. Detalles clave de portabilidad serverless ↔ VPS

1. **Cero dependencias propietarias:** `frontend/Dockerfile`, `backend/Dockerfile`, `backend/entrypoint.sh` y `docker-compose.yml` se mantienen listos para producción desde la Etapa 1. No se importan SDKs exclusivos de Vercel ni de Neon; al migrar a VPS Docker basta con levantar los contenedores con las variables de entorno y eliminar `vercel.json` y `api/index.py`.
2. **Pool de conexiones configurable (`DATABASE_POOL_MODE`):**
   * En Vercel + Neon se usa **`null_pool`** apuntando al endpoint *pooler* de Neon (evita agotar conexiones entre invocaciones efímeras).
   * En Docker local y VPS se usa **`queue_pool`** con pool estándar de SQLAlchemy.
   * La función de Vercel corre en la **misma región que la base** (`"regions": ["gru1"]` en `vercel.json`, São Paulo, igual que Neon `sa-east-1`). Con `null_pool` cada request abre una conexión nueva, así que una región lejana suma varios viajes de red por pedido. Si la base cambia de región, hay que cambiar también este valor.
   * En Dashboard, avisos de vencimientos, resúmenes y estadísticas, la cantidad de consultas por pedido **no crece con los datos**. Los totales de varios resúmenes se piden juntos (`get_totals_by_statement`), y etiquetas e impuestos se cargan solo donde se muestran (`with_details=False` en el resto). Estadísticas y Dashboard **suman en la base** (`sum_by_month`) y no traen los gastos uno por uno. `tests/integration/test_query_efficiency.py` fija el máximo por endpoint.
   * Lo mismo vale para la lista de planes de cuotas, el alta de un plan y la importación CSV: resúmenes, cotizaciones, gastos, etiquetas e impuestos se leen y se guardan por lotes (`get_or_create_statements`, `get_latest_by_date`, `create_many`).
   * Los filtros por año, o por año y mes, usan un rango de fechas (`app/core/periods.py`) para aprovechar los índices por fecha; `extract` queda solo para "mes de cualquier año".
   * El trabajo lento y sincrónico (PDF, Excel y Argon2) corre en otro hilo con `run_blocking` (`app/core/threads.py`), de a dos como máximo por memoria. Ejecutarlo directo en un `async def` frena todos los demás pedidos del proceso.
3. **Estado cero en memoria:**
   * Tanto el rate-limit de login (`login_attempts`) como la revocación de sesiones (`refresh_tokens`) residen en **PostgreSQL**, nunca en diccionarios en memoria.
4. **Entrypoint separado:**
   * `api/index.py` en la raíz únicamente importa y expone `app` de `backend/app/main.py` para Vercel. En VPS se ejecuta directamente FastAPI dentro del contenedor `backend/Dockerfile`.
5. **Inversión de dependencias en integraciones:**
   * `ProveedorCotizacion` abstrae la fuente BNA.
   * `StorageProvider` (v1.5) abstraerá adjuntos entre disco local y Cloudflare R2.

---

## 6. Preparación para app móvil y PWA

Aunque en la v1.0 no se construye app nativa, la arquitectura ya deja el camino listo:

* API REST versionada en `/api/v1` y documentada con OpenAPI.
* 100% de la lógica de negocio e integraciones externas en el backend.
* Respuestas JSON puras, sin HTML ni formatos visuales acoplados a web.
* Capa de auth preparada para sumar `Authorization: Bearer` + refresh token junto a las cookies `HttpOnly` de web.
* La **PWA instalable** (v1.5) ya está disponible, como paso previo a desarrollar **React Native + Expo** en v2.0 (reutilizando tipos OpenAPI y tokens de diseño).

---

## 7. Variables de entorno

| Variable | Proyecto | Ejemplo / Default | Descripción |
| --- | --- | --- | --- |
| `ENV` | Backend | `development` | `development` \| `production` (activa `Secure` en cookies y ajustes prod). |
| `APP_DOMAIN` | Backend | `pag.ar` | Dominio principal de la aplicación. En GitHub Actions existe una variable con el mismo nombre, que habilita las tareas automáticas. |
| `TIMEZONE` | Backend | `America/Argentina/Buenos_Aires` | Zona horaria de negocio. |
| `DATABASE_URL` | Backend | `postgresql+psycopg://...` | Neon pooler en Vercel / Postgres contenedor en VPS. |
| `DATABASE_POOL_MODE` | Backend | `queue_pool` | `null_pool` (serverless) \| `queue_pool` (VPS/local). |
| `JWT_SECRET` | Backend | *(secreto)* | Firma de access y refresh tokens. |
| `CSRF_SECRET` | Backend | *(secreto)* | Validación de tokens CSRF. |
| `CRON_SECRET` | Backend | *(secreto)* | Protege `POST /api/v1/internal/sync-rates` y `/process-recurring`. El mismo valor va como secreto en GitHub Actions. |
| `ALLOW_PUBLIC_REGISTRATION` | Backend | `false` | Habilita o bloquea `POST /api/v1/auth/register`. |
| `FRONTEND_ORIGIN` | Backend | `https://pag.ar` | Origen permitido para CORS/CSRF. |
| `TRUSTED_PROXY_HOPS` | Backend | `1` | Cuántos proxies propios hay delante del backend, para reconocer la IP real. |
| `COOKIE_SECURE` | Backend | vacío | Fuerza o quita `Secure` en las cookies. Vacío: solo en `production`. |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | Backend | `15` | Duración del access JWT. |
| `REFRESH_TOKEN_EXPIRE_DAYS` | Backend | `30` | Duración del refresh token. |
| `LOGIN_MAX_ATTEMPTS` | Backend | `5` | Intentos fallidos antes de bloquear. |
| `LOGIN_LOCK_MINUTES` | Backend | `15` | Duración del bloqueo de login y máximo de la espera por cuenta. |
| `LOGIN_ACCOUNT_DELAY_SECONDS` | Backend | `30` | Primera espera por cuenta; se duplica con cada intento fallido. |
| `KNOWN_DEVICE_EXPIRE_DAYS` | Backend | `180` | Cuánto se recuerda un dispositivo donde ya se ingresó. |
| `PASSWORD_RESET_EXPIRE_MINUTES` | Backend | `60` | Vigencia del enlace para recuperar la contraseña. |
| `EMAIL_VERIFICATION_EXPIRE_HOURS` | Backend | `48` | Vigencia del enlace para verificar el email. |
| `CSV_MAX_ROWS` | Backend | `1000` | Límite configurable de filas por importación CSV. |
| `CSV_MAX_FILE_BYTES` | Backend | `2097152` | Límite configurable de tamaño CSV (2 MB). |
| `SMTP_HOST` | Backend | vacío | Servidor SMTP del proveedor de email. Sin esta variable o sin `EMAIL_FROM`, el envío está apagado. |
| `SMTP_PORT` | Backend | `587` | Puerto SMTP. El `25` suele estar bloqueado en Vercel y Oracle. |
| `SMTP_USERNAME` / `SMTP_PASSWORD` | Backend | vacío | Credenciales SMTP. Son secretos. |
| `SMTP_SECURITY` | Backend | `starttls` | `starttls` (587) o `ssl` (465). En producción se rechaza enviar sin cifrar. |
| `EMAIL_FROM` | Backend | vacío | Remitente, por ejemplo `pag.ar <no-responder@pag.ar>`. El dominio tiene que estar verificado en el proveedor. |
| `SENTRY_DSN` | Backend | *(opcional)* | Reporte de errores en producción. |
| `VITE_API_URL` | Frontend | `/api/v1` | Ruta relativa para operar bajo el mismo dominio. |
| `VITE_SITE_URL` | Frontend | `https://pag.ar` | Dirección pública, para buscadores y para compartir enlaces. |
| `VITE_SENTRY_DSN` | Frontend | *(opcional)* | Reporte de errores del cliente web. |
| `VITE_LEGAL_NAME` / `VITE_LEGAL_ADDRESS` / `VITE_LEGAL_EMAIL` | Frontend | vacío | Quién responde por el servicio, para `/terms` y `/privacy`. Son públicos y se leen al compilar. |

**Límites de uso.** Rara vez hace falta cambiarlos; si no se definen, rige el valor indicado. Las ventanas van en segundos.

| Variables | Default | Qué limita |
| --- | --- | --- |
| `RATE_LIMIT_LOGIN_IP_MAX` / `RATE_LIMIT_LOGIN_IP_WINDOW_SECONDS` | `30` / `900` | Inicios de sesión por IP. |
| `RATE_LIMIT_REGISTER_MAX` / `RATE_LIMIT_REGISTER_WINDOW_SECONDS` | `15` / `900` | Registros por IP. |
| `RATE_LIMIT_ACCOUNT_EMAIL_MAX` / `RATE_LIMIT_ACCOUNT_EMAIL_WINDOW_SECONDS` | `3` / `3600` | Emails enviados a una misma dirección. |
| `RATE_LIMIT_PREVIEW_MAX` / `RATE_LIMIT_PREVIEW_WINDOW_SECONDS` | `120` / `60` | Vistas previas de gastos e ingresos. |
| `RATE_LIMIT_HEALTH_DB_MAX` / `RATE_LIMIT_HEALTH_DB_WINDOW_SECONDS` | `60` / `60` | Controles de la base de datos. |
| `RATE_LIMIT_CSV_MAX`, `RATE_LIMIT_REPORTS_MAX`, `RATE_LIMIT_ACCOUNT_MAX` | `20`, `30`, `10` | Importaciones, reportes y acciones de la cuenta, en la ventana común `RATE_LIMIT_WINDOW_SECONDS` (`900`). |

*(Las credenciales de `create_admin.py` solo se pasan por entorno o prompt interactivo al ejecutar el script CLI; no quedan persistidas en la app.)*

---

## 8. Operación, monitoreo y backups

* **CI (GitHub Actions, en cada PR y en cada push a `main`):** Ruff, ESLint, verificación de prohibición de colores literales, Pytest (incluyendo aislamiento entre 2 usuarios y casos legales USD), Vitest, build de frontend y flujo Playwright (login + carga de gasto).
* **Versiones fijas de Python:** `backend/uv.lock` fija cada paquete para Docker y CI. `requirements.txt` (lo usa Vercel) se genera desde ahí y CI falla si no coinciden. Para actualizar, desde `backend/`:
  ```bash
  uv lock --upgrade
  uv export --frozen --no-dev --no-emit-project --no-hashes --no-header --no-annotate -o ../requirements.txt
  ```
* **Límites de solicitudes en el VPS:** Caddy entrega todo el tráfico a nginx (`frontend`), que limita por visitante (30 por segundo en la API; 30 por minuto en login y registro) y reenvía la API al backend.
* **Backups:** ejecución semanal automática de `pg_dump` en GitHub Actions hacia almacenamiento privado (y luego `cron` en VPS). Sin una `BACKUP_ENCRYPTION_KEY` de al menos 32 caracteres el backup se cancela con error y no escribe nada. El backup del VPS queda en el mismo servidor hasta definir un destino externo. Se incluye una **prueba periódica de restauración** sobre una base temporal antes de cerrar la Etapa 7.
* **Observabilidad:** Sentry en frontend y backend para capturar excepciones no controladas y fallos consecutivos del cron de cotizaciones BNA.
