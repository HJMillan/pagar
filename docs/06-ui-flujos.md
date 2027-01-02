# 06 — UI, Pantallas y Flujos Críticos

* **Proyecto:** **pag.ar**
* **Idioma y formato:** Español (Argentina) — `\$ 1.234,56` y `DD/MM/YYYY`
* **Última actualización:** 2 de enero de 2027

---

## 1. Sitemap y rutas del frontend

| Ruta | Acceso | Propósito |
| --- | --- | --- |
| `/` | Pública | Home comercial visual premium de **pag.ar** (CTAs según sesión y registro público). |
| `/login` | Pública | Inicio de sesión (con mensaje claro ante bloqueo por rate-limit). |
| `/forgot-password` | Pública | Pide el enlace para recuperar la contraseña. Se ofrece en `/login` solo si hay envío de emails. |
| `/reset-password`, `/verify-email` | Pública | Destino de los enlaces enviados por email. |
| `/terms`, `/privacy` | Pública | Términos y política de privacidad. Se enlazan desde `/` y `/register` cuando están completas. |
| `/help` | Pública | Manual de usuario y preguntas frecuentes, con buscador. |
| `/register` | Condicional | Solo accesible si `ALLOW_PUBLIC_REGISTRATION=true`. |
| `/dashboard` | Autenticado | Resumen general mensual, KPIs ARS/USD, gráficos y selector **Devengado vs. Caja**. |
| `/expenses` | Autenticado | Listado paginado, búsqueda, filtros, alta/edición, plantillas, repetir gasto e importación CSV. |
| `/cards` | Autenticado | Tarjetas de crédito, resúmenes mensuales (`card_statements`), confirmación USD, planes de cuotas y compromiso futuro. |
| `/budgets` | Autenticado | Presupuestos mensuales en ARS, general y por categoría, con alertas. |
| `/incomes` | Autenticado | Ingresos en ARS y USD y balance mensual. |
| `/due-dates` | Autenticado | Calendario de vencimientos, gastos recurrentes, suscripciones y recordatorios. |
| `/exchange-rates` | Autenticado | Panel BNA billete/divisa compra/venta, historial, gráfico y corrección manual (solo `admin`). |
| `/statistics` | Autenticado | Análisis histórico, comparaciones, filtros combinables y descarga de CSV, Excel y PDF. |
| `/settings` | Autenticado | Perfil, preferencias BNA/moneda/provincia/tema, categorías, etiquetas, reglas fiscales (`charge_rules`) y cuenta. |

*(Toda ruta autenticada redirige a `/login` si la sesión expira y el servidor rechaza el refresh. Si el servidor no responde, la pantalla ofrece «Reintentar» sin cerrar la sesión.)*

---

## 2. Descripción funcional por pantalla

### 2.0 Home público (`/`)
* **Objetivo y propuesta de valor:** página comercial muy visual y fluida que vende **pag.ar**, destacando registro ARS/USD conforme a la ley argentina, cotización BNA histórica, tarjetas/resúmenes/cuotas y vista Devengado vs. Caja.
* **Estética:** oscura e identidad propia, **«el ticket»** (definida en `DESIGN.md`), construida íntegramente con tokens CSS (cero colores literales).
* **CTAs condicionales:**
  * Sin sesión activa: botón principal **«Iniciar sesión»** (y **«Crear cuenta»** únicamente si `GET /api/v1/auth/config` devuelve `public_registration_enabled = true`).
  * Con sesión activa: muestra **«Ir al Dashboard»** sin redirigir automáticamente.
* **Entrega progresiva:** en Etapa 1 se deja `/` conectado con estructura base y verificación contra `/health`; en **Etapa 7** (ya con datos y vistas reales de la app) se construye la landing visual premium completa con **GSAP (+ ScrollTrigger)** cargada con *lazy-load*.

### 2.1 Dashboard (`/dashboard`)
* **Controles globales en cabecera:** selector de mes/año y toggle **Devengado / Caja**. Arranca en la vista elegida en Ajustes y pide los datos una sola vez, cuando ya la conoce (igual en Estadísticas, Presupuestos e Ingresos).
* **Vista activa explicada:** bajo el título se dice en una frase qué muestra la vista elegida (igual en Estadísticas, Presupuestos e Ingresos).
* **«Te queda este mes»:** primera tarjeta, solo en el mes en curso. Muestra el resultado y las cuatro líneas que lo forman (`RN-19`). Sin ingresos cargados, en lugar del resultado invita a cargarlos; en una cuenta sin datos no aparece.
* **Tarjetas KPI:**
  * «Total del mes»: total equivalente en ARS + variación vs. mes anterior. En el mes en curso compara los mismos días y los indica: «(del 1 al 15)».
  * «Gastos en pesos»: los hechos directamente en ARS.
  * «Gastos en dólares»: muestra el **capital USD** y, aparte, el equivalente total en ARS y cuánto de eso son **impuestos ARS**.
  * Cantidad de gastos del período.
* **Gráficos (Recharts con tokens de color):** distribución por categoría, evolución diaria del mes y evolución mensual comparativa.
* **Bloque de recientes:** últimos movimientos con badge de estado (`pending_confirmation`, `scheduled`, `paid`, etc.). Cada uno se abre en `/expenses` para editarlo; una cuota, que no se puede editar, se muestra filtrada en el listado. «Ver todos» abre el listado en el mismo mes y vista.
* **Estados:** skeleton de carga, estado vacío con CTA «Registrar mi primer gasto» y manejo de error con reintento.

### 2.2 Gastos (`/expenses`)
* **Barra de acciones:** «Nuevo gasto» y el menú «Más acciones» (Plantillas, Importar CSV y Exportar CSV), que se maneja también con el teclado. El buscador por concepto está en el listado.
* **Panel de filtros:** rango de fechas o mes/año, categoría, etiqueta, moneda, medio de pago, origen USD, liquidación USD, tarjeta, estado y modo Devengado/Caja. Etiqueta, tarjeta, estado, tipo, moneda, origen y liquidación USD se abren con el botón «Filtros», que indica cuántos hay activos.
* **Período inicial:** abre en el mes actual y en Devengado, para que las cuotas futuras no aparezcan primero. Si no hay resultados, ofrece «Buscar en todas las fechas».
* **Filtros recordados:** se conservan al ir a otra pantalla y volver; se olvidan al recargar o cerrar sesión. «Exportar CSV» usa los mismos.
* **En el celular:** la búsqueda queda siempre visible y todos los demás filtros se abren con «Filtros».
* **Tabla / lista responsive:** concepto, fecha, categoría (icono + badge con `color_token`), medio de pago, monto original, impuestos ARS (si aplica), total equiv. ARS, estado y menú de acciones (editar, repetir, eliminar). Las cuotas de un plan solo se pueden repetir.
* **Acceso rápido en el celular:** la barra inferior tiene «Nuevo» en todas las pantallas. Abre `/expenses?new=1`, que muestra el formulario vacío con el foco en el monto.
* **Formulario de gasto (modal o panel lateral):**
  * A la vista quedan **monto, concepto, categoría y medio de pago** (más la tarjeta, si se paga con una). Moneda, fecha, datos de USD, tipo de movimiento, etiquetas y notas están en **«Más opciones»**, que se abre sola cuando alguno de esos datos ya tiene valor o tiene un error.
  * Si se selecciona **`USD`**, despliega: `expense_origin`, `usd_settlement`, cotización BNA sugerida (con fecha y aviso si es de día hábil anterior), opción de sobrescribir cotización manualmente y **lista de impuestos sugeridos activables/desactivables**.
  * Muestra en vivo la **vista previa calculada por el backend** (`POST /api/v1/expenses/preview`), desglosando capital USD, cada impuesto en ARS y total equivalente en ARS. No hay que pulsar nada: se pide medio segundo después de dejar de escribir, para no pasar el límite de pedidos.
  * Al escribir un concepto ya usado, completa **categoría, medio de pago y tarjeta** con los del último gasto igual y lo avisa. No toca lo que la persona ya eligió, ni se aplica al editar, repetir o usar una plantilla.
  * Al elegir una tarjeta, dice **en qué resumen entra** la compra, cuándo cierra y cuándo vence. Si ese resumen ya está pagado, avisa que hay que reabrirlo.
  * En un reintegro, el **gasto original** se elige con un buscador por concepto (desde 2 letras, 5 resultados con fecha y monto). Si ese gasto se eliminó, se avisa y se puede quitar el vínculo.
* **Gestión de plantillas:** drawer o modal para elegir, crear, editar o borrar plantillas de carga rápida.
* **Modal de importación CSV:** formato esperado, aviso de que importar suma gastos nuevos, enlace para descargar la plantilla oficial, selector de archivo y tabla de errores detallados por fila/columna si falla la validación todo-o-nada.

### 2.3 Tarjetas, resúmenes y cuotas (`/cards`)
Organizada en tres pestañas claras:
1. **Tarjetas:** CRUD de tarjetas (`name`, `closing_day`, `due_day`, `color_token`).
2. **Resúmenes:** lista por tarjeta y mes de cierre (mostrando siempre `due_date`), estado (`open`, `closed`, `paid`), totales ARS/USD, botón **«Confirmar cotización USD»** (si hay consumos `pending_confirmation`), **«Marcar pagado»** y **«Reabrir»**. Primero van los que faltan pagar, por vencimiento más cercano; después los pagados, del más reciente al más antiguo.
3. **Cuotas y compromisos:** botón «Nueva compra en cuotas» (soportando modo `total` vs. `per_installment` y **`starting_installment`** para planes ya en curso), tabla de planes activos (`5/12`, saldo pendiente, botón «Anular pendientes») y gráfico/tabla de compromiso de los próximos meses por tarjeta y consolidado.

### 2.4 Cambio (`/exchange-rates`)
* **Tarjetas actuales:** BNA **Billete** (Compra / Venta) y **Divisa** (Compra / Venta), indicando origen (`source`) y `rate_date` (con insignia de aviso si corresponde a un día hábil anterior).
* **Histórico:** gráfico de evolución y tabla paginada filtrable por rango de fechas, tipo y fuente.
* **Acción solo `admin`:** botón «Cargar / corregir cotización oficial» que consume `POST /api/v1/exchange-rates`.

### 2.5 Estadísticas (`/statistics`)
* Filtros equivalentes al historial (fecha, mes, año, categoría, moneda, medio de pago, origen USD, tarjeta, concepto, Devengado/Caja).
* Comparativa mensual con variación absoluta y porcentual, desglose por categoría y por origen fiscal USD.
* Promedio diario, comparación interanual y aumentos inusuales por categoría (`RF-15`).
* **Informes y exportación:** informe mensual en Excel o PDF, y los gastos filtrados en CSV.

### 2.6 Ajustes (`/settings`)
Secciones ordenadas por pestañas:
1. **Preferencias y perfil:** nombre, moneda por defecto, preferencia BNA (`billete`/`divisa` y `buy`/`sell`), provincia (selector de 24 jurisdicciones), tema (`light` / `dark` / `system`) y vista predeterminada del dashboard (`accrual` / `cash`). Cambiar la provincia **no modifica** las reglas fiscales: la pantalla lo aclara al elegir otra y, al guardar, ofrece ir a **Reglas fiscales**.
2. **Categorías:** CRUD con selector de `color_token` e icono (advierte que borrar solo oculta en futuros gastos).
3. **Etiquetas:** CRUD con selector de `color_token` e icono opcional.
4. **Reglas fiscales (`charge_rules`):** tabla editable de reglas propias (RG 5617, IVA Digital, IIBB Digital y reglas personalizadas como Sellos), con porcentaje, base de cálculo, origen/liquidación, vigencias y switch de activación.
5. **Cuenta:** cambiar la contraseña, ver y cerrar sesiones, descargar los datos en JSON y eliminar la cuenta (pide la contraseña y una confirmación). Si hay envío de emails y el email no está verificado, muestra el mismo aviso que el Dashboard, con un botón para enviar el enlace.

### 2.7 Ingresos (`/incomes`)
* Selector de mes y vista Devengado / Caja, que cambia los gastos con los que se compara.
* **Tarjetas:** ingresos del mes, gastos del mes, balance neto y tasa de ahorro. Sin ingresos, la tasa invita a cargarlos.
* **Formulario:** concepto, tipo (sueldo, freelance, inversiones, alquiler, regalo u otros), fecha, moneda, monto y notas. En USD se elige la cotización (billete o divisa, compra o venta, o una manual) y «Calcular vista previa» muestra el total en pesos, sin impuestos.
* **Listado** con búsqueda por concepto y filtro de moneda. Eliminar pide confirmación y no se puede deshacer.

### 2.8 Presupuestos (`/budgets`)
* Selector de mes y vista Devengado / Caja.
* **Presupuesto general** (todos los gastos) y **por categoría**: límite en ARS, porcentaje de alerta (80 % por defecto) y notas. Cada uno muestra gastado, disponible, barra de progreso y estado (`En regla`, `Alerta`, `Excedido`).
* **«Copiar mes anterior»** trae los presupuestos que falten, sin pisar los que ya existen.

### 2.9 Vencimientos (`/due-dates`)
Arriba, cuatro contadores: vencidos, vencen hoy, próximos en alerta y recurrentes activos. Tres pestañas:
1. **Calendario:** vista mensual y agenda con recurrentes, suscripciones, cierres y vencimientos de tarjeta y recordatorios. Se filtra por tipo y, al tocar un día, por fecha. Desde cada fila se registra u omite un recurrente, o se completa un recordatorio.
2. **Recurrentes y suscripciones:** reglas con importe, frecuencia, próximo vencimiento, fin opcional, días de aviso y «Cargar automáticamente en cada vencimiento». «Registrar» permite ajustar importe, fecha y cotización antes de crear el gasto. Avisa si cambió el precio (`RF-12.6`).
3. **Recordatorios:** vencimientos puntuales, con importe opcional. Se completan y se reabren.

### 2.10 Ayuda (`/help`)
* Pública, con enlaces desde el Home, el inicio de sesión y el menú de la app. Contiene el **manual de usuario** y las **preguntas frecuentes**, en `frontend/src/features/help/`.
* **Buscador** sobre títulos, textos y preguntas, sin distinguir acentos ni mayúsculas. Cada sección y cada tema tienen su propio enlace (`/help#cuotas`).
* Las capturas usan datos inventados y solo aparecen donde el texto no alcanza.

---

## 3. Flujos críticos

### 3.1 Alta de gasto en USD con vista previa 100% backend

```mermaid
sequenceDiagram
    actor U as Usuario
    participant FE as React (pag.ar)
    participant API as FastAPI (/api/v1)
    participant DB as PostgreSQL

    U->>FE: Completa USD 100, origen y liquidacion
    FE->>API: POST /expenses/preview
    API->>DB: Lee exchange_rates y charge_rules del usuario
    DB-->>API: Cotizacion base + reglas vigentes
    API-->>FE: Capital USD, impuestos ARS y total equiv. ARS
    FE-->>U: Muestra desglose (permite tildar/destildar cargos)
    U->>FE: Ajusta cargo o cotizacion manual y confirma
    FE->>API: POST /expenses (con enabled_charge_rule_ids)
    API->>DB: Persiste expense + expense_charges (snapshot)
    API-->>FE: 201 Created
    FE-->>U: Actualiza lista e invalida queries de dashboard
```

### 3.2 Carga de plan de cuotas en curso y confirmación de resumen USD

```mermaid
flowchart TD
    A["Usuario elige Nueva compra en cuotas"] --> B["Ingresa tarjeta, total o cuota, N cuotas y starting_installment"]
    B --> C["Backend crea installment_plan"]
    C --> D["Crea card_statements faltantes y cuotas starting..N en expenses"]
    D --> E{"Moneda = USD?"}
    E -->|"No (ARS)"| F["Cuotas quedan confirmed / scheduled"]
    E -->|"Si (USD)"| G["Cuotas nacen pending_confirmation con BNA estimado"]
    G --> H["Usuario recibe resumen real del banco"]
    H --> I["Ejecuta Confirmar cotizacion USD en card_statement"]
    I --> J["Backend recalcula snapshot y pasa gastos USD a confirmed"]
    F --> K["Usuario marca resumen como paid (bloquea edicion)"]
    J --> K
```

### 3.3 Carga rápida (Plantillas) y Repetir gasto

* **Plantilla:** Usuario pulsa «Más acciones» → «Plantillas» → selecciona una de `expense_templates` → el formulario se precarga → si es USD dispara `POST /expenses/preview` con la cotización vigente → usuario revisa y guarda.
* **Repetir:** Usuario pulsa «Repetir» en un gasto existente → el formulario se precarga con sus datos y fecha de hoy (`America/Argentina/Buenos_Aires`) → ajusta lo que necesite y guarda (`POST /expenses`, cotización BNA actual). Si la tarjeta fue eliminada, la pantalla pide elegir otra. `POST /expenses/{id}/repeat` aplica las mismas reglas sin pasar por el formulario.

### 3.4 Importación CSV (todo-o-nada)

```mermaid
flowchart LR
    A["Descargar plantilla CSV"] --> B["Completar gastos simples ARS/USD"]
    B --> C["Subir archivo en /expenses"]
    C --> D["Backend valida encabezados, tipos y referencias"]
    D --> E{"0 errores?"}
    E -->|"Si"| F["Inserta todas las filas en una transaccion"]
    E -->|"No"| G["Rollback total y muestra tabla de errores por fila/columna"]
```

---

## 4. Sistema de diseño y reglas de UI

1. **Tokens CSS y tema claro/oscuro:** todos los colores de fondo, superficie, bordes, texto, estados y acentos viven en variables CSS consumidas por Tailwind. El Home público `/` utiliza su propia paleta (`home.css`), abre en **oscuro** salvo que la persona haya elegido el tema claro, y la app interna soporta tema **claro, oscuro y sistema** sobre los mismos tokens, ajustables sin tocar componentes.
2. **Prohibición de colores literales:** ninguna clase arbitraria con hex/rgb ni estilos inline de color en componentes (incluido el Home `/`); el lint lo bloquea.
3. **Paleta semántica para categorías y gráficos:** conjunto acotado de tokens nombrados (`category-1`, `category-2`, …, `card-neutral`). La base de datos almacena únicamente el nombre del token (`color_token`).
4. **Estrategia híbrida de animaciones:**
   * **Home público (`/`):** **GSAP (+ ScrollTrigger)** cargado mediante *lazy-load* (`React.lazy`) para secuencias visuales fluidas y editoriales, con `0 KB` de impacto en el bundle de la app interna.
   * **Carga por pantalla:** cada página se descarga por separado (`frontend/src/app/pages.ts`). Con sesión iniciada, las demás se descargan en segundo plano para navegar sin esperas y seguir disponibles sin conexión.
   * **App interna (`/dashboard`, `/expenses`, `/cards`, etc.):** **CSS/Tailwind + `motion` (`motion/react`)** con transiciones cortas y reactivas (`120–200 ms`, ej. switch Devengado/Caja, tabs, preview USD y listas).
   * **Accesibilidad:** respeto obligatorio a `prefers-reduced-motion` en ambas capas.
   * **Patrones globales obligatorios (aplicar donde correspondan en todo el sitio):**
     1. **`darkmode wipe`:** al cambiar tema claro/oscuro, transición circular (*View Transition*) que se expande desde el selector de tema (con fallback instantáneo sin soporte o con `prefers-reduced-motion`).
     2. **`number odometer`:** en cifras monetarias, KPIs y vistas previas, cada dígito rueda verticalmente hasta su sitio (nunca cambio brusco). Los totales ruedan desde cero al aparecer; al cambiar de período, vista o filtros, los valores anteriores quedan atenuados y sin uso hasta que llegan los nuevos. En listas, los importes aparecen quietos.
     3. **`toast`:** las notificaciones de éxito, aviso y error se presentan en toasts efímeros (con `checkmark draw` en éxitos). Un toast puede tener una acción, como «Deshacer»: dura 10 segundos y no se cierra mientras el puntero o el foco estén encima.
     4. **`swipe actions`:** en filas de listas (ej. gastos), el deslizamiento horizontal descubre y estira las acciones por detrás (conservando controles accesibles en escritorio/teclado).
     5. **`checkmark draw`:** en confirmaciones, el círculo se cierra y el tilde se dibuja solo (`pathLength`).
     6. **`carousel depth`:** en carruseles de tarjetas, las laterales se desenfocan en profundidad mientras la tarjeta central permanece nítida.
     7. **`delete collapse`:** al eliminar una fila, se pliega (`height` / `opacity`) y la lista cierra el hueco suavemente.
5. **Responsive mobile-first:** navegación adaptable (barra lateral en escritorio, navegación inferior/drawer en móvil) y tablas que colapsan a tarjetas legibles en pantallas pequeñas. Ninguna pantalla se desplaza hacia el costado desde 320 px. Los importes nunca se parten en dos renglones. Las grillas de indicadores pasan a cuatro columnas recién en `xl`, porque la barra lateral ocupa ancho desde `lg`. En pantallas de menos de 768 px los campos usan texto de 16 px, para que iOS no haga zoom al tocarlos.
6. **Accesibilidad y UX básica:** etiquetas claras en formularios, mensajes de error inline sincronizados con el catálogo del backend, contraste legible tanto en modo claro como oscuro y formatos regionales consistentes (`es-AR`). Cada pantalla tiene un único `h1`. Todas cumplen los controles automáticos de WCAG 2.1 AA (`docs/07`).
   * **Montos y porcentajes:** se muestran con coma decimal (`17,99%`). Los campos aceptan `1.234,56`, `1234,56` y `1234.56`; `1.234` (un único punto y tres dígitos) se rechaza por ambiguo.
   * **Acciones destructivas:** eliminar un registro o anular cuotas pide confirmación en un diálogo que explica la consecuencia, con el foco inicial en «Cancelar». Al eliminar un gasto, el aviso permite deshacerlo.
   * **Contraste mínimo:** 4,5:1 en texto y badges, 3:1 en bordes de campos (verificado en `frontend/src/styles/tokens.test.ts`).
