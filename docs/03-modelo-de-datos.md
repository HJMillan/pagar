# 03 — Modelo de Datos

* **Proyecto:** **pag.ar**
* **Motor:** PostgreSQL (`16-alpine` en local/VPS, Neon en Etapa 1 \$0)
* **ORM / Migraciones:** SQLAlchemy 2 + Alembic
* **Alcance de este diagrama:** v1.0 (MVP) — **15 tablas**. La base tiene 20: `budgets` e `incomes` están en el [documento 09](09-v15-presupuestos-ingresos.md), `recurring_expenses` y `reminders` en el [10](10-v15-recurrentes-vencimientos.md), y `rate_limit_buckets` en la sección 2.16
* **Última actualización:** 2 de enero de 2027

---

## 1. Diagrama Entidad-Relación (v1.0)

```mermaid
erDiagram
    users ||--|| user_settings : "tiene"
    users ||--o{ refresh_tokens : "posee"
    users ||--o{ categories : "crea"
    users ||--o{ tags : "crea"
    users ||--o{ cards : "registra"
    users ||--o{ card_statements : "posee"
    users ||--o{ installment_plans : "crea"
    users ||--o{ expenses : "registra"
    users ||--o{ charge_rules : "configura"
    users ||--o{ expense_templates : "guarda"

    categories ||--o{ expenses : "clasifica"
    categories ||--o{ installment_plans : "clasifica"
    categories ||--o{ expense_templates : "clasifica"

    cards ||--o{ card_statements : "genera"
    cards ||--o{ installment_plans : "financia"
    cards ||--o{ expenses : "paga"
    cards ||--o{ expense_templates : "sugiere"

    card_statements ||--o{ expenses : "agrupa"
    installment_plans ||--o{ expenses : "genera_cuotas"

    expenses ||--o{ expense_charges : "snapshot_impuestos"
    expenses ||--o{ expense_tags : "etiquetado"
    tags ||--o{ expense_tags : "asignada"
```

*(Las tablas `login_attempts` y `exchange_rates` no tienen clave foránea obligatoria hacia `users`, ya que la primera registra intentos por email/IP y la segunda almacena pizarras globales del BNA.)*

---

## 2. Especificación detallada de tablas (v1.0)

Convenciones generales:
* Claves primarias: `UUID` (generadas en aplicación o DB).
* Timestamps de auditoría: `TIMESTAMPTZ` en UTC.
* Fechas calendario: `DATE`.
* Dinero: `NUMERIC(14, 2)` — Cotizaciones: `NUMERIC(14, 4)` — Porcentajes: `NUMERIC(5, 2)`.

### 2.1 `users`
Cuentas de usuario independientes.

| Columna | Tipo PostgreSQL | Null | Default | Constraints / Descripción |
| --- | --- | :---: | --- | --- |
| `id` | `UUID` | No | — | `PK` |
| `name` | `VARCHAR(120)` | No | — | Nombre visible |
| `email` | `VARCHAR(255)` | No | — | `UNIQUE` (normalizado en minúsculas) |
| `password_hash` | `VARCHAR(255)` | No | — | Hash Argon2 |
| `role` | `VARCHAR(20)` | No | `'user'` | `CHECK (role IN ('user', 'admin'))` |
| `is_active` | `BOOLEAN` | No | `true` | Permite deshabilitar una cuenta |
| `email_verified_at` | `TIMESTAMPTZ` | Sí | `NULL` | Cuándo confirmó que el email es suyo (migración `0011`) |
| `created_at` | `TIMESTAMPTZ` | No | `now()` | UTC |
| `updated_at` | `TIMESTAMPTZ` | No | `now()` | UTC |

### 2.2 `user_settings`
Preferencias personales (relación 1:1 con `users`).

| Columna | Tipo PostgreSQL | Null | Default | Constraints / Descripción |
| --- | --- | :---: | --- | --- |
| `user_id` | `UUID` | No | — | `PK`, `FK -> users.id ON DELETE CASCADE` |
| `default_currency` | `VARCHAR(3)` | No | `'ARS'` | `CHECK (default_currency IN ('ARS', 'USD'))` |
| `default_quote_kind` | `VARCHAR(10)` | No | `'billete'` | `CHECK (default_quote_kind IN ('billete', 'divisa'))` |
| `default_rate_side` | `VARCHAR(10)` | No | `'sell'` | `CHECK (default_rate_side IN ('buy', 'sell'))` |
| `province_code` | `VARCHAR(10)` | No | `'AR-C'` | Código de una de las 24 jurisdicciones argentinas |
| `theme` | `VARCHAR(10)` | No | `'system'` | `CHECK (theme IN ('light', 'dark', 'system'))` |
| `default_dashboard_view` | `VARCHAR(10)` | No | `'accrual'` | `CHECK (default_dashboard_view IN ('accrual', 'cash'))` |
| `updated_at` | `TIMESTAMPTZ` | No | `now()` | UTC |

### 2.3 `refresh_tokens`
Persistencia y revocación real de sesiones (compatible con rotación web y futuro flujo móvil).

| Columna | Tipo PostgreSQL | Null | Default | Constraints / Descripción |
| --- | --- | :---: | --- | --- |
| `id` | `UUID` | No | — | `PK` |
| `user_id` | `UUID` | No | — | `FK -> users.id ON DELETE CASCADE` |
| `token_hash` | `VARCHAR(255)` | No | — | `UNIQUE`, hash SHA-256 del refresh token |
| `user_agent` | `VARCHAR(255)` | Sí | `NULL` | Metadato opcional de sesión |
| `expires_at` | `TIMESTAMPTZ` | No | — | UTC (`created_at + 30 días`) |
| `revoked_at` | `TIMESTAMPTZ` | Sí | `NULL` | No nulo si fue cerrado o rotado |
| `replaced_by_id` | `UUID` | Sí | `NULL` | `FK -> refresh_tokens.id` (rotación) |
| `created_at` | `TIMESTAMPTZ` | No | `now()` | UTC |

### 2.4 `login_attempts`
Control de rate-limit de login persistido en PostgreSQL (funciona igual en serverless y VPS).

| Columna | Tipo PostgreSQL | Null | Default | Constraints / Descripción |
| --- | --- | :---: | --- | --- |
| `id` | `UUID` | No | — | `PK` |
| `email` | `VARCHAR(255)` | No | — | Email normalizado en minúsculas |
| `ip_address` | `VARCHAR(45)` | No | — | IPv4 o IPv6. El valor `*` es la fila que suma los intentos de la cuenta desde cualquier IP |
| `failed_count` | `INTEGER` | No | `0` | Intentos fallidos consecutivos |
| `locked_until` | `TIMESTAMPTZ` | Sí | `NULL` | Fecha/hora UTC hasta la cual está bloqueado |
| `last_attempt_at` | `TIMESTAMPTZ` | No | `now()` | UTC |

*(Constraint `UNIQUE (email, ip_address)`.)*

### 2.5 `categories`
Categorías por usuario con baja lógica.

| Columna | Tipo PostgreSQL | Null | Default | Constraints / Descripción |
| --- | --- | :---: | --- | --- |
| `id` | `UUID` | No | — | `PK` |
| `user_id` | `UUID` | No | — | `FK -> users.id ON DELETE CASCADE` |
| `name` | `VARCHAR(80)` | No | — | Nombre único entre activas por usuario |
| `color_token` | `VARCHAR(50)` | No | — | Nombre del token CSS (nunca hexadecimal) |
| `icon` | `VARCHAR(50)` | No | — | Identificador del icono UI |
| `created_at` | `TIMESTAMPTZ` | No | `now()` | UTC |
| `updated_at` | `TIMESTAMPTZ` | No | `now()` | UTC |
| `deleted_at` | `TIMESTAMPTZ` | Sí | `NULL` | Soft-delete |

### 2.6 `tags`
Etiquetas reutilizables por usuario con baja lógica.

| Columna | Tipo PostgreSQL | Null | Default | Constraints / Descripción |
| --- | --- | :---: | --- | --- |
| `id` | `UUID` | No | — | `PK` |
| `user_id` | `UUID` | No | — | `FK -> users.id ON DELETE CASCADE` |
| `name` | `VARCHAR(50)` | No | — | Nombre único entre activas por usuario |
| `color_token` | `VARCHAR(50)` | No | — | Token CSS |
| `icon` | `VARCHAR(50)` | Sí | `NULL` | Icono opcional |
| `created_at` | `TIMESTAMPTZ` | No | `now()` | UTC |
| `updated_at` | `TIMESTAMPTZ` | No | `now()` | UTC |
| `deleted_at` | `TIMESTAMPTZ` | Sí | `NULL` | Soft-delete |

### 2.7 `cards`
Tarjetas de crédito del usuario.

| Columna | Tipo PostgreSQL | Null | Default | Constraints / Descripción |
| --- | --- | :---: | --- | --- |
| `id` | `UUID` | No | — | `PK` |
| `user_id` | `UUID` | No | — | `FK -> users.id ON DELETE CASCADE` |
| `name` | `VARCHAR(80)` | No | — | Ej. «Visa Galicia» |
| `closing_day` | `SMALLINT` | No | — | `CHECK (closing_day BETWEEN 1 AND 31)` |
| `due_day` | `SMALLINT` | No | — | `CHECK (due_day BETWEEN 1 AND 31)` |
| `color_token` | `VARCHAR(50)` | No | `'card-neutral'` | Token visual opcional |
| `created_at` | `TIMESTAMPTZ` | No | `now()` | UTC |
| `updated_at` | `TIMESTAMPTZ` | No | `now()` | UTC |
| `deleted_at` | `TIMESTAMPTZ` | Sí | `NULL` | Soft-delete |

### 2.8 `card_statements`
Resúmenes mensuales reales por tarjeta.

| Columna | Tipo PostgreSQL | Null | Default | Constraints / Descripción |
| --- | --- | :---: | --- | --- |
| `id` | `UUID` | No | — | `PK` |
| `user_id` | `UUID` | No | — | `FK -> users.id ON DELETE CASCADE` |
| `card_id` | `UUID` | No | — | `FK -> cards.id ON DELETE RESTRICT` |
| `statement_year` | `SMALLINT` | No | — | Año del **mes de cierre** |
| `statement_month` | `SMALLINT` | No | — | `CHECK (statement_month BETWEEN 1 AND 12)` |
| `closing_date` | `DATE` | No | — | Fecha real de cierre |
| `due_date` | `DATE` | No | — | Fecha real de vencimiento/pago |
| `official_exchange_rate` | `NUMERIC(14, 4)` | Sí | `NULL` | Cotización oficial base confirmada del resumen |
| `status` | `VARCHAR(20)` | No | `'open'` | `CHECK (status IN ('open', 'closed', 'paid'))` |
| `confirmed_at` | `TIMESTAMPTZ` | Sí | `NULL` | Cuándo se confirmó la cotización USD |
| `paid_at` | `TIMESTAMPTZ` | Sí | `NULL` | Cuándo se marcó como pagado |
| `created_at` | `TIMESTAMPTZ` | No | `now()` | UTC |
| `updated_at` | `TIMESTAMPTZ` | No | `now()` | UTC |

*(Constraint `UNIQUE (card_id, statement_year, statement_month)`.)*

### 2.9 `installment_plans`
Cabecera de compras en cuotas (nuevas o ya en curso).

| Columna | Tipo PostgreSQL | Null | Default | Constraints / Descripción |
| --- | --- | :---: | --- | --- |
| `id` | `UUID` | No | — | `PK` |
| `user_id` | `UUID` | No | — | `FK -> users.id ON DELETE CASCADE` |
| `card_id` | `UUID` | No | — | `FK -> cards.id ON DELETE RESTRICT` |
| `category_id` | `UUID` | Sí | `NULL` | `FK -> categories.id ON DELETE RESTRICT` |
| `concept` | `VARCHAR(160)` | No | — | Descripción de la compra |
| `purchase_date` | `DATE` | No | — | Fecha real de compra |
| `currency` | `VARCHAR(3)` | No | — | `CHECK (currency IN ('ARS', 'USD'))` |
| `input_mode` | `VARCHAR(20)` | No | `'total'` | `CHECK (input_mode IN ('total', 'per_installment'))` |
| `total_amount` | `NUMERIC(14, 2)` | No | — | `CHECK (total_amount > 0)` |
| `installment_amount` | `NUMERIC(14, 2)` | No | — | Valor cuota base (`> 0`) |
| `total_installments` | `SMALLINT` | No | — | `CHECK (total_installments >= 2)` |
| `starting_installment` | `SMALLINT` | No | `1` | `CHECK (starting_installment >= 1 AND starting_installment <= total_installments)` |
| `first_statement_year` | `SMALLINT` | No | — | Año del resumen de `starting_installment` |
| `first_statement_month` | `SMALLINT` | No | — | `CHECK (first_statement_month BETWEEN 1 AND 12)` |
| `expense_origin` | `VARCHAR(30)` | Sí | `NULL` | Solo `USD` (mismos valores que `expenses`) |
| `usd_settlement` | `VARCHAR(20)` | Sí | `NULL` | Solo `USD` (`ars_card`, `own_usd`) |
| `status` | `VARCHAR(20)` | No | `'active'` | `CHECK (status IN ('active', 'completed', 'cancelled'))` |
| `notes` | `TEXT` | Sí | `NULL` | Notas opcionales |
| `created_at` | `TIMESTAMPTZ` | No | `now()` | UTC |
| `updated_at` | `TIMESTAMPTZ` | No | `now()` | UTC |

### 2.10 `expenses`
Registro central de gastos (simples y cuotas materializadas).

| Columna | Tipo PostgreSQL | Null | Default | Constraints / Descripción |
| --- | --- | :---: | --- | --- |
| `id` | `UUID` | No | — | `PK` |
| `user_id` | `UUID` | No | — | `FK -> users.id ON DELETE CASCADE` |
| `category_id` | `UUID` | Sí | `NULL` | `FK -> categories.id ON DELETE RESTRICT` |
| `card_id` | `UUID` | Sí | `NULL` | `FK -> cards.id ON DELETE RESTRICT` |
| `statement_id` | `UUID` | Sí | `NULL` | `FK -> card_statements.id ON DELETE RESTRICT` |
| `installment_plan_id` | `UUID` | Sí | `NULL` | `FK -> installment_plans.id ON DELETE RESTRICT` |
| `installment_number` | `SMALLINT` | Sí | `NULL` | Ej. `5` para cuota `5/12` |
| `concept` | `VARCHAR(160)` | No | — | Descripción del gasto |
| `amount` | `NUMERIC(14, 2)` | No | — | `CHECK (amount > 0)` (capital en `currency`) |
| `currency` | `VARCHAR(3)` | No | — | `CHECK (currency IN ('ARS', 'USD'))` |
| `payment_method` | `VARCHAR(20)` | No | — | `CHECK (payment_method IN ('cash', 'debit', 'transfer_wallet', 'credit_card'))` |
| `expense_origin` | `VARCHAR(30)` | Sí | `NULL` | `CHECK (expense_origin IS NULL OR expense_origin IN ('local_usd', 'foreign_goods_travel', 'foreign_digital_service', 'foreign_game', 'exempt'))` (`foreign_game`: migración `0012`) |
| `usd_settlement` | `VARCHAR(20)` | Sí | `NULL` | `CHECK (usd_settlement IS NULL OR usd_settlement IN ('own_usd', 'ars_card'))` |
| `expense_date` | `DATE` | No | — | Fecha del gasto o de imputación de la cuota |
| `exchange_rate` | `NUMERIC(14, 4)` | Sí | `NULL` | Cotización **base sin impuestos** (solo `USD`) |
| `quote_kind` | `VARCHAR(10)` | Sí | `NULL` | `billete` \| `divisa` |
| `rate_side` | `VARCHAR(10)` | Sí | `NULL` | `buy` \| `sell` |
| `rate_source` | `VARCHAR(40)` | Sí | `NULL` | Ej. `bna_scraper`, `dolarapi`, `manual_user`, `statement_official` |
| `rate_date` | `DATE` | Sí | `NULL` | Fecha real de la pizarra utilizada |
| `is_manual_rate` | `BOOLEAN` | No | `false` | `true` si el usuario ingresó un valor manual en el gasto |
| `base_amount_ars` | `NUMERIC(14, 2)` | No | — | Capital convertido a ARS sin impuestos |
| `charges_ars` | `NUMERIC(14, 2)` | No | `0.00` | Suma de impuestos en ARS (`expense_charges`) |
| `total_ars` | `NUMERIC(14, 2)` | No | — | `base_amount_ars + charges_ars` |
| `status` | `VARCHAR(25)` | No | `'confirmed'` | `CHECK (status IN ('scheduled', 'pending_confirmation', 'confirmed', 'paid', 'cancelled'))` |
| `notes` | `TEXT` | Sí | `NULL` | Notas adicionales |
| `created_at` | `TIMESTAMPTZ` | No | `now()` | UTC |
| `updated_at` | `TIMESTAMPTZ` | No | `now()` | UTC |
| `deleted_at` | `TIMESTAMPTZ` | Sí | `NULL` | Soft-delete |

*(Constraints adicionales recomendados: si `payment_method = 'credit_card'`, entonces `card_id IS NOT NULL` y `statement_id IS NOT NULL`; si `currency = 'USD'`, entonces `expense_origin IS NOT NULL`, `usd_settlement IS NOT NULL` y `exchange_rate IS NOT NULL`.)*

### 2.11 `expense_tags`
Tabla intermedia N:M entre gastos y etiquetas.

| Columna | Tipo PostgreSQL | Null | Default | Constraints / Descripción |
| --- | --- | :---: | --- | --- |
| `expense_id` | `UUID` | No | — | `PK`, `FK -> expenses.id ON DELETE CASCADE` |
| `tag_id` | `UUID` | No | — | `PK`, `FK -> tags.id ON DELETE RESTRICT` |

### 2.12 `expense_charges`
*Snapshot* histórico de impuestos aplicados a cada gasto.

| Columna | Tipo PostgreSQL | Null | Default | Constraints / Descripción |
| --- | --- | :---: | --- | --- |
| `id` | `UUID` | No | — | `PK` |
| `expense_id` | `UUID` | No | — | `FK -> expenses.id ON DELETE CASCADE` |
| `charge_rule_id` | `UUID` | Sí | `NULL` | `FK -> charge_rules.id ON DELETE SET NULL` (referencia opcional) |
| `name` | `VARCHAR(100)` | No | — | Nombre congelado (ej. «RG 5617 Ganancias») |
| `percentage` | `NUMERIC(5, 2)` | No | — | Alícuota congelada |
| `calculation_base` | `VARCHAR(20)` | No | `'BASE_AMOUNT'` | `BASE_AMOUNT` \| `AMOUNT_WITH_TAX` |
| `amount_ars` | `NUMERIC(14, 2)` | No | — | Importe calculado en ARS |
| `created_at` | `TIMESTAMPTZ` | No | `now()` | UTC |

### 2.13 `charge_rules`
Reglas impositivas configurables por usuario (clonadas desde plantilla legal inicial).

| Columna | Tipo PostgreSQL | Null | Default | Constraints / Descripción |
| --- | --- | :---: | --- | --- |
| `id` | `UUID` | No | — | `PK` |
| `user_id` | `UUID` | No | — | `FK -> users.id ON DELETE CASCADE` |
| `code` | `VARCHAR(40)` | No | — | Identificador lógico (ej. `RG_5617`, `IVA_DIGITAL`, `IIBB_DIGITAL`, o personalizado) |
| `name` | `VARCHAR(100)` | No | — | Nombre visible |
| `percentage` | `NUMERIC(5, 2)` | No | — | `CHECK (percentage >= 0 AND percentage <= 100)` |
| `calculation_base` | `VARCHAR(20)` | No | `'BASE_AMOUNT'` | `CHECK (calculation_base IN ('BASE_AMOUNT', 'AMOUNT_WITH_TAX'))` |
| `applies_to_currency` | `VARCHAR(3)` | No | `'USD'` | `CHECK (applies_to_currency IN ('ARS', 'USD'))` |
| `applies_to_origins` | `JSONB` | No | `'[]'` | Array de `expense_origin` a los que aplica por defecto |
| `applies_to_settlements` | `JSONB` | No | `'[]'` | Array de `usd_settlement` a los que aplica por defecto |
| `valid_from` | `DATE` | Sí | `NULL` | Inicio de vigencia opcional |
| `valid_to` | `DATE` | Sí | `NULL` | Fin de vigencia opcional |
| `sort_order` | `SMALLINT` | No | `10` | Orden de evaluación |
| `active` | `BOOLEAN` | No | `true` | Regla habilitada |
| `created_at` | `TIMESTAMPTZ` | No | `now()` | UTC |
| `updated_at` | `TIMESTAMPTZ` | No | `now()` | UTC |

### 2.14 `exchange_rates`
Histórico global de cotizaciones del BNA (solo `admin` o cron escriben).

| Columna | Tipo PostgreSQL | Null | Default | Constraints / Descripción |
| --- | --- | :---: | --- | --- |
| `id` | `UUID` | No | — | `PK` |
| `source` | `VARCHAR(40)` | No | — | `bna_scraper` \| `dolarapi` \| `argentinadatos` \| `manual_admin` |
| `quote_kind` | `VARCHAR(10)` | No | — | `CHECK (quote_kind IN ('billete', 'divisa'))` |
| `buy` | `NUMERIC(14, 4)` | No | — | `CHECK (buy > 0)` |
| `sell` | `NUMERIC(14, 4)` | No | — | `CHECK (sell > 0)` |
| `rate_date` | `DATE` | No | — | Fecha hábil de la pizarra |
| `fetched_at` | `TIMESTAMPTZ` | No | `now()` | Timestamp UTC de sincronización o carga |

*(Constraint `UNIQUE (source, quote_kind, rate_date)` para garantizar idempotencia del cron.)*

### 2.15 `expense_templates`
Plantillas de carga rápida definidas por cada usuario.

| Columna | Tipo PostgreSQL | Null | Default | Constraints / Descripción |
| --- | --- | :---: | --- | --- |
| `id` | `UUID` | No | — | `PK` |
| `user_id` | `UUID` | No | — | `FK -> users.id ON DELETE CASCADE` |
| `name` | `VARCHAR(80)` | No | — | Etiqueta rápida (ej. «Spotify mensual») |
| `concept` | `VARCHAR(160)` | No | — | Concepto precargado |
| `amount` | `NUMERIC(14, 2)` | Sí | `NULL` | Monto sugerido opcional |
| `currency` | `VARCHAR(3)` | No | `'ARS'` | `CHECK (currency IN ('ARS', 'USD'))` |
| `category_id` | `UUID` | Sí | `NULL` | `FK -> categories.id ON DELETE SET NULL` |
| `card_id` | `UUID` | Sí | `NULL` | `FK -> cards.id ON DELETE SET NULL` |
| `payment_method` | `VARCHAR(20)` | No | — | `cash`, `debit`, `transfer_wallet`, `credit_card` |
| `expense_origin` | `VARCHAR(30)` | Sí | `NULL` | Solo `USD` |
| `usd_settlement` | `VARCHAR(20)` | Sí | `NULL` | Solo `USD` |
| `tag_ids` | `JSONB` | No | `'[]'` | IDs de etiquetas sugeridas |
| `notes` | `TEXT` | Sí | `NULL` | Notas precargadas |
| `created_at` | `TIMESTAMPTZ` | No | `now()` | UTC |
| `updated_at` | `TIMESTAMPTZ` | No | `now()` | UTC |
| `deleted_at` | `TIMESTAMPTZ` | Sí | `NULL` | Soft-delete |

### 2.16 `rate_limit_buckets`
Cuenta pedidos por ventana de tiempo para aplicar los límites de uso. No tiene `user_id`: la clave ya identifica la acción y a quién la hace.

| Columna | Tipo PostgreSQL | Null | Default | Constraints / Descripción |
| --- | --- | :---: | --- | --- |
| `id` | `UUID` | No | — | `PK` |
| `bucket_key` | `VARCHAR(255)` | No | — | `UNIQUE` |
| `hit_count` | `INTEGER` | No | `0` | Pedidos en la ventana actual |
| `window_started_at` | `TIMESTAMPTZ` | No | — | Inicio de la ventana; tiene índice para la limpieza |
| `updated_at` | `TIMESTAMPTZ` | No | `now()` | UTC |

---

## 3. Índices críticos

| Tabla | Definición del índice | Propósito |
| --- | --- | --- |
| `categories` | `UNIQUE (user_id, lower(name)) WHERE deleted_at IS NULL` | Unicidad de nombres activos con reutilización tras soft-delete. |
| `tags` | `UNIQUE (user_id, lower(name)) WHERE deleted_at IS NULL` | Igual política para etiquetas. |
| `cards` | `UNIQUE (user_id, lower(name)) WHERE deleted_at IS NULL` | Igual política para tarjetas. |
| `expense_templates` | `UNIQUE (user_id, lower(name)) WHERE deleted_at IS NULL` | Nombres únicos entre plantillas activas. |
| `expenses` | `(user_id, expense_date DESC) WHERE deleted_at IS NULL` | Listado principal y dashboard en modo **Devengado**. |
| `expenses` | `(user_id, statement_id) WHERE deleted_at IS NULL` | Agregados por resumen y dashboard en modo **Caja**. |
| `expenses` | `(user_id, category_id, expense_date) WHERE deleted_at IS NULL` | Gráficos y filtros por categoría. |
| `expenses` | `(installment_plan_id, installment_number)` | Consulta y anulación de cuotas de un plan. |
| `expense_charges` | `(expense_id)` | Recuperación rápida del desglose impositivo por gasto. |
| `card_statements` | `(user_id, due_date)` | Proyecciones de caja y calendario de vencimientos. |
| `exchange_rates` | `UNIQUE (source, quote_kind, rate_date)` | Idempotencia del *upsert* del cron. |
| `exchange_rates` | `(quote_kind, rate_date DESC)` | Lookup veloz de la última cotización hábil. |
| `refresh_tokens` | `(user_id) WHERE revoked_at IS NULL` | Revocación y auditoría de sesiones activas. |
| `login_attempts` | `UNIQUE (email, ip_address)` | Consulta y actualización O(1) del rate-limit. |

---

## 4. Tablas reservadas

Estas tablas **no se crean** hasta que se implemente su función:

* **v1.5:** `attachments`. La recuperación de contraseña no usa tabla: el enlace va firmado (`RN-09`).
* **v2.0:** `savings_goals`, `usd_purchases`, `debts`, `assets`, `ipc_indices`.

---

## 5. Política de migraciones (Alembic)

1. **Nunca en el arranque de requests serverless:** está prohibido ejecutar `alembic upgrade head` dentro de `api/index.py` o del evento `lifespan` de FastAPI en Vercel.
2. **Etapa 1 (\$0 — Vercel + Neon):** las migraciones se ejecutan como paso explícito de CI/CD en GitHub Actions (o comando manual controlado con `uv run alembic upgrade head`).
3. **Etapa 2 (VPS Docker):** las migraciones corren una única vez en el `entrypoint.sh` del contenedor backend antes de levantar Uvicorn/Gunicorn.
4. **Migraciones reversibles:** cada revisión de Alembic debe implementar `upgrade()` y `downgrade()` probados localmente.
