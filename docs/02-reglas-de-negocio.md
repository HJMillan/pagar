# 02 — Reglas de Negocio

* **Proyecto:** **pag.ar**
* **Alcance:** v1.0 (MVP)
* **Última actualización:** 28 de diciembre de 2026

> [!IMPORTANT]
> Toda regla numerada (`RN-01` a `RN-10` y `RN-19`) es **normativa**. El backend es el único responsable de aplicarlas; el frontend nunca replica cálculos impositivos, conversiones ni prorrateos de cuotas.

---

## RN-01 — Precisión numérica y regla de redondeo

1. **Tipos obligatorios:**
   * Backend (Python): `decimal.Decimal` (prohibido `float` para cálculos monetarios, porcentajes o cotizaciones).
   * Base de datos (PostgreSQL): `NUMERIC`.
2. **Única regla de redondeo:** **`ROUND_HALF_UP`** (redondeo comercial: `0.005` → `0.01`).
3. **Precisiones estándar:**

| Concepto | Tipo PostgreSQL | Decimales | Ejemplo |
| --- | --- | --- | --- |
| Montos monetarios (`amount`, `base_amount_ars`, `charges_ars`, `total_ars`, cuotas) | `NUMERIC(14, 2)` | 2 | `153000.00` |
| Cotizaciones (`buy`, `sell`, `exchange_rate`, `official_exchange_rate`) | `NUMERIC(14, 4)` | 4 | `1000.0000` |
| Porcentajes de impuestos (`percentage`) | `NUMERIC(5, 2)` | 2 | `21.00` |

4. **Centralización:** Toda vista previa y persistencia numérica pasa por el servicio de cálculo del backend (`POST /api/v1/expenses/preview` y servicios de dominio).

---

## RN-02 — Zona horaria, idioma y formato regional

1. **Zona horaria de negocio:** `America/Argentina/Buenos_Aires` (UTC-3). Se utiliza para:
   * determinar la fecha «hoy» al repetir un gasto o precargar formularios;
   * determinar el mes actual del dashboard;
   * evaluar la fecha de cierre de resúmenes y la vigencia de `charge_rules`;
   * asignar `rate_date` de cotizaciones BNA.
2. **Almacenamiento en base de datos:** Todos los timestamps de auditoría y sesión (`created_at`, `updated_at`, `deleted_at`, `fetched_at`, `expires_at`) se guardan en UTC (`TIMESTAMPTZ`). Las fechas de calendario (`expense_date`, `closing_date`, `due_date`, `rate_date`, `valid_from`, `valid_to`) se guardan como `DATE`.
3. **Formato de presentación en UI (`es-AR`):**
   * Moneda: `\$ 1.234,56` (ARS) y `USD 100,00` (USD).
   * Fechas: `DD/MM/YYYY`.
4. **Identificadores técnicos:** Código fuente, nombres de tablas, columnas, enums, endpoints y variables de entorno en **inglés**.

---

## RN-03 — Clasificación legal y fórmula de cálculo para gastos en USD

### Invariante fundamental

> [!WARNING]
> El campo `exchange_rate` **siempre almacena la cotización base sin impuestos**. El 30% de la percepción RG 5617 **nunca** se incluye dentro de `exchange_rate`, sino que se modela como una regla en `charge_rules` y se persiste en `expense_charges`. De esta forma se evita el doble cómputo o calcular el 21%/2% sobre una base inflada.

### Dimensiones independientes para gastos en `USD`

1. **Origen legal (`expense_origin`):**
   * `local_usd`: operación en USD dentro de Argentina.
   * `foreign_goods_travel`: bienes físicos o viajes/alojamientos/consumos en el exterior (no digitales).
   * `foreign_digital_service`: servicios digitales prestados por sujetos del exterior (ej. streaming, nube, software).
   * `foreign_game`: compras en las plataformas de juegos que la RG ARCA 5677/2025 excluye de la RG 5617 (ej. Steam, PlayStation Network, Epic Games). Pagan IVA e IIBB digital, nunca el 30%. La app no identifica la plataforma: la persona elige el origen.
   * `exempt`: consumos del exterior alcanzados por exención legal (ej. libros, educación, salud).
2. **Liquidación (`usd_settlement`):**
   * `ars_card`: liquidado en pesos al tipo de cambio oficial + percepciones aplicables (dólar tarjeta).
   * `own_usd`: pagado con dólares propios del usuario (no paga RG 5617 30%).

### Matriz legal de impuestos sugeridos por defecto

Ejemplo ilustrativo con **USD 100,00** y cotización base **BNA Billete Venta = \$ 1.000,0000** (IIBB de referencia: **2,00%**):

| Origen (`expense_origin`) | Liquidación (`usd_settlement`) | RG 5617 (30%) | IVA Digital (21%) | IIBB Digital (ej. 2%) | Capital real | Impuestos en ARS | Total equiv. ARS |
| --- | --- | :---: | :---: | :---: | --- | --- | --- |
| `local_usd` | `own_usd` | No | No | No | USD 100,00 | \$ 0,00 | \$ 100.000,00 |
| `local_usd` | `ars_card` | No | No | No | \$ 100.000,00 | \$ 0,00 | \$ 100.000,00 |
| `foreign_goods_travel` | `ars_card` | **Sí** | No | No | \$ 100.000,00 | \$ 30.000,00 | \$ 130.000,00 |
| `foreign_goods_travel` | `own_usd` | No | No | No | USD 100,00 | \$ 0,00 | \$ 100.000,00 |
| `foreign_digital_service` | `ars_card` | **Sí** | **Sí** | **Sí** | \$ 100.000,00 | \$ 53.000,00 | \$ 153.000,00 |
| `foreign_digital_service` | `own_usd` | No | **Sí** | **Sí** | USD 100,00 | \$ 23.000,00 | \$ 123.000,00 |
| `foreign_game` | `ars_card` | No | **Sí** | **Sí** | \$ 100.000,00 | \$ 23.000,00 | \$ 123.000,00 |
| `foreign_game` | `own_usd` | No | **Sí** | **Sí** | USD 100,00 | \$ 23.000,00 | \$ 123.000,00 |
| `exempt` | `ars_card` o `own_usd` | No | No | No | USD 100,00 o \$ 100.000,00 | \$ 0,00 | \$ 100.000,00 |

* El usuario puede **activar o desactivar individualmente** cualquier regla sugerida antes de guardar el gasto.
* **Separación de flujos reales:** cuando `usd_settlement = own_usd` y `expense_origin = foreign_digital_service`, el sistema guarda por separado el capital en USD (`amount = 100.00`, `currency = USD`), los impuestos cobrados en pesos (`charges_ars = 23000.00` más las filas detalladas en `expense_charges`) y el costo total equivalente en pesos (`total_ars = 123000.00`).

### Fórmulas de cálculo paso a paso

**Para gastos en `USD`:**
1. `base_amount_ars = round_half_up(amount * exchange_rate, 2)`
2. Para cada regla activa seleccionada, ordenadas por `sort_order`:
   * Si `calculation_base == BASE_AMOUNT`:
     `charge_amount_ars = round_half_up(base_amount_ars * (percentage / Decimal("100")), 2)`
   * Si `calculation_base == AMOUNT_WITH_TAX`:
     `charge_amount_ars = round_half_up((base_amount_ars + running_charges_ars) * (percentage / Decimal("100")), 2)`
   * `running_charges_ars += charge_amount_ars`
3. `charges_ars = sum(charge_amount_ars)`
4. `total_ars = base_amount_ars + charges_ars`

*(Todas las reglas legales iniciales —RG 5617, IVA Digital e IIBB Digital— usan `calculation_base = BASE_AMOUNT`, por lo que el 21% y el 2% se calculan sobre la base **sin** el 30%.)*

**Para gastos en `ARS`:**
* `exchange_rate = NULL`, `rate_source = NULL`, `quote_kind = NULL`, `rate_side = NULL`, `expense_origin = NULL`, `usd_settlement = NULL`.
* `base_amount_ars = round_half_up(amount, 2)`.
* `charges_ars = sum(charge_amount_ars)` para cualquier regla aplicable a `ARS` que el usuario haya creado y activado (ej. Impuesto de Sellos); `0.00` por defecto.
* `total_ars = base_amount_ars + charges_ars`.

### Snapshot histórico inmutable

* Editar una regla en `charge_rules` o actualizar/corregir una fila en `exchange_rates` **nunca modifica** los gastos ya guardados ni sus filas en `expense_charges`.
* Únicamente los gastos en estado `pending_confirmation` asociados a un resumen de tarjeta se recalculan cuando el usuario confirma la cotización oficial de ese resumen (`RN-06`).
* **Editar un gasto conserva su snapshot** (cotización, porcentajes y estado) mientras no cambien la moneda, la fecha, el origen, la liquidación ni la cotización manual. En `USD` tampoco debe cambiar la tarjeta, ni pasar de tarjeta a otro medio de pago o al revés, porque la cotización oficial es la de su resumen.
  * Cambiar solo el monto o los cargos habilitados recalcula con la cotización y los porcentajes guardados.
  * Si cambia alguno de esos datos, se recalcula como un gasto nuevo y `status` vuelve a asignarse según `RN-07`.

---

## RN-04 — Reglas fiscales (`charge_rules`) y padrón inicial de 24 jurisdicciones

1. **Propiedad por usuario:** Cada fila de `charge_rules` pertenece a un `user_id`. Ningún usuario puede leer ni alterar las reglas de otro.
2. **Clonación inicial:** Al crearse un usuario, el backend siembra sus reglas iniciales según su `user_settings.province`:
   * **RG 5617 (Percepción Ganancias):** `30.00%`, `currency = USD`, `calculation_base = BASE_AMOUNT`, aplica a `foreign_goods_travel` y `foreign_digital_service` (no a `foreign_game`) con `usd_settlement = ars_card`.
   * **IVA Servicios Digitales (Ley 27.430 / RG 4240):** `21.00%`, `currency = USD`, `calculation_base = BASE_AMOUNT`, aplica a `foreign_digital_service` y `foreign_game` con `ars_card` y `own_usd`.
   * **IIBB Servicios Digitales (Provincial):** alícuota inicial según la tabla de 24 jurisdicciones de abajo, `currency = USD`, `calculation_base = BASE_AMOUNT`, aplica a `foreign_digital_service` y `foreign_game` con `ars_card` y `own_usd`.
3. **Personalización libre:** El usuario puede cambiar el porcentaje de su IIBB, crear nuevas reglas (ej. Impuesto de Sellos aplicable a `credit_card`), fijar rangos de vigencia (`valid_from`, `valid_to`) o desactivar reglas existentes.

### Padrón inicial de referencia de IIBB para servicios digitales (24 jurisdicciones)

> [!NOTE]
> Los porcentajes siguientes son **valores iniciales de referencia** para el *seed* del sistema. En Argentina cada provincia actualiza sus alícuotas en su Ley Impositiva anual y mediante padrones dinámicos (por ejemplo, Santa Fe diferencia 3,00% para plataformas audiovisuales y 4,50% para otros servicios digitales). Cada usuario puede **editar libremente su porcentaje en `charge_rules`**, y el seed puede actualizarse sin afectar gastos históricos ni las reglas de las cuentas que ya existen.

| Código | Jurisdicción | Alícuota inicial de referencia (%) | Observación |
| --- | --- | :---: | --- |
| `AR-C` | Ciudad Autónoma de Buenos Aires (CABA) | `2.00` | Régimen AGIP servicios digitales |
| `AR-B` | Buenos Aires (PBA) | `2.00` | Régimen ARBA servicios digitales |
| `AR-X` | Córdoba | `3.00` | Decreto 2445/2023, art. 361 |
| `AR-S` | Santa Fe | `3.00` | Referencia audiovisual API (otros servicios: hasta 4,50%, editable) |
| `AR-M` | Mendoza | `0.00` | Sin régimen de percepción en tarjetas conocido (enero de 2027); editable |
| `AR-A` | Salta | `3.60` | Referencia régimen digital provincial |
| `AR-Q` | Neuquén | `4.00` | Ley 3541 (impositiva 2026), art. 9 |
| `AR-R` | Río Negro | `5.00` | Referencia régimen digital provincial |
| `AR-L` | La Pampa | `1.00` | Referencia régimen digital provincial |
| `AR-H` | Chaco | `5.50` | Referencia régimen digital provincial |
| `AR-V` | Tierra del Fuego | `3.00` | Referencia régimen digital provincial |
| `AR-K` | Catamarca | `0.00` | Editable por usuario según padrón |
| `AR-U` | Chubut | `0.00` | Editable por usuario según padrón |
| `AR-W` | Corrientes | `0.00` | Editable por usuario según padrón |
| `AR-E` | Entre Ríos | `0.00` | Editable por usuario según padrón |
| `AR-P` | Formosa | `0.00` | Editable por usuario según padrón |
| `AR-Y` | Jujuy | `0.00` | Editable por usuario según padrón |
| `AR-F` | La Rioja | `0.00` | Editable por usuario según padrón |
| `AR-N` | Misiones | `0.00` | Editable por usuario según padrón |
| `AR-J` | San Juan | `3.00` | Resoluciones DGR 755/2025 y 894/2025 |
| `AR-D` | San Luis | `0.00` | Editable por usuario según padrón |
| `AR-Z` | Santa Cruz | `0.00` | Editable por usuario según padrón |
| `AR-G` | Santiago del Estero | `0.00` | Editable por usuario según padrón |
| `AR-T` | Tucumán | `0.00` | Editable por usuario según padrón |

---

## RN-05 — Cotizaciones del Banco Nación (`ProveedorCotizacion`)

1. **Dimensiones almacenadas:**
   * `quote_kind`: `billete` | `divisa`.
   * Valores de pizarra: `buy` (compra) y `sell` (venta), ambos `NUMERIC(14, 4)`.
   * `source`: origen del dato (ej. `bna_scraper`, `dolarapi`, `argentinadatos`, `manual_admin`).
   * `rate_date`: fecha hábil de la pizarra.
   * `fetched_at`: instante UTC de obtención.
2. **Cotización por defecto:** **BNA Billete Venta** (`quote_kind = billete`, `rate_side = sell`), editable por usuario en `user_settings` y sobrescribible en cada gasto (`is_manual_rate = true`).
3. **Desacoplamiento total:** Nunca se consulta una fuente externa al cargar, editar o previsualizar un gasto. Solo se lee de la tabla `exchange_rates`.
4. **Estrategia de sincronización con fallback (`ProveedorCotizacion`):**
   1. Intentar **Scraper BNA** (`bna.com.ar`).
   2. Si falla o cambia el formato HTML, intentar **API pública comunitaria** (DolarAPI / ArgentinaDatos) obteniendo cotización oficial/BNA.
   3. Si ambas fuentes fallan, conservar la **última cotización hábil registrada** y emitir error/alerta en **Sentry** para revisión.
5. **Idempotencia:** Índice único por `(source, quote_kind, rate_date)` para realizar *upsert* seguro si el cron corre más de una vez en el mismo día.
6. **Feriados y fines de semana:** Si no existe cotización para la fecha del gasto o el día actual, se utiliza la cotización con el mayor `rate_date <= fecha_consultada`, exponiendo en la respuesta y en la UI la fecha real utilizada (`is_fallback_date = true`).
7. **Permisos:** Solo un usuario con rol `admin` puede crear o corregir cotizaciones oficiales en `POST /api/v1/exchange-rates`.

---

## RN-06 — Medios de pago, tarjetas, resúmenes y cuotas

### Medios de pago fijos (`payment_method`)

* `cash` (Efectivo)
* `debit` (Débito)
* `transfer_wallet` (Transferencia / Billetera virtual)
* `credit_card` (Tarjeta de crédito — requiere `card_id`)

### Asignación y nombrado de resúmenes (`card_statements`)

1. **Cálculo de fecha de cierre (`closing_date`):** para un mes `(year, month)` dado, `closing_date = min(closing_day, last_day_of_month(year, month))`.
2. **Inclusión el día de cierre:** una compra realizada **exactamente el día de cierre** entra en ese resumen (`expense_date <= closing_date`). Una compra posterior entra en el resumen del mes siguiente.
3. **Nombrado del resumen:** el resumen se identifica por su **mes de cierre** (`statement_year`, `statement_month`) y siempre muestra visible su fecha de vencimiento (`due_date`).
4. **Cálculo inicial de `due_date`:** se deriva de `due_day`. Si `due_day >= closing_day`, cae en el mismo mes calendario (ajustado al último día del mes si excede); si `due_day < closing_day`, cae en el mes calendario siguiente (ajustado al último día del mes si excede). El usuario puede ver la fecha y, mientras no esté `paid`, confirmar los gastos del resumen.
5. **Autocreación:** al registrar un gasto con tarjeta o un plan de cuotas, si no existe el `card_statement` del período correspondiente, el backend lo crea automáticamente en estado `open`.

### Ciclo de vida de `card_statements`

```text
open ──(confirmar cotización USD o cerrar)──▶ closed ──(marcar pagado)──▶ paid
  ▲                                              ▲                          │
  └──────────────────────────────────────────────┴────(reopen explícito)────┘
```

1. **Confirmación de resumen USD:** cuando el usuario ingresa `official_exchange_rate` en un resumen, todos los gastos del resumen con `currency = USD` y `status = pending_confirmation`:
   * reciben `exchange_rate = official_exchange_rate` e `is_manual_rate = false`;
   * recalculan `base_amount_ars`, `expense_charges`, `charges_ars` y `total_ars` usando la regla vigente del usuario al momento de confirmación (respetando los cargos habilitados en cada gasto). Si la regla de un cargo fue eliminada, desactivada o venció, se usa el porcentaje guardado en el gasto;
   * pasan a `status = confirmed`.
2. **Bloqueo en estado `paid`:** cuando un resumen está `paid`, sus gastos pasan a `paid` y **no se permite** crear, editar ni eliminar gastos dentro de ese resumen. Para modificar cualquier movimiento se debe ejecutar explícitamente la acción `reopen` sobre el resumen.
3. **Pago con USD pendientes y reapertura:** un resumen se puede pagar aunque tenga consumos USD sin cotización oficial. Al reabrirlo, esos consumos (`rate_source` distinto de `statement_official`) vuelven a `pending_confirmation`; los demás pasan a `confirmed`.

### Planes de cuotas (`installment_plans`)

1. **Materialización:** crear un plan genera filas reales en `expenses` vinculadas por `installment_plan_id`, con `installment_number` y `total_installments` guardados en el plan, evitando `UNION`s en consultas de dashboard.
2. **Dos modos de ingreso:**
   * `input_mode = total`: el usuario ingresa el monto total original (`total_amount`). El backend calcula:
     * `base_installment = round_half_up(total_amount / total_installments, 2)`
     * Cuotas `1 .. N-1`: `base_installment`
     * Última cuota `N`: `total_amount - (base_installment * (total_installments - 1))` (absorbe exactamente cualquier diferencia de centavos).
   * `input_mode = per_installment`: el usuario ingresa el valor fijo de una cuota (`installment_amount`). El backend calcula `total_amount = round_half_up(installment_amount * total_installments, 2)` y asigna `installment_amount` a todas las cuotas.
3. **Planes ya en curso (`starting_installment`):**
   * Rango permitido: `1 <= starting_installment <= total_installments` (default `1`).
   * Si `starting_installment = 5` y `total_installments = 12`, el backend **solo crea las cuotas 5 a 12**, asignando la cuota `5` al resumen `first_statement` indicado y las restantes consecutivamente mes a mes, conservando la numeración real (`5/12`, `6/12`, …, `12/12`).
4. **Cuotas en USD:** nacen en estado `pending_confirmation` (o `scheduled` si su resumen es futuro) usando la cotización base BNA vigente como estimación, y se confirman al cerrar/confirmar cada resumen.
5. **Anulación del plan:** marca `status = cancelled` **únicamente** en las cuotas no pagadas (`status != paid`). Las cuotas ya pagadas permanecen intactas para preservar la historia real. Una cuota suelta no se edita ni se elimina (`EXPENSE_PLAN_MANAGED`).
6. **Invariante de suma:** para un plan nuevo (`starting_installment = 1`), la suma exacta de `amount` de sus cuotas generadas debe ser igual a `total_amount`.

---

## RN-07 — Estados de los gastos y vista Devengado vs. Caja

### Estados válidos de `expenses.status`

| Estado | Significado | Cuándo se asigna |
| --- | --- | --- |
| `scheduled` | Cuota futura programada aún no vencida. | Cuotas futuras de un plan cuyo resumen aún no corresponde confirmar. |
| `pending_confirmation` | Consumo USD con tarjeta pendiente de cotización real del resumen. | Gastos `credit_card` en `USD` (sin confirmación aún de su `card_statement`). |
| `confirmed` | Gasto con importe y cotización definitivos. | Gastos contado (`ARS` o `USD`), gastos `credit_card` en `ARS` y gastos `USD` cuyo resumen ya fue confirmado. |
| `paid` | Incluido en un resumen marcado como pagado (bloqueado para edición/baja). | Al ejecutar `mark-paid` sobre el `card_statement` padre. |
| `cancelled` | Cuota anulada por cancelación del plan. | Al ejecutar `cancel` sobre un `installment_plan`. |

### Transiciones permitidas

* `scheduled` → `pending_confirmation` | `confirmed` | `cancelled`
* `pending_confirmation` → `confirmed` | `paid` | `cancelled`
* `confirmed` → `paid` | `cancelled`
* `confirmed` ↔ `pending_confirmation` (solo al editar un gasto: cambia su moneda o medio de pago, o deja de valer la cotización confirmada; ver `RN-03`)
* `paid` → `confirmed` | `pending_confirmation` (consumo USD sin cotización oficial) (solo mediante acción `reopen` sobre el `card_statement` padre)
* `cancelled` → *(estado final)*

### Regla de imputación temporal: Devengado vs. Caja

| Modo | Gastos contado (`cash`, `debit`, `transfer_wallet`) | Gastos con tarjeta (`credit_card`) |
| --- | --- | --- |
| **Devengado (`accrual`)** | Se imputa por `expense_date`. | Para gastos simples: por `expense_date`. Para cuotas: por la fecha/mes de cada cuota individual (`expense_date` asignada a su mes de resumen correspondiente), nunca todo el total en el mes de compra. |
| **Caja (`cash`)** | Se imputa por `expense_date`. | Se imputa al mes de **`card_statements.due_date`** (cuándo efectivamente sale el dinero al pagar el resumen). |

* En ambos modos y en todos los agregados se **excluyen** los registros con `status = cancelled` o `deleted_at IS NOT NULL`.

---

## RN-08 — Borrado lógico e integridad histórica

1. **Tablas con soft-delete (`deleted_at`):** `categories`, `tags`, `cards`, `expenses` y `expense_templates`.
2. **Borrado de categorías/etiquetas/tarjetas:** nunca borra en cascada gastos históricos. Los gastos siguen mostrando el nombre, icono y token de color del elemento borrado en vistas históricas, mientras que los selectores de alta solo ofrecen registros con `deleted_at IS NULL`.
3. **Reutilización de nombres:** índices únicos parciales `WHERE deleted_at IS NULL` permiten eliminar una categoría (ej. «Mascotas») y volver a crear otra con el mismo nombre.
4. **Recuperar un gasto eliminado:** vuelve tal como estaba, con su cotización, impuestos y etiquetas, sin recalcular nada. Se rechaza en dos casos:
   * su resumen está `paid` (`EXPENSE_STATEMENT_PAID`): primero hay que reabrirlo;
   * es un vencimiento recurrente que ya se volvió a registrar (`COMMON_CONFLICT`): quedaría duplicado.

---

## RN-09 — Seguridad, contraseñas, sesiones y aislamiento

1. **Contraseñas:** mínimo 8 caracteres. Hasheadas exclusivamente con **Argon2**.
2. **Tokens JWT:**
   * **Access token:** duración **15 minutos**, en cookie `HttpOnly`, `SameSite=Lax`, `Secure` en producción.
   * **Refresh token:** duración **30 días**, en cookie `HttpOnly`, `SameSite=Lax`, `Secure` en producción; su **hash** se almacena en la tabla `refresh_tokens` con rotación y revocación real en `/auth/refresh` y `/auth/logout`.
   * **Reutilización:** cada refresh token sirve una sola vez. Si se presenta uno ya renovado, se lo trata como robado y se revoca la sesión de ese dispositivo (toda su cadena de renovaciones). Las sesiones de otros dispositivos no se tocan.
   * **Cierre de sesión:** el refresh token deja de servir en el momento. El access token se borra del navegador, pero si alguien lo copió antes sigue siendo válido hasta vencer (15 minutos como máximo). Se acepta para no consultar una lista de tokens en cada pedido.
   * **Una sola renovación a la vez:** en la web, los pedidos y las pestañas de un mismo navegador comparten la renovación (`refreshSession` en el cliente API).
3. **Protección CSRF:** esquema Double Submit Cookie (`csrf_token` legible por JS enviado en header `X-CSRF-Token`) para todos los métodos que modifican estado (`POST`, `PUT`, `PATCH`, `DELETE`), más validación de `Origin` / `Referer` contra `FRONTEND_ORIGIN`.
4. **Rate-limit de login persistido en PostgreSQL (`login_attempts`):**
   * Tras **5 intentos fallidos consecutivos** (evaluado por combinación de `email` e `ip_address`), el login queda bloqueado por **15 minutos**.
   * **Espera por cuenta:** los intentos sobre una misma cuenta se suman aunque cambie la IP. Desde el 5.º, cada intento fallido obliga a esperar antes del siguiente: 30 segundos, 1 minuto, 2, 4, 8 y un máximo de 15 minutos. La cuenta nunca queda bloqueada del todo. La suma vuelve a cero al ingresar bien o tras 24 horas sin intentos fallidos.
   * **Dispositivos conocidos:** el navegador donde la persona ya ingresó guarda una cookie firmada (`known_device`, `HttpOnly`, 180 días) y no hace la espera por cuenta, aunque haya cerrado sesión. Esa cookie no da acceso por sí sola, y el bloqueo por `email` e IP también rige para esos dispositivos.
   * Un email sin cuenta responde igual que uno registrado.
   * Persistirlo en PostgreSQL garantiza funcionamiento idéntico en Vercel serverless y en VPS Docker.
5. **Recuperar y cambiar la contraseña:**
   * El enlace de recuperación vence a los **60 minutos** y sirve **una sola vez**. Está firmado y atado a la contraseña vigente: cambiarla por cualquier medio anula los enlaces anteriores. Por eso no se guarda en la base.
   * El token viaja después de `#`, así no llega a ningún registro de accesos, y la pantalla lo quita de la barra de direcciones.
   * Pedir el enlace responde igual, y tarda al menos 2,5 segundos, exista o no la cuenta y aunque falle el envío. Como máximo se envían **3 por hora** a un mismo email.
   * Recuperarla cierra **todas** las sesiones, termina la espera por intentos fallidos y deja el email verificado. Cambiarla desde Ajustes pide la actual y cierra todas las sesiones **menos la que se está usando**.
   * En una sesión cerrada a distancia rige la misma regla que en el cierre de sesión: el access token ya emitido puede servir hasta 15 minutos.
6. **Verificación de email:** el enlace vence a las **48 horas**. No verificar no limita el uso de la app. Los mensajes nunca incluyen el nombre de la persona, porque lo elige quien se registra y podría usarlo para enviar texto propio a un email ajeno.
7. **Eliminar la cuenta:** pide la contraseña y borra en el momento, sin vuelta atrás, todas las filas de la persona en todas las tablas. Es la única excepción a `RN-08`. Los backups anteriores conservan los datos hasta que vencen. La única persona `admin` activa no puede eliminar su cuenta (`AUTH_LAST_ADMIN`).
8. **Descargar los datos:** incluye todo lo que la persona cargó, también lo eliminado con borrado lógico. No incluye la contraseña ni las sesiones.
9. **Aislamiento multiusuario:** toda consulta en la capa de repositorios filtra obligatoriamente por `user_id` obtenido del token autenticado (nunca desde el payload del cliente). Se valida con tests automatizados usando dos usuarios distintos.
10. **Compatibilidad móvil futura:** el backend acepta cookies `HttpOnly` para web y está diseñado para habilitar `Authorization: Bearer` sin cambiar las rutas de negocio.

---

## RN-10 — Plantillas, repetir gasto e importación CSV

1. **Plantillas (`expense_templates`):** almacenan configuraciones de gastos frecuentes por usuario (concepto, monto sugerido opcional, moneda, categoría, etiquetas, medio de pago, tarjeta, origen USD, liquidación USD, notas). Seleccionar una plantilla precarga el formulario; nunca crea un gasto automáticamente.
2. **Repetir gasto:** clona un gasto existente perteneciente al usuario creando un nuevo registro con:
   * `expense_date` = fecha actual en `America/Argentina/Buenos_Aires`;
   * si es `USD` y no se envía cotización manual, utiliza la última cotización BNA hábil disponible y recalcula impuestos con `charge_rules` vigentes.
   * aplica solo los cargos que tenía el original: si no tenía ninguno, no agrega;
   * conserva el tipo (`entry_type`) y, si sigue existiendo, el gasto original de un reintegro;
   * si su tarjeta fue eliminada, hay que elegir otra (`EXPENSE_CARD_REQUIRED`).
3. **Importación CSV (Etapa 6):**
   * Acepta la **plantilla CSV propia** (`GET /api/v1/expenses/import/template`) y el archivo que exporta la app (`GET /api/v1/reports/expenses.csv`).
   * **Formato argentino:** separador `;`, encabezados y valores en español, fechas `DD/MM/AAAA` y coma decimal. También lee el formato anterior: separador `,`, encabezados y códigos en inglés y fechas `AAAA-MM-DD`. Mayúsculas, acentos y espacios de los encabezados y valores fijos no importan. Las etiquetas se separan con `|`.
   * Solo admite **gastos simples** en `ARS` o `USD` (no planes de cuotas). Una cuota exportada entra como un gasto suelto, sin su plan; una anulada (`estado`) se rechaza, porque volvería a sumar.
   * **Columnas opcionales**, presentes en lo exportado: `tipo` (`Gasto` por defecto, o `Reintegro`, que queda sin vincular a su gasto original) e `impuestos_ars`. Las demás columnas del archivo se ignoran.
   * **Impuestos:** siempre los calcula el backend. Con `impuestos_ars` en `0` el gasto no lleva impuestos; vacío, lleva los vigentes; con otro valor, debe coincidir con el calculado o la fila se informa como error.
   * `cotizacion_base` se guarda como cotización manual, sin impuestos (`RN-03`).
   * No detecta repetidos: importar dos veces el mismo archivo duplica los gastos.
   * **Atomicidad todo-o-nada:** se validan todas las filas antes de insertar; si una sola fila tiene error, la transacción completa se aborta y se retorna la lista de errores por línea y campo.
   * **Números:** acepta `1234`, `1234.56`, `1234,56`, `1.234,56` y `1.234.567`. Un número como `1.234` o `1,234` se rechaza por ambiguo (podría ser 1234 o 1,23), igual que en los formularios. Si el archivo está separado por comas, el valor con coma va entre comillas.
   * Una fila con más celdas que columnas se informa como error: suele ser un texto que contiene el separador, sin comillas.
   * El límite máximo de filas y tamaño de archivo se configura mediante variables de entorno (`CSV_MAX_ROWS`, `CSV_MAX_FILE_BYTES`).
4. **Sugerencia por concepto:** en un gasto nuevo y vacío, la app propone la categoría, el medio de pago y la tarjeta del **último gasto** (por fecha) con el mismo concepto, sin distinguir mayúsculas. No cuenta reintegros, anulados ni eliminados, y no propone una categoría o tarjeta eliminada. Nunca reemplaza lo que la persona ya eligió.

---

## RN-19 — Cuánto me queda este mes

*(Las reglas `RN-11` a `RN-18` están en los documentos 09 a 12.)*

`queda = ingresos − pagado sin tarjeta − resúmenes que vencen − recurrentes pendientes`

Se calcula en el backend, en ARS, solo para el **mes en curso**. No depende de la vista Devengado/Caja.

1. **Ingresos:** los que tienen fecha en el mes.
2. **Pagado sin tarjeta:** gastos con fecha en el mes y medio de pago distinto de `credit_card`. Los reintegros restan; los anulados y eliminados no cuentan.
3. **Resúmenes que vencen:** total de cada `card_statement` con `due_date` en el mes, **pagado o no**. Uno con saldo a favor cuenta como `0`.
4. **Recurrentes pendientes:** ciclos de reglas activas que todavía no se registraron y que se pagan en el mes. Sin tarjeta, la fecha de pago es la del ciclo; con tarjeta, el vencimiento del resumen en el que caería. Así, registrar un recurrente lo cambia de línea y **no cambia el resultado**.
5. **Recurrentes en USD:** se valúan con la última cotización guardada, según las preferencias del usuario, más sus impuestos vigentes. Si no hay cotización, no se suman y se avisa cuántos faltan.
6. Un resumen o recurrente vencido de un mes anterior no se suma: figura como vencido en Vencimientos.
