# 12 — v1.5 · Etapa 11: Reintegros, Confirmación mixta USD y PWA instalable

* **Proyecto:** **pag.ar** (`https://pag.ar`)
* **Versión:** v1.5 — Etapa 11
* **Última actualización:** 30 de diciembre de 2026

> [!NOTE]
> Este documento amplía [01-analisis-funcional.md](01-analisis-funcional.md) a [11-v15-reportes-estadisticas.md](11-v15-reportes-estadisticas.md) con tres capacidades clave de la v1.5: **Reintegros y descuentos diferidos (`refund`)**, **Confirmación mixta gasto por gasto en resúmenes USD** y **PWA instalable completa**.

---

## 1. Requisitos funcionales

### RF-18 — Reintegros y descuentos bancarios (`entry_type = 'refund'`)

* **RF-18.1 Monto siempre positivo:** todo movimiento guarda `amount > 0` y `total_ars > 0` en base de datos. Prohibidos montos negativos.
* **RF-18.2 Clasificación:** `entry_type` ∈ `expense` (default) | `refund`.
* **RF-18.3 Gasto padre opcional:** un `refund` puede vincularse mediante `parent_expense_id` (`FK expenses.id ON DELETE SET NULL`) a un gasto original del mismo usuario. Un `expense` no puede tener `parent_expense_id`, y un `refund` no puede apuntar a otro `refund`. Por eso un gasto con reintegros vinculados no puede pasar a `refund`. Si el gasto original se elimina, el reintegro se sigue pudiendo editar.
* **RF-18.4 Fecha real de acreditación:** `expense_date` representa la fecha efectiva de acreditación del reintegro.
* **RF-18.5 Impacto contable neto:** en Dashboard, Estadísticas, Presupuestos, Balance mensual, Resúmenes de tarjeta y Reportes (CSV/Excel/PDF), todo `refund` resta del gasto neto respetando `view_mode` (`accrual` | `cash`).

### RF-19 — Confirmación mixta gasto por gasto en resúmenes USD

* **RF-19.1 Compatibilidad total:** `POST /api/v1/card-statements/{statement_id}/confirm` sigue permitiendo confirmar todo el resumen con una única `official_exchange_rate`.
* **RF-19.2 Confirmación individual:** `POST /api/v1/card-statements/{statement_id}/expenses/{expense_id}/confirm` permite confirmar o re-confirmar un consumo USD puntual con su propia cotización oficial y, opcionalmente, cambiar su forma de liquidación (`ars_card` ↔ `own_usd`). No cierra el resto del resumen.
* **RF-19.3 Overrides en el cierre:** `confirm` acepta `expense_overrides` para aplicar cotizaciones/liquidaciones distintas a consumos puntuales y usar `official_exchange_rate` únicamente sobre los `pending_confirmation` restantes. Jamás sobreescribe consumos ya `confirmed`.

### RF-20 — PWA instalable completa

* Íconos PNG reales (`192x192`, `512x512`, `maskable`, `apple-touch-icon` 180x180) en `/icons/`.
* `manifest.webmanifest` con `id`, `scope`, `start_url`, íconos PNG + SVG y `shortcuts` a Gastos, Dashboard y Vencimientos.
* Service Worker (`/sw.js`):
  * **Jamás cachea `/api/*`** ni requests no-`GET`.
  * Estrategia `cache-first` para assets estáticos (`/assets/*`, `/icons/*`, `/favicon.svg`, `/manifest.webmanifest`).
  * Estrategia `network-first` para navegaciones HTML con fallback offline en español.
* Hook `usePwaStatus()` + botón `"Instalar app"` y aviso offline en `AppShell`.

---

## 2. Reglas de negocio (`RN-17` y `RN-18`)

* **`RN-17` (Reintegros):** `signed_expense_value(amount, entry_type)` retorna `-amount` si `entry_type == 'refund'`, `amount` en caso contrario. Se aplica de forma idéntica en todas las agregaciones del backend (`Decimal` + `ROUND_HALF_UP`).
* **`RN-18` (Seguridad y confirmación mixta):**
  * Un resumen en estado `paid` rechaza confirmaciones individuales (`409 STATEMENT_INVALID_TRANSITION`).
  * Recursos ajenos (`parent_expense_id`, `statement_id`, `expense_id`) devuelven siempre `404 COMMON_NOT_FOUND`.

---

## 3. Modelo de datos (migración `0008_refunds_entry_type`)

### Columnas agregadas en `expenses`
* `entry_type` (`VARCHAR(20) NOT NULL DEFAULT 'expense'`, check `IN ('expense', 'refund')`)
* `parent_expense_id` (`UUID NULL FK expenses(id) ON DELETE SET NULL`, check `parent_expense_id IS NULL OR parent_expense_id != id`)
* Índice parcial: `ix_expenses_parent_expense_id` (`WHERE parent_expense_id IS NOT NULL`).

---

## 4. Endpoints REST nuevos / ampliados (`/api/v1`)

| Recurso | Método y ruta | Descripción |
| --- | --- | --- |
| Gastos / Reintegros | `GET /expenses?entry_type=` | Filtra por `expense` o `refund` |
| Gastos / Reintegros | `POST /expenses`, `PUT /expenses/{id}` | Acepta `entry_type` y `parent_expense_id` (`CSRF`) |
| Confirmación mixta | `POST /card-statements/{statement_id}/expenses/{expense_id}/confirm` | Confirma/ajusta un consumo USD individual (`CSRF`) |
| Confirmación global | `POST /card-statements/{statement_id}/confirm` | Acepta ahora `expense_overrides` opcional (`CSRF`) |
