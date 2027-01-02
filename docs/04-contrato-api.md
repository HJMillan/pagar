# 04 — Contrato de API (`/api/v1`)

* **Proyecto:** **pag.ar**
* **Base URL:** `/api/v1` (mismo dominio en `https://pag.ar/api/v1`)
* **Especificación interactiva:** `/openapi.json` y `/docs` (deshabilitable en producción si se desea)
* **Última actualización:** 28 de diciembre de 2026

> [!NOTE]
> El cliente TypeScript del frontend se **autogenera a partir del esquema OpenAPI** de FastAPI. No se duplican interfaces ni llamadas `fetch` manuales fuera del cliente generado.

---

## 1. Convenciones generales

1. **Formato de datos:** JSON en `snake_case`.
2. **Montos, cotizaciones y porcentajes en JSON:** representados como **strings decimales** (ej. `"153000.00"`, `"1000.0000"`, `"21.00"`) para evitar pérdida de precisión por punto flotante en JavaScript.
3. **Fechas y timestamps:**
   * Fechas calendario (`DATE`): ISO 8601 `YYYY-MM-DD` (ej. `"2026-12-28"`).
   * Timestamps (`TIMESTAMPTZ`): ISO 8601 UTC con `Z` (ej. `"2026-12-28T21:39:05Z"`).
4. **Paginación estándar en listados:**
   * Parámetros de consulta: `page` (default `1`, mín. `1`), `page_size` (default `20`, mín. `1`, máx. `100`).
   * Estructura de respuesta:

```json
{
  "items": [],
  "page": 1,
  "page_size": 20,
  "total": 42,
  "total_pages": 3
}
```

5. **Autenticación y CSRF:**
   * **Web (v1.0):** cookies `HttpOnly` (`access_token` de 15 min, `refresh_token` de 30 días, `SameSite=Lax`, `Secure` en producción) + cookie `csrf_token` enviada por el cliente en el header `X-CSRF-Token` en todo `POST`, `PUT`, `PATCH` y `DELETE`. Sin una sesión vigente, esos métodos devuelven `401` (hay que renovar); con sesión y CSRF inválido, `403`.
   * **Preparación móvil (futuro):** la capa de dependencia de autenticación admite leer `Authorization: Bearer <token>` sin alterar ningún contrato de dominio.
   * **Endpoint interno de cron:** protegido exclusivamente con el header `X-Cron-Secret`.
6. **Sin formatos de presentación web:** el backend nunca devuelve HTML ni textos pre-formateados con símbolos de moneda; solo valores puros y códigos.

---

## 2. Formato estándar de errores y catálogo de códigos

Todas las respuestas de error (`4xx` y `5xx`) comparten exactamente la misma estructura:

```json
{
  "error": {
    "code": "EXPENSE_STATEMENT_PAID",
    "message": "No se puede modificar un gasto perteneciente a un resumen pagado.",
    "details": {
      "statement_id": "2c8d5e10-..."
    },
    "request_id": "req_01J..."
  }
}
```

### Catálogo único de códigos de error

| Dominio | Código | HTTP | Significado |
| --- | --- | :---: | --- |
| **COMMON** | `COMMON_VALIDATION_ERROR` | `422` | Error de validación de esquema/tipos (Pydantic), o un valor que no se puede guardar: total mayor al máximo, fecha fuera de rango o texto con caracteres nulos. |
| **COMMON** | `COMMON_NOT_FOUND` | `404` | Recurso inexistente o perteneciente a otro usuario. |
| **COMMON** | `COMMON_CONFLICT` | `409` | Violación de unicidad (ej. nombre duplicado). |
| **COMMON** | `COMMON_SERVICE_UNAVAILABLE` | `503` | No se pudo conectar con la base (`/health/database`). |
| **COMMON** | `COMMON_INTERNAL_ERROR` | `500` | Error inesperado (registrado en Sentry). |
| **AUTH** | `AUTH_INVALID_CREDENTIALS` | `401` | Email o contraseña incorrectos. |
| **AUTH** | `AUTH_UNAUTHORIZED` | `401` | Falta token o es inválido/expirado. |
| **AUTH** | `AUTH_FORBIDDEN` | `403` | Rol insuficiente (ej. usuario no `admin` intentando cargar BNA oficial). |
| **AUTH** | `AUTH_CSRF_INVALID` | `403` | Header `X-CSRF-Token` ausente o no coincide / `Origin` inválido. |
| **AUTH** | `AUTH_RATE_LIMITED` | `429` | Login bloqueado 15 min tras 5 intentos fallidos desde la misma IP, o en espera creciente por intentos sobre la misma cuenta (`details.locked_until`). También, límite de solicitudes superado. |
| **AUTH** | `AUTH_REGISTRATION_DISABLED` | `403` | `ALLOW_PUBLIC_REGISTRATION=false`. |
| **AUTH** | `AUTH_INVALID_CRON_SECRET` | `401` | Header `X-Cron-Secret` ausente o incorrecto. |
| **AUTH** | `AUTH_WRONG_PASSWORD` | `422` | La contraseña actual no es correcta (al cambiarla o eliminar la cuenta). |
| **AUTH** | `AUTH_INVALID_LINK` | `400` | Enlace de recuperación o verificación vencido, usado o alterado. |
| **AUTH** | `AUTH_EMAIL_DISABLED` | `503` | El envío de emails no está configurado. |
| **AUTH** | `AUTH_EMAIL_FAILED` | `502` | El proveedor no aceptó el email de verificación. |
| **AUTH** | `AUTH_LAST_ADMIN` | `409` | La única persona `admin` no puede eliminar su cuenta. |
| **EXPENSE** | `EXPENSE_INVALID_USD_FIELDS` | `422` | Faltan `expense_origin` o `usd_settlement` en gasto `USD` (o vienen en `ARS`). |
| **EXPENSE** | `EXPENSE_CARD_REQUIRED` | `422` | `payment_method = credit_card` sin `card_id`, o repetir un gasto cuya tarjeta fue eliminada. |
| **EXPENSE** | `EXPENSE_STATEMENT_PAID` | `409` | Gasto bloqueado porque su resumen está en estado `paid`. |
| **EXPENSE** | `EXPENSE_PLAN_MANAGED` | `409` | Acción no permitida directamente sobre una cuota gestionada por un plan. |
| **EXPENSE** | `EXPENSE_INVALID_REFUND` | `422` | Vínculo de reintegro inválido: un gasto común con gasto original, o un gasto con reintegros que pasa a ser uno. |
| **STATEMENT** | `STATEMENT_INVALID_TRANSITION` | `409` | Transición de estado inválida (ej. reabrir un resumen ya abierto). |
| **STATEMENT** | `STATEMENT_RATE_REQUIRED` | `422` | Falta `official_exchange_rate` al confirmar un resumen USD. |
| **INSTALLMENT** | `INSTALLMENT_INVALID_RANGE` | `422` | `starting_installment` fuera de `1..total_installments` o importe inválido. |
| **INSTALLMENT** | `INSTALLMENT_ALREADY_CANCELLED` | `409` | El plan ya fue anulado. |
| **RATE** | `RATE_NOT_AVAILABLE` | `404` | No existe cotización en `exchange_rates` para resolver la conversión. |
| **RATE** | `RATE_SYNC_FAILED` | `502` | Fallaron scraper BNA y fallback API pública (se conserva última hábil). |
| **CHARGE_RULE** | `CHARGE_RULE_INVALID_DATES` | `422` | `valid_to < valid_from`. |
| **CSV** | `CSV_INVALID_FORMAT` | `422` | Encabezados inválidos, codificación incorrecta, archivo ilegible o que excede límites. |
| **CSV** | `CSV_VALIDATION_FAILED` | `422` | Una o más filas fallaron (validación todo-o-nada); `details.errors` lista cada línea. |
| **RECURRING** | `RECURRING_ALREADY_GENERATED` | `409` | Ese vencimiento ya tiene un gasto registrado. |
| **RECURRING** | `RECURRING_INACTIVE` | `409` | La regla está inactiva. |
| **REMINDER** | `REMINDER_INVALID_TRANSITION` | `409` | Completar un recordatorio ya completado, o reabrir uno pendiente. |

---

## 3. Referencia de endpoints (v1.0)

### 3.1 Salud (`Health`)

| Método | Ruta | Auth | Descripción |
| --- | --- | --- | --- |
| `GET` | `/health` | Pública | Estado del servicio API y versión. |
| `GET` | `/health/database` | Pública | Verifica conectividad real contra PostgreSQL. |

### 3.2 Autenticación (`Auth`)

| Método | Ruta | Auth | Descripción |
| --- | --- | --- | --- |
| `GET` | `/auth/config` | Pública | Devuelve `{ "public_registration_enabled": false, "email_enabled": false }` (derivados de `ALLOW_PUBLIC_REGISTRATION` y de `SMTP_HOST` + `EMAIL_FROM`) para mostrar u ocultar «Crear cuenta» y «¿Olvidaste tu contraseña?». |
| `POST` | `/auth/register` | Pública (si `ALLOW_PUBLIC_REGISTRATION=true`) | Crea cuenta `user`, `user_settings`, categorías base y `charge_rules`. |
| `POST` | `/auth/login` | Pública | Valida credenciales (Argon2 + rate-limit), emite cookies `HttpOnly` + `csrf_token`. |
| `POST` | `/auth/refresh` | Cookie `refresh_token` | Rota el refresh token y emite nuevo access token. Presentar un token ya renovado devuelve `401` y cierra solo la sesión de ese dispositivo. |
| `POST` | `/auth/logout` | Autenticado | Revoca el refresh token activo en `refresh_tokens` y limpia cookies. |
| `GET` | `/auth/me` | Autenticado | Devuelve datos básicos del usuario actual, su rol y si verificó el email (`email_verified`). |
| `POST` | `/auth/password-reset` | Pública | `{ email }`. Envía el enlace de recuperación. Siempre responde lo mismo, exista o no la cuenta (`RN-09`). |
| `POST` | `/auth/password-reset/confirm` | Pública | `{ token, new_password }`. Cambia la contraseña y cierra todas las sesiones. |
| `PUT` | `/auth/password` | Autenticado | `{ current_password, new_password }`. Cierra las demás sesiones. |
| `POST` | `/auth/email-verification` | Autenticado | Envía el enlace de verificación (3 por hora). |
| `POST` | `/auth/email-verification/confirm` | Pública | `{ token }`. Se puede repetir sin error. |
| `GET` | `/auth/sessions` | Autenticado | Sesiones abiertas: dispositivo (`user_agent`), última actividad y si es la actual. |
| `DELETE` | `/auth/sessions` | Autenticado | Cierra todas menos la actual. |
| `DELETE` | `/auth/sessions/{id}` | Autenticado | Cierra una. |
| `GET` | `/auth/account/export` | Autenticado | Descarga todos los datos de la persona en JSON. |
| `POST` | `/auth/account/delete` | Autenticado | `{ password }`. Elimina la cuenta y todos sus datos, sin vuelta atrás. |

### 3.3 Ajustes (`Settings`)

| Método | Ruta | Auth | Descripción |
| --- | --- | --- | --- |
| `GET` | `/settings` | `user` | Obtiene `user_settings` del usuario autenticado. |
| `PATCH` | `/settings` | `user` | Actualiza preferencias (moneda, cotización BNA por defecto, provincia, tema, vista dashboard). |

### 3.4 Gastos (`Expenses`)

| Método | Ruta | Auth | Descripción |
| --- | --- | --- | --- |
| `GET` | `/expenses` | `user` | Listado paginado. Filtros: `date_from`, `date_to`, `year`, `month`, `category_id`, `tag_id`, `currency`, `payment_method`, `expense_origin`, `usd_settlement`, `card_id`, `statement_id`, `status`, `view_mode` (`accrual` \| `cash`), `search`. |
| `POST` | `/expenses/preview` | `user` | Calcula y devuelve cotización sugerida/manual, impuestos y totales **sin persistir**. Al editar, `expense_id` y `card_id` (opcionales) indican el gasto guardado para conservar su cotización e impuestos (`RN-03`). |
| `POST` | `/expenses` | `user` | Crea un gasto simple (`ARS` o `USD`). Asigna `card_statement` si es tarjeta. |
| `GET` | `/expenses/{id}` | `user` | Detalle completo incluyendo `charges` y `tags`. |
| `PUT` | `/expenses/{id}` | `user` | Edita un gasto (bloqueado si su resumen está `paid`). Conserva el snapshot salvo que cambien los datos indicados en `RN-03`. |
| `DELETE` | `/expenses/{id}` | `user` | Soft-delete (`deleted_at`). Bloqueado si su resumen está `paid` o si es la cuota de un plan. |
| `POST` | `/expenses/{id}/restore` | `user` | Recupera un gasto eliminado, sin recalcularlo (`RN-08`). Si no está eliminado, lo devuelve como está. |
| `POST` | `/expenses/{id}/repeat` | `user` | Clona un gasto o reintegro con fecha de hoy (`America/Argentina/Buenos_Aires`), cotización BNA vigente y los mismos cargos (`RN-10`). |
| `GET` | `/expenses/suggestion` | `user` | Param `concept`. Categoría, medio de pago y tarjeta del último gasto con ese concepto, o `null` (`RN-10`). |
| `GET` | `/expenses/import/template` | `user` | Descarga la plantilla CSV oficial de **pag.ar**, en formato argentino (`RN-10`). |
| `POST` | `/expenses/import/csv` | `user` | Importa gastos simples desde la plantilla o desde un CSV exportado (`multipart/form-data`) con validación **todo-o-nada**. |

#### Ejemplo: `POST /api/v1/expenses/preview` (Servicio digital exterior con USD propios)

**Request:**
```json
{
  "amount": "100.00",
  "currency": "USD",
  "payment_method": "credit_card",
  "expense_origin": "foreign_digital_service",
  "usd_settlement": "own_usd",
  "expense_date": "2026-12-28",
  "manual_exchange_rate": null,
  "enabled_charge_rule_ids": null
}
```

**Response (`200 OK`):**
```json
{
  "amount": "100.00",
  "currency": "USD",
  "exchange_rate": "1000.0000",
  "quote_kind": "billete",
  "rate_side": "sell",
  "rate_source": "bna_scraper",
  "rate_date": "2026-12-28",
  "is_fallback_date": false,
  "is_manual_rate": false,
  "base_amount_ars": "100000.00",
  "charges": [
    {
      "charge_rule_id": "a1b2c3d4-...",
      "code": "IVA_DIGITAL",
      "name": "IVA Servicios Digitales",
      "percentage": "21.00",
      "calculation_base": "BASE_AMOUNT",
      "amount_ars": "21000.00",
      "enabled": true
    },
    {
      "charge_rule_id": "e5f6g7h8-...",
      "code": "IIBB_DIGITAL",
      "name": "IIBB Servicios Digitales (CABA)",
      "percentage": "2.00",
      "calculation_base": "BASE_AMOUNT",
      "amount_ars": "2000.00",
      "enabled": true
    }
  ],
  "charges_ars": "23000.00",
  "total_ars": "123000.00",
  "real_cashflow": {
    "capital_amount": "100.00",
    "capital_currency": "USD",
    "taxes_ars": "23000.00"
  }
}
```

*(Si `enabled_charge_rule_ids` se envía como `null`, el backend aplica automáticamente todas las reglas vigentes que coincidan con `currency`, `expense_origin` y `usd_settlement`. Si se envía un array explícito de UUIDs, incluyendo `[]`, respeta exactamente las reglas marcadas por el usuario.)*

#### Ejemplo: respuesta de error en `POST /api/v1/expenses/import/csv` (todo-o-nada)

**Response (`422 Unprocessable Entity`):**
```json
{
  "error": {
    "code": "CSV_VALIDATION_FAILED",
    "message": "El archivo contiene errores. No se importó ningún gasto.",
    "details": {
      "total_rows": 15,
      "errors": [
        { "row": 4, "column": "monto_original", "reason": "Debe ser un decimal positivo." },
        { "row": 11, "column": "categoria", "reason": "La categoría 'Viajes' no existe." }
      ]
    },
    "request_id": "req_01J..."
  }
}
```

*(`column` es el encabezado tal como está escrito en el archivo.)*

### 3.5 Plantillas de carga rápida (`Expense Templates`)

| Método | Ruta | Auth | Descripción |
| --- | --- | --- | --- |
| `GET` | `/expense-templates` | `user` | Lista plantillas activas del usuario. |
| `POST` | `/expense-templates` | `user` | Crea una plantilla. |
| `PUT` | `/expense-templates/{id}` | `user` | Edita una plantilla. Lo que no se envía queda igual; `null` vacía `amount`, `category_id`, `card_id` y `notes`. |
| `DELETE` | `/expense-templates/{id}` | `user` | Soft-delete de plantilla. |

### 3.6 Categorías, etiquetas y reglas fiscales

| Recurso | Rutas CRUD (`user`) | Notas |
| --- | --- | --- |
| **Categorías** | `GET / POST /categories`, `PUT / DELETE /categories/{id}` | `DELETE` realiza soft-delete sin afectar gastos históricos. |
| **Etiquetas** | `GET / POST /tags`, `PUT / DELETE /tags/{id}` | `DELETE` realiza soft-delete. |
| **Reglas fiscales** | `GET / POST /charge-rules`, `PUT / DELETE /charge-rules/{id}` | Estrictamente aisladas por `user_id`. |
| **Padrón provincias** | `GET /charge-rules/provinces` | Lista las 24 jurisdicciones con su alícuota de referencia para UI de ajustes/reglas. |

### 3.7 Tarjetas, resúmenes y planes de cuotas

| Método | Ruta | Auth | Descripción |
| --- | --- | --- | --- |
| `GET` / `POST` | `/cards` | `user` | Lista o crea tarjeta de crédito. |
| `PUT` / `DELETE` | `/cards/{id}` | `user` | Edita o realiza soft-delete. |
| `GET` | `/cards/{id}/statement-for-date` | `user` | Param `expense_date`. Resumen en el que entra una compra de esa fecha: período, cierre, vencimiento y estado. No lo crea. |
| `GET` | `/card-statements` | `user` | Lista resúmenes filtrables por `card_id`, `year`, `month`, `status`. Primero los que faltan pagar, por vencimiento más cercano; después los pagados, del más reciente al más antiguo. |
| `GET` | `/card-statements/{id}` | `user` | Detalle del resumen y sus gastos incluidos. |
| `POST` | `/card-statements/{id}/confirm` | `user` | Confirma `official_exchange_rate` del resumen y recalcula gastos USD `pending_confirmation` → `confirmed`. |
| `POST` | `/card-statements/{id}/mark-paid` | `user` | Marca resumen y sus gastos como `paid` (bloquea modificaciones). |
| `POST` | `/card-statements/{id}/reopen` | `user` | Reabre un resumen `paid` (pasa gastos a `confirmed`, o a `pending_confirmation` si son USD sin cotización oficial / resumen a `closed`). |
| `GET` | `/installment-plans` | `user` | Lista planes (`active`, `completed`, `cancelled`). |
| `POST` | `/installment-plans` | `user` | Crea plan nuevo o en curso (`starting_installment`) y genera las filas en `expenses`. |
| `GET` | `/installment-plans/commitments` | `user` | Proyección de compromiso mensual de cuotas pendientes por tarjeta y total. |
| `GET` | `/installment-plans/{id}` | `user` | Detalle del plan y todas sus cuotas generadas. |
| `POST` | `/installment-plans/{id}/cancel` | `user` | Anula únicamente las cuotas no pagadas (`status = cancelled`). |

#### Ejemplo: `POST /api/v1/installment-plans` (cuota en curso 5 de 12)

**Request:**
```json
{
  "card_id": "9f1c2b3a-...",
  "category_id": "4d5e6f70-...",
  "tag_ids": [],
  "concept": "Notebook",
  "purchase_date": "2026-08-10",
  "currency": "ARS",
  "input_mode": "total",
  "total_amount": "1200000.00",
  "installment_amount": null,
  "total_installments": 12,
  "starting_installment": 5,
  "first_statement_year": 2026,
  "first_statement_month": 12,
  "notes": "Cargada ya en curso"
}
```

#### Ejemplo: `POST /api/v1/card-statements/{id}/confirm`

**Request:**
```json
{
  "official_exchange_rate": "1045.5000"
}
```

### 3.8 Cotizaciones (`Exchange Rates`) e Interno

| Método | Ruta | Auth | Descripción |
| --- | --- | --- | --- |
| `GET` | `/exchange-rates/latest` | `user` | Última cotización disponible (por defecto usa la preferencia de `user_settings`; acepta `quote_kind`, `date`). Incluye `is_fallback_date`. |
| `GET` | `/exchange-rates` | `user` | Historial paginado filtrable por `date_from`, `date_to`, `quote_kind`, `source`. |
| `POST` | `/exchange-rates` | **`admin`** | Carga o corrige manualmente una cotización oficial (`source = manual_admin`). |
| `POST` | `/internal/sync-rates` | `X-Cron-Secret` | Ejecuta la sincronización BNA (scraper → fallback API) de forma idempotente. |

### 3.9 Dashboard y estadísticas

| Método | Ruta | Auth | Descripción |
| --- | --- | --- | --- |
| `GET` | `/dashboard/summary` | `user` | KPIs, comparación mes anterior, desglose por categoría, evolución diaria, evolución mensual, últimos gastos y, en el mes en curso, `month_remaining` (`RN-19`; `null` en los demás). Params: `year`, `month`, `view_mode` (`accrual` \| `cash`). |
| `GET` | `/statistics` | `user` | Agregados históricos filtrables por `date_from`, `date_to`, `category_id`, `currency`, `payment_method`, `expense_origin`, `card_id`, `search`, `view_mode`. |

#### Ejemplo: `GET /api/v1/dashboard/summary?year=2026&month=12&view_mode=accrual`

**Response (`200 OK`):**
```json
{
  "period": { "year": 2026, "month": 12, "view_mode": "accrual" },
  "totals": {
    "total_equivalent_ars": "623000.00",
    "ars_only_expenses_ars": "500000.00",
    "usd_capital_usd": "100.00",
    "usd_taxes_ars": "23000.00",
    "usd_equivalent_ars": "123000.00",
    "expense_count": 18
  },
  "previous_period_comparison": {
    "previous_total_equivalent_ars": "580000.00",
    "delta_ars": "43000.00",
    "delta_percentage": "7.41",
    "until_day": null
  },
  "by_category": [],
  "daily_evolution": [],
  "monthly_evolution": [],
  "recent_expenses": []
}
```

`until_day` es el último día que se suma en los dos meses cuando el período pedido es el mes en curso; en ese caso la variación no usa `totals`, que incluye lo cargado para los días que faltan. Es `null` cuando se comparan meses completos.
