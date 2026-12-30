# 09 — v1.5 · Etapa 8: Presupuestos, Ingresos y Balance mensual

* **Proyecto:** **pag.ar** (`https://pag.ar`)
* **Versión:** v1.5 — Etapa 8
* **Última actualización:** 30 de diciembre de 2026

> [!NOTE]
> Este documento amplía la especificación de [01-analisis-funcional.md](01-analisis-funcional.md) a [04-contrato-api.md](04-contrato-api.md) con las definiciones aprobadas para **Presupuestos (`budgets`)**, **Ingresos (`incomes`)** y **Balance mensual**.

---

## 1. Requisitos funcionales

### RF-10 — Presupuestos mensuales (`budgets`)

* **RF-10.1 Alcance:** cada usuario define presupuestos mensuales en **ARS** (`limit_ars`):
  * **General** (`category_id IS NULL`): controla el total equivalente en ARS de todos los gastos del mes.
  * **Por categoría** (`category_id IS NOT NULL`): controla el total equivalente en ARS de esa categoría en el mes.
* **RF-10.2 Modo temporal:** la comparación de `spent_ars` respeta el modo elegido (`accrual` = devengado vs. `cash` = caja), utilizando exactamente las mismas consultas que `/api/v1/dashboard/summary` y `/api/v1/expenses`.
* **RF-10.3 Alertas:** cada presupuesto tiene `alert_threshold_pct` (por defecto `80.00%`, rango `(0, 100]`). El backend calcula el estado:
  * `ok`: `spent_pct < alert_threshold_pct`
  * `warning`: `alert_threshold_pct <= spent_pct < 100.00`
  * `exceeded`: `spent_pct >= 100.00`
* **RF-10.4 Copia del mes anterior:** `POST /api/v1/budgets/copy-previous` copia de forma idempotente los presupuestos activos del mes anterior hacia el período indicado (omite los que ya existen activos en destino).
* **RF-10.5 Baja lógica:** eliminar un presupuesto marca `deleted_at` y libera el cupo de unicidad para volver a crearlo en el mismo período/categoría.

### RF-11 — Ingresos (`incomes`) y Balance mensual

* **RF-11.1 Monedas y cálculo:** soporta ingresos en **`ARS`** y **`USD`**.
  * Para `ARS`: `amount_ars = round_money(amount)`.
  * Para `USD`: `amount_ars = round_money(amount * exchange_rate)` usando la cotización base BNA (o manual del usuario) **sin impuestos ni percepciones**.
* **RF-11.2 Vista previa backend:** `POST /api/v1/incomes/preview` resuelve la cotización BNA disponible en DB (nunca llama scrapers ni APIs externas), indica `is_fallback_date` si es de un día hábil anterior y devuelve `amount_ars` calculado.
* **RF-11.3 Snapshot inmutable:** cada ingreso congela `exchange_rate`, `quote_kind`, `rate_side`, `rate_source`, `rate_date`, `is_manual_rate` y `amount_ars` al crearse o editarse.
* **RF-11.4 Clasificación:** `source_type` ∈ `salary`, `freelance`, `investment`, `rental`, `gift`, `other`.
* **RF-11.5 Balance mensual:** `GET /api/v1/incomes/balance` (y `balance` dentro de `GET /api/v1/dashboard/summary`) calcula para el mes seleccionado respetando `view_mode` (`accrual` | `cash`):
  * `total_income_ars` (suma de `amount_ars` de ingresos activos del mes)
  * `total_expenses_ars` (suma de `total_ars` de gastos activos no cancelados según `view_mode`)
  * `net_balance_ars = total_income_ars - total_expenses_ars`
  * `savings_rate_pct = round_percentage((net_balance_ars / total_income_ars) * 100)` (`null` si `total_income_ars == 0`)

---

## 2. Reglas de negocio (`RN-11` y `RN-12`)

* **`RN-11` (Presupuestos):**
  * Precisión `Decimal` (`NUMERIC(14, 2)` y `NUMERIC(5, 2)`) y redondeo `ROUND_HALF_UP`.
  * `spent_ars` excluye siempre gastos con `deleted_at IS NOT NULL` o `status = 'cancelled'`.
  * `remaining_ars = round_money(limit_ars - spent_ars)` (puede ser negativo cuando está excedido).
  * `spent_pct = round_percentage((spent_ars / limit_ars) * 100)`.
  * Índices únicos parciales separados para presupuesto general y por categoría (`WHERE deleted_at IS NULL`).
* **`RN-12` (Ingresos y Balance):**
  * Prohibido aplicar `RG_5617`, `IVA_DIGITAL` o `IIBB_DIGITAL` a los ingresos en `USD`.
  * Todo cálculo se resuelve exclusivamente en backend; el frontend solo renderiza strings decimales devueltos por la API.
  * Aislamiento multiusuario estricto (`user_id` del token; `404` ante acceso cruzado o uso de `category_id` ajeno).

---

## 3. Modelo de datos (migración `0006_budgets_and_incomes`)

### `budgets`
* `id` (`UUID PK`), `user_id` (`FK users ON DELETE CASCADE`), `category_id` (`UUID NULL FK categories ON DELETE RESTRICT`)
* `period_year` (`SMALLINT 2000..2100`), `period_month` (`SMALLINT 1..12`)
* `limit_ars` (`NUMERIC(14, 2) > 0`), `alert_threshold_pct` (`NUMERIC(5, 2) DEFAULT 80.00`, `> 0 AND <= 100`)
* `notes` (`TEXT NULL`), `created_at`, `updated_at`, `deleted_at`
* Índices: `uq_budgets_user_period_general_active`, `uq_budgets_user_period_category_active`, `ix_budgets_user_period_active`.

### `incomes`
* `id` (`UUID PK`), `user_id` (`FK users ON DELETE CASCADE`), `concept` (`VARCHAR(160)`)
* `source_type` (`VARCHAR(30) DEFAULT 'salary'`)
* `amount` (`NUMERIC(14, 2) > 0`), `currency` (`ARS | USD`), `income_date` (`DATE`)
* `exchange_rate` (`NUMERIC(14, 4) NULL > 0`), `quote_kind`, `rate_side`, `rate_source`, `rate_date`, `is_manual_rate`
* `amount_ars` (`NUMERIC(14, 2) > 0`), `notes` (`TEXT NULL`), `created_at`, `updated_at`, `deleted_at`
* Índice: `ix_incomes_user_date_active`.

---

## 4. Endpoints REST (`/api/v1`)

| Recurso | Método y ruta | Descripción |
| --- | --- | --- |
| Presupuestos | `GET /budgets?year=&month=&view_mode=` | Lista presupuestos del mes con progreso, estado y alertas |
| Presupuestos | `POST /budgets` | Crea presupuesto general o por categoría (`CSRF`) |
| Presupuestos | `PUT /budgets/{budget_id}` | Actualiza límite, umbral o notas (`CSRF`) |
| Presupuestos | `DELETE /budgets/{budget_id}` | Soft-delete (`CSRF`) |
| Presupuestos | `POST /budgets/copy-previous` | Copia presupuestos del mes anterior de forma idempotente (`CSRF`) |
| Ingresos | `GET /incomes` | Listado paginado con filtros por fecha, moneda, tipo y búsqueda |
| Ingresos | `POST /incomes/preview` | Vista previa backend de conversión USD sin impuestos |
| Ingresos | `POST /incomes` | Crea ingreso ARS/USD (`CSRF`) |
| Ingresos | `PUT /incomes/{income_id}` | Actualiza ingreso (`CSRF`) |
| Ingresos | `DELETE /incomes/{income_id}` | Soft-delete (`CSRF`) |
| Balance | `GET /incomes/balance?year=&month=&view_mode=` | Balance mensual y tasa de ahorro (`accrual` \| `cash`) |
| Dashboard | `GET /dashboard/summary` | Incluye ahora `balance` y `budget_alerts` |
