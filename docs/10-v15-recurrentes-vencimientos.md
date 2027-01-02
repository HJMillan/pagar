# 10 — v1.5 · Etapa 9: Gastos recurrentes, Suscripciones y Calendario de vencimientos

* **Proyecto:** **pag.ar** (`https://pag.ar`)
* **Versión:** v1.5 — Etapa 9
* **Última actualización:** 30 de diciembre de 2026

> [!NOTE]
> Este documento amplía la especificación de [01-analisis-funcional.md](01-analisis-funcional.md) a [04-contrato-api.md](04-contrato-api.md) y [09-v15-presupuestos-ingresos.md](09-v15-presupuestos-ingresos.md) con las definiciones aprobadas para **Gastos recurrentes y suscripciones (`recurring_expenses`)**, **Recordatorios puntuales (`reminders`)** y **Calendario unificado de vencimientos**.

---

## 1. Requisitos funcionales

### RF-12 — Gastos recurrentes y suscripciones (`recurring_expenses`)

* **RF-12.1 Tipos y frecuencias:** cada regla representa un gasto recurrente (`recurring`, ej. alquiler, expensas, servicios variables) o una suscripción (`subscription`, ej. Netflix, Spotify, ChatGPT) con frecuencia:
  * `weekly`, `biweekly`, `monthly`, `quarterly`, `semiannual`, `annual`.
* **RF-12.2 Monedas y dominio fiscal USD:** soporta `ARS` y `USD` con exactamente los mismos campos de un gasto normal (`payment_method`, `expense_origin`, `usd_settlement`, `card_id`).
  * Al generarse el gasto real, reutiliza `ExpenseService.create_expense` aplicando la cotización base BNA vigente almacenada en DB (nunca scrapers ni APIs externas) y las `charge_rules` activas del usuario con `Decimal` y `ROUND_HALF_UP`.
* **RF-12.3 Generación configurable (`auto_create`):**
  * `auto_create = false` (por defecto): confirmación manual en 1 clic desde el calendario o la lista, permitiendo ajustar el monto real, la fecha y una cotización manual antes de crear el gasto (ideal para servicios variables).
  * `auto_create = true`: generación automática mediante el cron diario (`python -m app.jobs.process_recurring` o `POST /api/v1/internal/process-recurring` con `X-Cron-Secret`) cuando `next_due_date <= hoy` (hora `America/Argentina/Buenos_Aires`).
* **RF-12.4 Omitir ciclo (`skip`):** permite avanzar `next_due_date` al próximo período sin crear un gasto (si supera `end_date`, la regla se desactiva automáticamente).
* **RF-12.5 Baja lógica:** eliminar una regla marca `deleted_at` y conserva intactos los gastos históricos ya generados (`ON DELETE SET NULL`).
* **RF-12.6 Aviso de cambio de precio:** la lista avisa si el último ciclo registrado costó distinto que el anterior, en la moneda de la regla («Aumentó 25,00%: antes…, ahora…»). También lo dice la notificación al registrarlo. Compara los importes reales de los gastos; si cambió la moneda no compara. El aviso se va cuando un ciclo repite el importe del anterior.

### RF-13 — Recordatorios puntuales (`reminders`)

* **RF-13.1 Gestión manual:** permite registrar vencimientos únicos que no necesariamente generan un gasto recurrente (ej. trámite, patente anual puntual, renovación de documento, pago manual acordado).
* **RF-13.2 Datos opcionales:** `amount` y `currency` (`ARS | USD`) son opcionales, con `category_id` opcional, `remind_days_before` (0–60, default `3`) y notas.
* **RF-13.3 Ciclo de vida:** estados `pending`, `completed`, `dismissed`. Incluye acciones explícitas para `complete` y `reopen`.

### RF-14 — Calendario unificado de vencimientos y alertas en app

* **RF-14.1 Fuentes unificadas:** `GET /api/v1/due-dates` consolida en un solo calendario mensual:
  1. **Gastos recurrentes y suscripciones** activos proyectados en el mes (más vencidos anteriores pendientes de acción).
  2. **Tarjetas de crédito:** cierres (`card_closing`, para resúmenes abiertos o proyectados) y vencimientos (`card_due`, incluyendo resúmenes vencidos sin pagar) de `card_statements` y tarjetas activas sin resumen generado aún.
  3. **Recordatorios puntuales** del mes (más vencidos pendientes anteriores).
* **RF-14.2 Alertas dentro de la app (sin SMTP externo):**
  * Badge en la navegación principal (`AppShell`) con cantidad de alertas activas (`overdue`, `due_today`, `due_soon`).
  * Tarjeta **«Próximos vencimientos»** en el Dashboard cuando existen alertas vigentes.
  * Aviso configurable `remind_days_before` por cada recurrente o recordatorio.

---

## 2. Reglas de negocio (`RN-13` y `RN-14`)

* **`RN-13` (Próxima fecha e idempotencia):**
  * Las frecuencias mensuales/trimestrales/semestrales/anuales preservan el día ancla (`day_of_month` o día de inicio) y ajustan al último día del mes en meses cortos o años bisiestos (ej. 31/01 → 28/02 → 31/03).
  * Índice único parcial `uq_expenses_recurring_due_date_active` sobre `(recurring_expense_id, recurring_due_date) WHERE recurring_expense_id IS NOT NULL AND deleted_at IS NULL`: impide generar dos gastos activos para el mismo ciclo de una regla.
  * El cron `process_recurring` envuelve cada generación en un *savepoint* (`begin_nested`) para que un error puntual (ej. falta de cotización USD o resumen `paid`) no aborte el procesamiento del resto.
  * Si `end_date` está definido y el siguiente vencimiento lo supera, `active` pasa a `false`.
* **`RN-14` (Estados de alerta y seguridad):**
  * Con `days_until = (due_date - today_ar()).days`:
    * `completed`: si el ítem ya fue completado/pagado.
    * `overdue`: `days_until < 0`
    * `due_today`: `days_until == 0`
    * `due_soon`: `0 < days_until <= remind_days_before`
    * `upcoming`: `days_until > remind_days_before`
  * Aislamiento multiusuario estricto (`user_id` extraído del token autenticado; `404` ante acceso cruzado o referencias a `category_id` / `card_id` ajenos).

---

## 3. Modelo de datos (migración `0007_recurring_and_reminders`)

### `recurring_expenses`
* `id` (`UUID PK`), `user_id` (`FK users ON DELETE CASCADE`), `category_id` (`UUID NULL FK categories ON DELETE RESTRICT`), `card_id` (`UUID NULL FK cards ON DELETE RESTRICT`)
* `concept` (`VARCHAR(160)`), `kind` (`recurring | subscription`), `amount` (`NUMERIC(14, 2) > 0`), `currency` (`ARS | USD`)
* `payment_method` (`cash | debit | transfer_wallet | credit_card`), `expense_origin`, `usd_settlement`
* `frequency` (`weekly | biweekly | monthly | quarterly | semiannual | annual`), `day_of_month` (`SMALLINT NULL 1..31`)
* `start_date` (`DATE`), `next_due_date` (`DATE`), `end_date` (`DATE NULL >= start_date`)
* `auto_create` (`BOOLEAN DEFAULT false`), `remind_days_before` (`SMALLINT DEFAULT 3, 0..60`), `active` (`BOOLEAN DEFAULT true`)
* `last_generated_date` (`DATE NULL`), `notes` (`TEXT NULL`), `created_at`, `updated_at`, `deleted_at`
* Índices: `ix_recurring_expenses_user_next_due_active`, `ix_recurring_expenses_auto_due`.

### `reminders`
* `id` (`UUID PK`), `user_id` (`FK users ON DELETE CASCADE`), `category_id` (`UUID NULL FK categories ON DELETE RESTRICT`)
* `title` (`VARCHAR(160)`), `due_date` (`DATE`), `amount` (`NUMERIC(14, 2) NULL > 0`), `currency` (`ARS | USD`)
* `remind_days_before` (`SMALLINT DEFAULT 3, 0..60`), `status` (`pending | completed | dismissed`), `completed_at` (`TIMESTAMPTZ NULL`)
* `notes` (`TEXT NULL`), `created_at`, `updated_at`, `deleted_at`
* Índice: `ix_reminders_user_due_active`.

### `expenses` (columnas agregadas)
* `recurring_expense_id` (`UUID NULL FK recurring_expenses ON DELETE SET NULL`)
* `recurring_due_date` (`DATE NULL`)
* Índice único parcial: `uq_expenses_recurring_due_date_active`.

---

## 4. Endpoints REST (`/api/v1`)

| Recurso | Método y ruta | Descripción |
| --- | --- | --- |
| Recurrentes | `GET /recurring-expenses` | Lista reglas activas/inactivas con estado, días restantes y `price_change` (RF-12.6) |
| Recurrentes | `POST /recurring-expenses` | Crea regla ARS/USD (`CSRF`) |
| Recurrentes | `PUT /recurring-expenses/{recurring_id}` | Actualiza regla (`CSRF`) |
| Recurrentes | `DELETE /recurring-expenses/{recurring_id}` | Soft-delete (`CSRF`) |
| Recurrentes | `POST /recurring-expenses/{recurring_id}/generate` | Genera el gasto del ciclo actual permitiendo ajustar monto/fecha/cotización (`CSRF`) |
| Recurrentes | `POST /recurring-expenses/{recurring_id}/skip` | Avanza un ciclo sin generar gasto (`CSRF`) |
| Recordatorios | `GET /reminders` | Lista recordatorios con filtros por estado y fechas |
| Recordatorios | `POST /reminders` | Crea recordatorio puntual (`CSRF`) |
| Recordatorios | `PUT /reminders/{reminder_id}` | Actualiza recordatorio (`CSRF`) |
| Recordatorios | `POST /reminders/{reminder_id}/complete` | Marca como completado (`CSRF`) |
| Recordatorios | `POST /reminders/{reminder_id}/reopen` | Reabre a pendiente (`CSRF`) |
| Recordatorios | `DELETE /reminders/{reminder_id}` | Soft-delete (`CSRF`) |
| Calendario | `GET /due-dates?year=&month=&include_completed=false` | Calendario mensual unificado |
| Alertas | `GET /due-dates/alerts?limit=6` | Resumen de vencimientos vencidos, de hoy y próximos |
| Interno (Cron) | `POST /internal/process-recurring` | Ejecuta reglas automáticas vencidas (`X-Cron-Secret`) |
| Dashboard | `GET /dashboard/summary` | Incluye `upcoming_due_dates` y `due_alerts_count` |

---

## 5. Job programado

* CLI portable (VPS/Docker): `python -m app.jobs.process_recurring`
* GitHub Actions (Etapa $0 transitoria): `.github/workflows/process-recurring.yml` ejecutado diariamente a las `12:00 UTC` (`09:00 ART`) y con `workflow_dispatch`.
