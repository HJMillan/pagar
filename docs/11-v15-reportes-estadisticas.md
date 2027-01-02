# 11 — v1.5 · Etapa 10: Reportes (CSV, Excel, PDF) y Estadísticas avanzadas v1.5

* **Proyecto:** **pag.ar** (`https://pag.ar`)
* **Versión:** v1.5 — Etapa 10
* **Última actualización:** 30 de diciembre de 2026

> [!NOTE]
> Este documento amplía [01-analisis-funcional.md](01-analisis-funcional.md) a [10-v15-recurrentes-vencimientos.md](10-v15-recurrentes-vencimientos.md) con **Estadísticas avanzadas v1.5** y **Exportación de reportes (CSV, Excel `.xlsx` y PDF mensual)**. No requiere nuevas migraciones de base de datos.

---

## 1. Requisitos funcionales

### RF-15 — Estadísticas avanzadas v1.5

* **RF-15.1 Promedio diario:** `daily_average_ars = round_money(total_equivalent_ars / active_days)` respetando los filtros aplicados y el `view_mode` (`accrual` | `cash`).
* **RF-15.2 Top categorías:** las 5 categorías con mayor gasto equivalente en ARS en el conjunto filtrado (`top_categories`).
* **RF-15.3 Comparación interanual (YoY):**
  * Con `date_from` y `date_to`: compara contra el mismo rango del año anterior (`subtract_one_year`, manejando 29 feb → 28 feb).
  * Sin rango explícito: compara el mes de referencia (`date_to` o `today_ar()`) contra el mismo mes del año anterior.
* **RF-15.4 Detección de aumentos inusuales:** compara cada categoría en el mes de referencia contra el promedio de los 3 meses inmediatamente anteriores (`baseline_avg`). Marca una alerta si `baseline_avg > 0` y la suba es `>= 25.00%`.

### RF-16 — Exportación CSV de gastos filtrados

* Descarga en UTF-8 con BOM (`utf-8-sig`) compatible con Excel/LibreOffice/Google Sheets.
* **Formato argentino:** separador `;`, fechas `DD/MM/AAAA`, coma decimal sin separador de miles y valores en español (`Débito`, `Reintegro`, `Confirmado`). Etiquetas separadas con `|`.
* El mismo archivo se puede importar (`RN-10`).
* Aplica exactamente los mismos filtros y `view_mode` que `GET /api/v1/statistics` y, además, etiqueta (`tag_id`), tipo de movimiento (`entry_type`), liquidación USD (`usd_settlement`) y estado (`status`), para que el archivo respete todos los filtros de `/expenses`. Las cuotas anuladas solo se incluyen si se pide `status=cancelled`.
* Desglosa siempre `moneda`, `monto_original`, `cotizacion_base`, `base_ars`, `impuestos_ars` y `total_ars`.
* Sanitiza celdas de texto libre para prevenir *CSV formula injection* (`=`, `+`, `-`, `@`, `\t`, `\r`).

### RF-17 — Informe mensual Excel (`.xlsx`) y PDF

* **Excel (`.xlsx`):** archivo multi-hoja generado con `openpyxl` (pure-Python, portable Docker/VPS y Vercel):
  1. `Resumen`: período, modo (`Devengado` / `Caja`), totales ARS/USD separados, balance mensual, comparación mes anterior y desglose por categoría.
  2. `Gastos`: detalle completo del mes respetando `view_mode`.
  3. `Ingresos`: detalle de ingresos ARS/USD sin impuestos.
  4. `Presupuestos`: límites, gasto real, disponible, porcentaje y estado.
* **PDF:** informe mensual ejecutivo A4 generado con `fpdf2` (pure-Python, sin dependencias de sistema), listo para imprimir, con encabezados, resumen financiero, categorías, presupuestos, gastos e ingresos en formato `es-AR` (`$ 1.234,56`, `USD 100,00`, `DD/MM/YYYY`).

---

## 2. Reglas de negocio (`RN-15` y `RN-16`)

* **`RN-15` (Precisión e imputación):** todos los cálculos usan `decimal.Decimal` y `ROUND_HALF_UP`. Los reportes y estadísticas respetan `view_mode` (`accrual` vs. `cash`) y jamás mezclan impuestos ARS dentro del capital USD.
* **`RN-16` (Seguridad):** todos los endpoints de reportes exigen sesión autenticada (`get_current_user`), filtran exclusivamente por `user_id` del token, responden con `Cache-Control: no-store` y neutralizan fórmulas en campos de texto libre (`CSV` y `Excel`).

---

## 3. Endpoints REST (`/api/v1`)

| Recurso | Método y ruta | Descripción |
| --- | --- | --- |
| Estadísticas v1.5 | `GET /statistics` | Incluye ahora `daily_average_ars`, `active_days`, `top_categories`, `year_over_year` y `unusual_increases` |
| CSV filtrado | `GET /reports/expenses.csv` | Descarga gastos filtrados en UTF-8 BOM |
| Informe Excel | `GET /reports/monthly.xlsx?year=&month=&view_mode=` | Descarga libro Excel de 4 hojas |
| Informe PDF | `GET /reports/monthly.pdf?year=&month=&view_mode=` | Descarga informe mensual ejecutivo en PDF |
