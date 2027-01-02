# 07 — Estrategia Integral de Testing

* **Proyecto:** **pag.ar** (`https://pag.ar`)
* **Alcance:** Pirámide completa de pruebas (v1.0 MVP y base para v1.5 / v2.0)
* **Última actualización:** 2 de enero de 2027

> [!IMPORTANT]
> Ninguna etapa ni cambio funcional se considera cerrado sin los tests correspondientes a los niveles afectados. Las pruebas de integración del backend corren **siempre contra PostgreSQL real** — nunca contra SQLite — para validar tipos `NUMERIC`, `TIMESTAMPTZ`, `JSONB`, constraints e índices únicos parciales tal como funcionan en producción.

---

## 1. Pirámide de testing (6 niveles)

| Nivel | Herramientas | Qué debe probar en **pag.ar** |
| --- | --- | --- |
| **1. Unitarios Backend** *(sin DB, milisegundos)* | `Pytest` | • Matriz legal USD (`RN-03`): todos los casos (`local_usd`, `foreign_goods_travel`, `foreign_digital_service`, `foreign_game`, `exempt` × `ars_card`/`own_usd`), `ROUND_HALF_UP`, no doble conteo del 30%, separación capital USD vs. impuestos ARS.<br>• Reglas de cierre de tarjeta (`closing_day` incluido, meses cortos como febrero).<br>• Prorrateo de cuotas (`total` con ajuste en última cuota, `per_installment`, planes ya en curso `5/12`).<br>• Validador CSV y fallback de `ProveedorCotizacion` (scraper BNA → API pública → última hábil, feriados) con HTTP mockeado. |
| **2. Integración Backend + PostgreSQL real** *(nunca SQLite)* | `Pytest` + `httpx` + Postgres test | • **Aislamiento multiusuario:** 2 usuarios (`user_a` vs. `user_b`) validando que ninguno puede leer, editar ni borrar datos del otro en **todos** los endpoints.<br>• **Roles y seguridad:** `POST /exchange-rates` solo `admin`, `/internal/sync-rates` exige `X-Cron-Secret`, cookies `HttpOnly`, CSRF (`403` sin `X-CSRF-Token`), rotación/revocación de `refresh_tokens`, bloqueo real tras 5 intentos fallidos por 15 min en `login_attempts`, `ALLOW_PUBLIC_REGISTRATION=false`.<br>• **Reglas en DB real:** índices únicos parciales tras soft-delete de categorías, bloqueo de edición/borrado en resumen `paid` + `reopen`, confirmación USD recalculando solo `pending_confirmation`, anulación de plan sin tocar cuotas `paid`, atomicidad todo-o-nada del CSV (rollback si falla la fila N), consistencia al centavo entre `/dashboard/summary` (devengado vs. caja) y `/expenses`.<br>• **Migraciones:** `alembic upgrade head` → `downgrade base` → `upgrade head` en base limpia. |
| **3. Contrato API** | OpenAPI diff en CI | • Verifica en cada PR que el cliente TypeScript generado en `frontend/src/services/api/` coincide con el `/openapi.json` actual de FastAPI (falla el CI si quedó desactualizado). |
| **4. Unitarios y Componentes Frontend** | `Vitest` + React Testing Library + MSW | • Formateadores `es-AR` (`\$ 1.234,56`, `DD/MM/YYYY`) y esquemas Zod.<br>• Formulario de gasto USD (preview backend en vivo con un solo pedido al dejar de escribir, toggles de impuestos, capital USD + impuestos ARS separados), selector Devengado/Caja, estados de carga/vacío/error y tabla de errores CSV por fila. |
| **5. End-to-End (E2E)** | `Playwright` | • Flujos reales completos en navegador contra backend + DB:<br>  1. Login, persistencia de sesión (refresh) y logout.<br>  2. Alta, edición y baja de gasto ARS y USD con vista previa.<br>  3. Alta de plan de cuotas en curso (`5/12`), confirmación de resumen USD y bloqueo al marcar `paid`.<br>  4. Dashboard alternando Devengado vs. Caja coincidiendo con listados.<br>  5. Importación CSV (fallo todo-o-nada y carga exitosa). |
| **6. Calidad estática y operativa** | `Ruff`, `ESLint`, `tsc`, CI | • Lint + tipado estricto + regla anti-colores literales en cada PR.<br>• Etapa 7: prueba real de restauración `pg_dump` → `pg_restore`. |

---

## 2. Casos de prueba obligatorios por dominio crítico

### 2.1 Matriz legal USD (`RN-03`) — BNA \$ 1.000,0000, IIBB 2,00%

Cada caso debe probarse como test unitario parametrizado con `Decimal("100.00")`, verificando `base_amount_ars`, cada ítem de `charges`, `charges_ars`, `total_ars` y `real_cashflow`:

1. `local_usd` + `own_usd` → capital `USD 100.00`, impuestos `0.00`, total `100000.00`.
2. `local_usd` + `ars_card` → capital `ARS 100000.00`, impuestos `0.00`, total `100000.00`.
3. `foreign_goods_travel` + `ars_card` → RG 5617 `30000.00`, total `130000.00`.
4. `foreign_goods_travel` + `own_usd` → capital `USD 100.00`, impuestos `0.00`, total `100000.00`.
5. `foreign_digital_service` + `ars_card` → RG 5617 `30000.00` + IVA `21000.00` + IIBB `2000.00`, total `153000.00` (el 21% y el 2% **no** se calculan sobre el 30%).
6. `foreign_digital_service` + `own_usd` → capital `USD 100.00`, impuestos `ARS 23000.00` (`21000.00` + `2000.00`), total equiv. `123000.00`.
7. `exempt` + `ars_card` o `own_usd` → impuestos `0.00`, total `100000.00`.
8. `foreign_game` + `ars_card` o `own_usd` → IVA `21000.00` + IIBB `2000.00`, sin RG 5617, total `123000.00`.
8. Casos borde: redondeo comercial `ROUND_HALF_UP` (ej. `0.005` → `0.01`), override manual de cotización (`is_manual_rate = true`), activación/desactivación selectiva de `enabled_charge_rule_ids` y `AMOUNT_WITH_TAX` para reglas futuras.

### 2.2 Tarjetas, resúmenes y cuotas (`RN-06`)

* Compra realizada el mismo día `closing_day` entra en ese resumen; un día después entra en el siguiente.
* `closing_day = 31` en febrero (año común y bisiesto) ajusta `closing_date` al último día real del mes (`28` o `29`).
* `input_mode = total` con división no exacta (ej. `1000.00 / 3`): cuotas `333.33`, `333.33` y `333.34` (suma exacta `1000.00`).
* `input_mode = per_installment`: `total_amount = round_half_up(installment_amount * total_installments, 2)`.
* Plan en curso (`starting_installment = 5`, `total_installments = 12`): solo se generan cuotas `5/12` a `12/12`, sin registros en meses pasados.
* Confirmar `card_statement` con `official_exchange_rate` recalcula solo `pending_confirmation` en `USD` y deja intactos los gastos `ARS` o ya `confirmed`.
* Marcar resumen `paid` bloquea `POST`, `PUT` y `DELETE` sobre sus gastos (`EXPENSE_STATEMENT_PAID`); `reopen` vuelve a habilitarlos.
* Pagar y reabrir un resumen con USD sin cotización oficial los devuelve a `pending_confirmation`.
* Editar un gasto USD conserva cotización, porcentajes y `status`, salvo los cambios indicados en `RN-03`; pasar de USD con tarjeta a ARS (o al revés) actualiza `status`.
* Confirmar un resumen conserva el cargo de una regla fiscal eliminada o desactivada.
* Eliminar una cuota suelta devuelve `409` (`EXPENSE_PLAN_MANAGED`).
* Dos consumos simultáneos en un período sin resumen comparten un único `card_statement`.
* La importación CSV rechaza números ambiguos (`1.234`) e informa por fila los valores que no se pueden guardar.
* Un CSV exportado se importa sin cambios y, al exportarlo de nuevo, es idéntico (gasto en ARS y USD, con y sin impuestos, tarjeta, etiquetas, notas y reintegro).
* «Te queda este mes» (`RN-19`) no cambia al registrar un recurrente pendiente, y no mezcla datos de otro usuario ni de otro mes.
* `GET /reports/expenses.csv` respeta los mismos filtros que la pantalla `/expenses`, incluidos etiqueta, tipo, liquidación USD y estado.
* En el mes en curso, `previous_period_comparison` suma los mismos días de los dos meses (`until_day`); en los terminados, los meses completos.
* Montos, fechas y textos extremos devuelven `422` (`COMMON_VALIDATION_ERROR`), nunca `500`.
* Anular plan cambia a `cancelled` únicamente las cuotas no pagadas, conservando intactas las cuotas `paid`.

### 2.3 Aislamiento multiusuario y seguridad (`RN-09`)

* Matriz automatizada `user_a` vs. `user_b` en `settings`, `categories`, `tags`, `cards`, `card_statements`, `installment_plans`, `expenses`, `expense_templates` y `charge_rules`: leer, editar o borrar un recurso ajeno debe devolver `404` (`COMMON_NOT_FOUND`) sin filtrar su existencia.
* `POST /api/v1/exchange-rates` con rol `user` devuelve `403` (`AUTH_FORBIDDEN`).
* `POST /api/v1/internal/sync-rates` sin o con `X-Cron-Secret` incorrecto devuelve `401` (`AUTH_INVALID_CRON_SECRET`).
* Peticiones mutadoras sin `X-CSRF-Token` o con `Origin` no permitido devuelven `403` (`AUTH_CSRF_INVALID`).
* 5 intentos fallidos de login bloquean el 6.º intento por 15 minutos (`429`, `AUTH_RATE_LIMITED`), persistido en `login_attempts`.
* El enlace de recuperación sirve una sola vez, vence, no sirve para otra cosa que recuperar y responde igual para un email sin cuenta o si falla el envío.
* Cambiar la contraseña cierra las demás sesiones; cada persona ve y cierra solo las suyas.
* Eliminar la cuenta no deja filas en ninguna tabla y no toca las de otra persona. Un test falla si se agrega una tabla sin `user_id`.
* La descarga de datos no incluye secretos ni datos ajenos.
* Sin proveedor de email, el registro y el resto de la cuenta siguen funcionando.
* Cambiar de IP no evita la espera por cuenta: crece de 30 segundos a 15 minutos, no frena a un dispositivo conocido y responde igual para un email sin cuenta.
* Un backup sin `BACKUP_ENCRYPTION_KEY` válida termina con error y no escribe ningún archivo.
* `refresh_tokens`: tras `/auth/refresh`, el token anterior queda revocado y no puede reutilizarse; tras `/auth/logout`, el refresh token queda revocado y se borran las cookies de sesión. Un access token copiado antes sirve hasta vencer (15 minutos como máximo).
* Reutilizar un `refresh_token` ya renovado cierra la sesión de ese dispositivo, no las de los demás.
* Varias pestañas con el access token vencido renuevan la sesión una sola vez, y guardar tras una pausa larga funciona sin volver a ingresar.
* Con `ALLOW_PUBLIC_REGISTRATION=false`, `POST /api/v1/auth/register` devuelve `403` (`AUTH_REGISTRATION_DISABLED`).

---

## 3. Estructura de archivos de testing

```text
pag-ar/
├── backend/
│   └── tests/
│       ├── conftest.py             # Fixtures Postgres real, rollback/truncate, usuarios user_a/user_b/admin
│       ├── unit/                   # Nivel 1: sin DB (cálculo USD, cierre, cuotas, CSV, ProveedorCotizacion)
│       └── integration/            # Nivel 2: API + PostgreSQL real + Alembic roundtrip
├── frontend/
│   └── src/
│       ├── test/                   # Setup Vitest, Testing Library, handlers MSW
│       ├── utils/*.test.ts         # Formateadores es-AR y utilidades puras
│       └── features/**/*.test.tsx  # Componentes, formularios USD, toggles, estados y errores CSV
└── e2e/
    ├── playwright.config.ts
    └── specs/                      # Nivel 5: flujos E2E y accesibilidad
```

---

## 4. Tests obligatorios por etapa (v1.0)

| Etapa | Niveles exigidos para cerrar la etapa |
| --- | --- |
| **1. Base** | Nivel 6 (`Ruff`, `ESLint`, `tsc`, anti-colores literales) + Nivel 2 básico (`/health`, `/health/database`). |
| **2. Usuarios** | Nivel 2 (migraciones roundtrip, auth/CSRF/rate-limit/refresh/registro cerrado, aislamiento `user_a` vs. `user_b`) + Nivel 3 (OpenAPI diff) + Nivel 5 flujo 1 (login/refresh/logout). |
| **3. Gastos** | Nivel 1 (validaciones básicas) + Nivel 2 (CRUD, soft-delete + unicidad parcial, plantillas, repetir gasto, aislamiento) + Nivel 4 (formateadores `es-AR`, Zod) + Nivel 5 flujo 2 (ARS). |
| **4. Cambio** | Nivel 1 (matriz legal USD completa + `ProveedorCotizacion` con fallback mockeado) + Nivel 2 (`POST /exchange-rates` solo `admin`, cron idempotente, `charge_rules` por usuario) + Nivel 4 (form USD + preview) + Nivel 5 flujo 2 (USD). |
| **5. Cuotas** | Nivel 1 (cierre, meses cortos, prorrateo, `5/12`) + Nivel 2 (confirmación USD, `paid`/reopen, anulación sin tocar pagadas) + Nivel 5 flujo 3. |
| **6. Análisis** | Nivel 1 (validador CSV) + Nivel 2 (consistencia exacta dashboard devengado vs. caja contra `/expenses`, rollback todo-o-nada CSV) + Nivel 4 (toggle Devengado/Caja, tabla errores CSV) + Nivel 5 flujos 4 y 5. |
| **7. Publicación** | Suite completa en verde en CI + Nivel 6 operativo (prueba real de restauración `pg_dump` → `pg_restore` sobre base temporal). |

---

## 5. Criterios anti-flakiness y determinismo

1. **Aislamiento de base de datos:** cada test de integración corre dentro de una transacción con rollback o truncado limpio sobre una base PostgreSQL dedicada a tests (Docker local o servicio Postgres en GitHub Actions).
2. **Tiempo determinístico:** toda lógica que dependa de «hoy», mes actual, vigencia de impuestos, expiración de tokens o bloqueo de login usa reloj inyectable/congelado en `America/Argentina/Buenos_Aires`.
3. **Cero red externa:** scraper BNA y APIs públicas se prueban exclusivamente con respuestas HTTP mockeadas; ningún test hace requests a `bna.com.ar` ni a APIs externas.
4. **Datos de prueba reproducibles:** factories explícitas (sin depender de orden de ejecución entre tests).
5. **Selectores accesibles en Playwright:** priorizar `getByRole`, `getByLabel` y `getByText` sobre selectores CSS frágiles, sin `waitForTimeout` arbitrarios.
6. **Accesibilidad automática:** `e2e/specs/z8-accessibility.spec.ts` revisa con `@axe-core/playwright` todas las pantallas y sus pestañas (WCAG 2.1 A y AA), en celular y escritorio, con tema claro y oscuro. Una pantalla nueva se agrega a su lista. Estos controles no reemplazan una prueba manual con teclado y lector de pantalla.
