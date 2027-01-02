# 01 — Análisis Funcional

* **Proyecto:** **pag.ar**
* **Versión objetivo de este análisis:** v1.0 (MVP), con las novedades de cuenta de la v1.5. El resto de la v1.5 está en los documentos [09](09-v15-presupuestos-ingresos.md) a [12](12-v15-reintegros-confirmacion-mixta-pwa.md)
* **Última actualización:** 2 de enero de 2027

> [!NOTE]
> Las reglas de cálculo exactas, estados, transiciones y restricciones de integridad se detallan en [02-reglas-de-negocio.md](02-reglas-de-negocio.md). Este documento describe **qué** hace el sistema y **para quién**.

---

## 1. Objetivos y alcance

**pag.ar** permite a cada usuario registrado:

1. Registrar gastos cotidianos y consumos con tarjeta en **ARS** y **USD**.
2. Conocer con exactitud cuánto representa cada gasto en USD según su **origen legal** (local, bienes/viajes en el exterior, servicio digital del exterior o exento) y su **forma de liquidación** (dólar tarjeta en pesos o dólares propios).
3. Conservar el historial real mediante un *snapshot* de la cotización base del Banco Nación (BNA) y los impuestos aplicados.
4. Controlar sus **tarjetas de crédito**, **resúmenes mensuales** y **planes de cuotas** (incluyendo compras ya iniciadas), viendo tanto el gasto **devengado** como el flujo de **caja**.
5. Analizar sus consumos mes a mes con filtros consistentes y sin acceder jamás a datos de terceros.

---

## 2. Actores y roles

| Actor / Rol | Descripción | Permisos principales en v1.0 |
| --- | --- | --- |
| **`user`** | Usuario estándar con cuenta propia. | Gestiona exclusivamente sus propios ajustes, categorías, etiquetas, plantillas, gastos, tarjetas, resúmenes, planes de cuotas y reglas fiscales (`charge_rules`). Consulta cotizaciones BNA. Puede ingresar una cotización manual **únicamente dentro de sus propios gastos**. |
| **`admin`** | Administrador de la plataforma (creado inicialmente por CLI). | Todos los permisos de `user`, más la capacidad de **cargar o corregir manualmente cotizaciones oficiales del BNA** (`POST /api/v1/exchange-rates`). |
| **`system/cron`** | Proceso automatizado desacoplado. | Sincroniza periódicamente cotizaciones BNA (`python -m app.jobs.sync_rates` o `POST /api/v1/internal/sync-rates`) y registra los gastos recurrentes automáticos (`python -m app.jobs.process_recurring` o `POST /api/v1/internal/process-recurring`). Por HTTP se autentica con el secreto `X-Cron-Secret`. |

---

## 3. Requisitos funcionales (v1.0 MVP)

### RF-01 — Autenticación, cuenta y ajustes

* **RF-01.1 Inicio y cierre de sesión:** Login con email y contraseña (verificación Argon2), emisión de cookies `HttpOnly` (access + refresh) y logout que revoca el refresh token activo en base de datos.
* **RF-01.2 Renovación de sesión:** Endpoint de refresh que rota el token de sesión sin pedir credenciales nuevamente mientras no haya expirado ni sido revocado.
* **RF-01.3 Registro controlado:** El registro público (`POST /api/v1/auth/register`) está gobernado por la variable de entorno `ALLOW_PUBLIC_REGISTRATION` (inicia en `false` para uso personal). Si está en `false`, cualquier intento responde con error de registro deshabilitado.
* **RF-01.4 Creación inicial del administrador:** El primer usuario `admin` se crea mediante el script CLI `python -m app.jobs.create_admin` (usando variables de entorno o ingreso interactivo en consola). No se expone ningún endpoint público para crear administradores.
* **RF-01.5 Datos iniciales al crear usuario:** Al crearse cualquier usuario (`create_admin` o futuro registro), el sistema genera automáticamente:
  * su registro en `user_settings` (moneda por defecto `ARS`, cotización por defecto BNA Billete Venta, provincia configurable, tema visual y vista de dashboard);
  * un set de **categorías base editables** (ver `RF-04`);
  * su copia personal de **`charge_rules`** basada en la plantilla legal argentina y la provincia seleccionada (RG 5617 30%, IVA Servicios Digitales 21% e IIBB Digital provincial).
* **RF-01.6 Ajustes de usuario:** Pantalla para editar nombre, provincia, moneda por defecto, preferencia de cotización (`quote_kind`: billete/divisa y `rate_side`: compra/venta), tema (claro/oscuro) y vista predeterminada del dashboard (devengado/caja).
* **RF-01.7 Contraseña:** se cambia desde Ajustes con la contraseña actual, o se recupera con un enlace enviado por email.
* **RF-01.8 Verificación de email:** al registrarse se envía un enlace. Sin verificar se puede usar toda la app; un aviso lo recuerda y permite reenviarlo.
* **RF-01.9 Sesiones:** la persona ve sus sesiones abiertas y cierra una o todas las demás.
* **RF-01.10 Mis datos:** descarga todo lo que cargó en un archivo JSON, o elimina su cuenta y sus datos en el momento, con su contraseña.
* **RF-01.11 Términos y privacidad:** `/terms` y `/privacy` son públicas y el registro las enlaza. Describen lo que la app guarda de verdad: **si cambia qué datos se guardan, quién los recibe o cuánto duran, se actualizan en el mismo cambio**. Mientras falten los datos de quien responde por el servicio (`VITE_LEGAL_*`), muestran «Borrador» y nada las enlaza.
* **Envío de emails:** funciona con cualquier proveedor que ofrezca SMTP. Mientras no se configure (`SMTP_HOST` y `EMAIL_FROM`), la app oculta la recuperación y la verificación; el resto funciona igual.

### RF-02 — Dashboard

* **RF-02.1 Selector global Devengado vs. Caja:** Permite alternar cómo se imputan los consumos de tarjeta en el dashboard (por mes de compra/cuota vs. por mes de vencimiento/pago del resumen).
* **RF-02.2 Selector de período:** Navegación por mes y año (por defecto el mes actual en `America/Argentina/Buenos_Aires`).
* **RF-02.3 Indicadores principales (KPIs):**
  * Total del mes equivalente en ARS.
  * Total en ARS puro (gastos en pesos + impuestos en ARS).
  * Total en USD (capital en USD mostrado **por separado** de los impuestos en ARS que genera, acompañado del total equivalente unificado en ARS).
  * Cantidad de movimientos del período.
  * Variación porcentual y absoluta respecto del mes anterior. Mientras el mes está en curso, se comparan los mismos días de los dos meses (ej. del 1 al 15).
* **RF-02.4 Visualizaciones:**
  * Desglose por categoría (gráfico + tabla/leyenda con tokens de color).
  * Evolución diaria dentro del mes seleccionado.
  * Evolución mensual comparativa (últimos meses).
* **RF-02.5 Gastos recientes:** Lista compacta de los últimos movimientos registrados con acceso rápido a edición o detalle.
* **RF-02.6 Consistencia exacta:** Todos los totales, gráficos y contadores excluyen registros `cancelled` y con `deleted_at IS NOT NULL`, y deben coincidir con los listados filtrados.

### RF-03 — Gastos

* **RF-03.1 Alta y edición de gastos simples:** Permite registrar y editar gastos en `ARS` o `USD` con: concepto, importe, moneda, medio de pago (`cash`, `debit`, `transfer_wallet`, `credit_card`), fecha de gasto, categoría, etiquetas (0 o más), tarjeta (si aplica `credit_card`), notas y, para USD, origen legal (`expense_origin`), liquidación (`usd_settlement`), cotización (sugerida o manual con marca `is_manual_rate`) y cargos aplicables.
* **RF-03.2 Vista previa 100% backend:** Antes de confirmar el alta o edición, el frontend consulta `POST /api/v1/expenses/preview` para mostrar la cotización base aplicada, cada impuesto calculado y los totales separados (capital USD, impuestos ARS y total equivalente ARS).
* **RF-03.3 Baja lógica:** Eliminar un gasto marca `deleted_at` sin borrar físicamente la fila. No se permite editar ni borrar un gasto perteneciente a un resumen en estado `paid` salvo que se reabra previamente el resumen. El aviso de eliminación ofrece «Deshacer» durante 10 segundos (`RN-08`).
* **RF-03.4 Listado, búsqueda y filtros:** Paginación en servidor, búsqueda por concepto y filtros combinables por rango de fechas, mes/año, categoría, etiqueta, moneda, medio de pago, origen USD, tarjeta, estado y modo temporal (devengado/caja).
* **RF-03.5 Carga rápida mediante plantillas (`expense_templates`):** El usuario puede guardar gastos frecuentes como plantillas reutilizables (ej. suscripción mensual, alquiler, expensas). Al seleccionar una plantilla, se precarga el formulario de alta para revisar y confirmar. Las plantillas se crean y editan en ARS o USD, con cualquier medio de pago. El monto, la tarjeta y la categoría son opcionales.
* **RF-03.6 Repetir gasto:** Desde cualquier gasto existente, la acción «Repetir» crea un nuevo gasto clonando los datos base con la **fecha de hoy** (`America/Argentina/Buenos_Aires`) y la cotización BNA vigente (si el gasto es en USD y no se fuerza un valor manual).
* **Reintegros y descuentos diferidos** (`entry_type = refund`, `parent_expense_id`): se agregaron en la v1.5 (`RF-18`, [documento 12](12-v15-reintegros-confirmacion-mixta-pwa.md)).

### RF-04 — Categorías y etiquetas

* **RF-04.1 Categorías:** CRUD completo con `name`, `color_token` (referencia a token CSS, nunca hexadecimal) e `icon`. Al crearse un usuario se siembra un conjunto inicial editable de referencia (por ejemplo: *Alimentación*, *Transporte*, *Servicios*, *Suscripciones*, *Salud*, *Hogar*, *Entretenimiento*, *Indumentaria*, *Educación* y *Otros*).
* **RF-04.2 Soft-delete de categorías:** Al eliminar una categoría se marca `deleted_at`. Los gastos históricos conservan la referencia y siguen mostrándose correctamente, pero la categoría deja de aparecer en selectores de nuevos gastos y su nombre queda libre para volver a crearse.
* **RF-04.3 Etiquetas (`tags`):** CRUD completo con `name`, `color_token` e `icon` (opcional). Relación N:M con gastos mediante `expense_tags` y borrado lógico con la misma política de unicidad parcial.

### RF-05 — Tarjetas, resúmenes y planes de cuotas

* **RF-05.1 Tarjetas (`cards`):** CRUD de tarjetas de crédito con `name`, `closing_day` (1–31) y `due_day` (1–31), más baja lógica.
* **RF-05.2 Resúmenes mensuales (`card_statements`):**
  * Se crean automáticamente al cargar consumos o planes de cuotas según la regla de cierre.
  * Muestran el período identificado por **mes de cierre** (`statement_year`, `statement_month`), `closing_date`, `due_date`, estado (`open`, `closed`, `paid`), totales ARS/USD y `official_exchange_rate`.
  * **Confirmación de resumen USD:** al cargar `official_exchange_rate` del resumen real del banco, el sistema recalcula todos los gastos USD en estado `pending_confirmation` de ese resumen, actualiza su snapshot de impuestos y los pasa a `confirmed`.
  * **Cierre y pago / reapertura:** el usuario puede marcar un resumen como `paid` (bloqueando cambios sobre sus gastos) y reabrirlo explícitamente (`reopen`) si necesita corregir un error.
* **RF-05.3 Planes de cuotas (`installment_plans`):**
  * Permite cargar una compra indicando tarjeta, concepto, categoría, etiquetas, fecha de compra, moneda (`ARS` o `USD`), cantidad total de cuotas (`total_installments`), primer resumen y, para USD, origen legal y liquidación.
  * Permite ingresar el importe de dos modos: **monto total original** (`total`) o **valor de cada cuota** (`per_installment`); el backend calcula el otro valor y absorbe cualquier diferencia de redondeo en la última cuota.
  * **Cuotas ya en curso (`starting_installment`):** permite registrar compras iniciadas antes de usar la app (ej. ingresar `starting_installment = 5` y `total_installments = 12`). Solo se generan cuotas `5/12` a `12/12`, respetando la numeración real sin ensuciar meses pasados.
  * **Anulación de plan:** marca como `cancelled` exclusivamente las cuotas pendientes, sin tocar jamás las cuotas ya marcadas como `paid`.
* **RF-05.4 Pantalla dedicada de cuotas:** Muestra planes activos, cuota actual sobre total (ej. `5/12`), saldo pendiente por moneda y proyección del compromiso de los próximos meses por tarjeta y consolidado.
* **Fuera de v1.0:**
  * Edición de monto o cantidad de cuotas sobre un plan ya activo (en v1.0 se anula el plan y se crea uno nuevo si hace falta).
  * Confirmación mixta gasto por gasto dentro de un mismo resumen: se agregó en la v1.5 (`RF-19`, [documento 12](12-v15-reintegros-confirmacion-mixta-pwa.md)).

### RF-06 — Cambio e impuestos

* **RF-06.1 Panel de cotizaciones BNA:** Muestra la última cotización disponible de compra y venta, diferenciando `billete` y `divisa`, junto con el origen del dato (`source`) y la fecha de la pizarra (`rate_date`). Si corresponde a un día hábil anterior (feriado o fin de semana), la UI lo advierte explícitamente mostrando su fecha.
* **RF-06.2 Historial de cotizaciones:** Tabla paginada y gráfico de evolución histórica filtrable por rango de fechas y tipo (`billete` / `divisa`).
* **RF-06.3 Corrección manual oficial (solo `admin`):** Permite al administrador cargar o corregir una cotización oficial del BNA indicando origen manual, fecha, tipo y valores de compra/venta.
* **RF-06.4 Reglas fiscales (`charge_rules`):** Pantalla donde cada usuario puede consultar, editar (porcentaje, vigencia, base de cálculo, estado activo), crear (ej. Impuesto de Sellos provincial) o desactivar sus propias reglas fiscales sin afectar a otros usuarios.

### RF-07 — Estadísticas e historial

* **RF-07.1 Historial filtrable:** Vista de evolución histórica con filtros por fecha, mes, año, categoría, moneda, medio de pago, origen USD, tarjeta y concepto.
* **RF-07.2 Comparaciones mensuales:** Totales por período, variación mensual absoluta y porcentual, y distribución por categoría/moneda/origen fiscal.
* **RF-07.3 Alternancia Devengado vs. Caja:** Coherente con el dashboard.

### RF-08 — Importación CSV (Etapa 6)

* **RF-08.1 Plantilla propia descargable:** El usuario descarga desde la app una plantilla CSV en español y con formato argentino (`;`, `DD/MM/AAAA` y coma decimal).
* **RF-08.2 Alcance acotado:** Permite importar **gastos simples** en `ARS` y `USD` (no planes de cuotas ni resúmenes históricos complejos).
* **RF-08.3 Validación todo-o-nada:** El backend valida estructura, tipos, referencias (categorías, etiquetas, tarjetas) y reglas de negocio en **todo el archivo** antes de escribir en base de datos. Si existe al menos un error, no se importa ninguna fila y se devuelve el detalle exacto por número de fila y columna.
* **RF-08.4 Ida y vuelta:** lo que exporta «Exportar CSV» (RF-16) se puede volver a importar sin modificarlo.

### RF-09 — Home público (`/`)

* **RF-09.1 Landing visual premium:** Página pública en `/` con estética oscura e identidad propia («el ticket», definida en `DESIGN.md`) que presenta el valor de **pag.ar** (ARS/USD conforme a la ley argentina, tarjetas/cuotas y devengado vs. caja) con animaciones fluidas mediante **GSAP (+ ScrollTrigger)** cargadas con *lazy-load*.
* **RF-09.2 CTAs según sesión y configuración:** Muestra «Iniciar sesión» siempre; muestra «Crear cuenta» únicamente si `GET /api/v1/auth/config` indica `public_registration_enabled = true`; si el usuario ya tiene sesión activa, muestra «Ir al Dashboard» sin forzar redirección automática.
* **RF-09.3 Entrega progresiva:** En **Etapa 1** se deja `/` conectado con estructura base y verificación contra `/health`. En **Etapa 7** (antes de publicar, con datos y vistas reales de la app) se construye la versión visual premium completa con GSAP (+ ScrollTrigger).
* **RF-09.4 Ayuda pública (`/help`):** manual de usuario y preguntas frecuentes, con buscador, sin iniciar sesión. Describe lo que la app hace de verdad: **si cambia una pantalla, el nombre de un botón o una regla, se actualiza en el mismo cambio**.

---

## 4. Comparativa de alcance por versión

| Área | v1.0 (MVP) | v1.5 | v2.0 |
| --- | --- | --- | --- |
| **Cuenta** | Login, logout, refresh, ajustes, seed admin CLI, registro por flag | Cuenta: recuperación de contraseña, verificación de email, sesiones, descarga de datos y baja | Autenticación Bearer/refresh para app móvil |
| **Dashboard** | KPIs ARS/USD separados + equiv., comparación mensual, categorías, evolución diaria/mensual, recientes, devengado vs. caja | Personalización de widgets | Resumen inteligente |
| **Gastos** | CRUD, baja lógica, notas, etiquetas, búsqueda, vista previa backend, plantillas, repetir gasto | Recurrentes automáticos, adjuntos (R2), reintegros | Lectura de tickets (OCR) |
| **Tarjetas y cuotas** | Tarjetas, resúmenes, confirmación USD, planes nuevos y en curso, anulación pendientes | Recordatorios de pago, confirmación mixta gasto por gasto | Proyección avanzada de límites |
| **Cambio e impuestos** | Panel BNA billete/divisa compra/venta, cron con fallback, corrección manual admin, `charge_rules` por usuario | Alertas de variación | Histórico comparado con inflación |
| **Estadísticas** | Historial, filtros completos, variación mensual | Promedio diario, top categorías, interanual, detección de aumentos | Ajuste por IPC (nominal vs. real) |
| **Presupuestos y finanzas** | — | Presupuestos, alertas, ingresos, balance, ahorros, suscripciones | Objetivos, deudas, patrimonio |
| **Vencimientos** | — | Calendario y recordatorios | Notificaciones push |
| **Reportes e importación** | Importación CSV (plantilla propia, todo-o-nada) | Exportación CSV, Excel, PDF e informe mensual | Informes automatizados |
| **Asistente** | — | — | Categorías de mayor gasto, anomalías, sugerencias de ahorro |
| **Experiencia** | Home visual premium con GSAP (lazy-load solo en `/`), responsive, tokens claro/oscuro (`motion` en app interna), `es-AR` | PWA instalable | App móvil nativa (React Native + Expo) |

---

## 5. Criterios de aceptación por etapa (v1.0)

| Etapa | Condición verificable de «Listo» |
| --- | --- |
| **1. Base** | Monorepo levantable con Docker Compose en local y desplegable en Vercel; `GET /api/v1/health` y `GET /api/v1/health/database` responden `200` consumidos desde el frontend. CI ejecuta lint, tests y build. |
| **2. Usuarios** | Admin creado por CLI; login/refresh/logout operativos con cookies `HttpOnly`, CSRF y bloqueo tras 5 intentos fallidos; tests automatizados confirman aislamiento total entre dos usuarios distintos. |
| **3. Gastos** | Alta, edición, baja lógica, búsqueda, filtros, categorías (con soft-delete), etiquetas, plantillas y repetir gasto funcionando con persistencia en PostgreSQL. |
| **4. Cambio** | `ProveedorCotizacion` con fallback operativo vía cron idempotente; solo `admin` edita cotización oficial; todos los ejemplos de la matriz legal USD pasan en Pytest usando `Decimal` y `ROUND_HALF_UP`. |
| **5. Cuotas** | Tarjetas, resúmenes y planes nuevos y en curso (`starting_installment`) funcionando; suma de cuotas exacta al total; confirmación USD actualiza `pending_confirmation` → `confirmed`; resumen `paid` bloquea cambios; anulación no toca pagadas. |
| **6. Análisis** | Dashboard (devengado vs. caja), gráficos y estadísticas coinciden al centavo con los listados y filtros; importación CSV descarga plantilla y valida todo-o-nada. |
| **7. Publicación** | Home `/` visual premium con GSAP (+ ScrollTrigger, lazy-load) terminado; producción operativa en `pag.ar` (\$0/mes transitorio), backup semanal en GitHub Actions con al menos una restauración probada y monitoreo Sentry activo. |
