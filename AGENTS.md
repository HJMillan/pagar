# AGENTS.md — Reglas de Arquitectura de pag.ar

Estas reglas aplican a todo el repositorio **pag.ar** (`https://pag.ar`) y son de cumplimiento obligatorio en cada cambio de código, configuración o tests.

## 1. Fuente de verdad y disciplina

* La especificación oficial vive en `docs/01-analisis-funcional.md` a `docs/07-estrategia-testing.md`. Leer el documento relevante antes de implementar o modificar un módulo.
* **No asumir ni inventar decisiones** de negocio, fórmulas, campos o comportamientos no documentados. Ante una ambigüedad real, detenerse y preguntar.
* No implementar características marcadas como fuera de v1.0 (por ejemplo: reintegros `refund`, password-reset por email, edición de planes activos o confirmación mixta gasto por gasto) salvo pedido explícito.

## 2. Precisión monetaria y dominio fiscal (`RN-01`–`RN-04`)

* **Prohibido `float`** para dinero, cotizaciones o porcentajes en backend o tests. Usar `decimal.Decimal` en Python y `NUMERIC` en PostgreSQL:
  * montos: `NUMERIC(14, 2)`
  * cotizaciones: `NUMERIC(14, 4)`
  * porcentajes: `NUMERIC(5, 2)`
* **Única regla de redondeo:** `ROUND_HALF_UP` (comercial).
* **Cálculo 100% en backend:** toda conversión, impuesto, vista previa (`POST /api/v1/expenses/preview`) y prorrateo de cuotas se resuelve en el backend. El frontend solo renderiza valores devueltos por la API.
* **Invariante de cotización:** `exchange_rate` guarda **siempre la cotización base sin impuestos**. El 30% (RG 5617) nunca se mezcla dentro de `exchange_rate`; vive como regla en `charge_rules` y se congela en `expense_charges`.
* **Impuestos por usuario e inmutables:** `charge_rules` pertenece a `user_id` (clonada desde la plantilla legal según provincia). Nunca hardcodear alícuotas en código de dominio. Modificar reglas o cotizaciones jamás recalcula gastos históricos; solo `confirm` de un `card_statement` recalcula gastos USD en `pending_confirmation`.
* **Desacoplamiento BNA:** nunca consultar scrapers ni APIs externas al crear, editar o previsualizar un gasto. Usar `ProveedorCotizacion` únicamente desde el job/cron desacoplado (`sync_rates`).

## 3. Seguridad y aislamiento multiusuario (`RN-09`)

* **Filtro obligatorio por `user_id`:** toda consulta en `backend/app/repositories/` debe filtrar por el `user_id` extraído del token autenticado, nunca del payload del cliente. Los recursos ajenos devuelven `404` (`COMMON_NOT_FOUND`).
* **Roles y secretos:** solo `role = 'admin'` puede ejecutar `POST /api/v1/exchange-rates`. `POST /api/v1/internal/sync-rates` exige `X-Cron-Secret`. Cero secretos en código o repositorio.
* **Sesiones y protección web:** JWT en cookies `HttpOnly` (`SameSite=Lax`, `Secure` en producción) + contraseñas con Argon2 + CSRF Double Submit (`X-CSRF-Token` y validación de `Origin`).
* **Estado cero en memoria:** `refresh_tokens` y `login_attempts` (bloqueo 15 min tras 5 intentos fallidos) se persisten siempre en PostgreSQL para compatibilidad idéntica en Vercel serverless y VPS Docker.

## 4. Centralización y arquitectura

* **Cliente API único:** todo llamado HTTP y tipo del frontend sale del cliente autogenerado desde `/openapi.json` en `frontend/src/services/api/`. Prohibidos `fetch` sueltos y tipos duplicados a mano.
* **Tokens CSS obligatorios:** todos los colores, espaciados, radios y tipografías viven en `frontend/src/styles/`. **Prohibidos colores literales** (hex/rgb/inline) en componentes React (bloqueado por lint). La base guarda `color_token`, nunca códigos hexadecimales.
* **Formato de errores único:** toda respuesta `4xx`/`5xx` del backend respeta `{ "error": { "code", "message", "details", "request_id" } }` usando el catálogo central de `backend/app/core/`.
* **Configuración centralizada:** variables de entorno validadas en un único módulo por proyecto; rutas y constantes en archivos dedicados.
* **Respeto de capas en backend:** `routes` → `services` → `repositories` → `models` / `integrations`. Sin lógica de negocio en rutas ni queries SQL en servicios.
* **Animaciones híbridas:** `GSAP` (+ `ScrollTrigger`) **exclusivamente** en el Home público `/` con *lazy-load* (`0 KB` en el bundle de la app interna). En la app interna usar **CSS/Tailwind + `motion`** (`motion/react`) con transiciones cortas (`120–200 ms`). Respetar siempre `prefers-reduced-motion` y construir el 100% de la landing sobre tokens CSS (cero colores literales).
* **Estándar obligatorio de animaciones y comportamiento en todo el sitio** (aplicar siempre que corresponda, sin forzar donde no aporte):
  1. **`darkmode wipe`:** transición circular View Transition desde el selector de tema claro/oscuro.
  2. **`number odometer`:** cada dígito monetario o numérico rueda verticalmente hasta su posición (nunca cambia de golpe).
  3. **`toast`:** toda notificación de acción/estado se muestra en toast (nunca banners estáticos de éxito inline).
  4. **`swipe actions`:** filas deslizan horizontalmente estirando las acciones detrás (manteniendo botones accesibles en escritorio/teclado).
  5. **`checkmark draw`:** el círculo de confirmación se cierra y la marca de verificación se dibuja sola (`pathLength`).
  6. **`carousel depth`:** en carruseles de tarjetas, las laterales se desenfocan y retroceden mientras la central permanece nítida.
  7. **`delete collapse`:** al eliminar un ítem de una lista, la fila se pliega y el resto cierra el hueco suavemente.

## 5. Portabilidad serverless ↔ VPS

* **Docker como ciudadano de primera clase y cero vendor lock-in:** Vercel y Neon son estrictamente transitorios hasta pasar a producción 100% dockerizada en VPS. **Prohibido** importar o depender de SDKs/servicios propietarios de Vercel o Neon (nada de `@vercel/functions`, Vercel Blob/Queues/Schedules/KV, etc.). `vercel.json` y `api/index.py` actúan únicamente como adaptador temporal descartable.
* **Migraciones Alembic:** nunca ejecutar `alembic upgrade head` en el arranque de requests serverless (`api/index.py` ni `lifespan`). Corren en CI/CD (Etapa 1) o en `entrypoint.sh` del contenedor (Etapa 2 VPS).
* **Pooling configurable:** respetar `DATABASE_POOL_MODE` (`null_pool` sobre Neon pooler en Vercel vs. `queue_pool` en Docker/VPS).
* **API lista para móvil:** respuestas JSON puras (decimales como strings, fechas ISO 8601), sin HTML ni formatos de pantalla.

## 6. Idioma, formato y zona horaria (`RN-02`)

* **Zona horaria de negocio:** `America/Argentina/Buenos_Aires` (UTC-3). Timestamps persistidos en UTC (`TIMESTAMPTZ`) y fechas calendario como `DATE`.
* **UI:** español (Argentina), montos `\$ 1.234,56` y fechas `DD/MM/YYYY`.
* **Código, DB, API y variables de entorno:** inglés (`snake_case` en SQL/Python/JSON; `camelCase` donde corresponda en TypeScript/React).

## 7. Testing obligatorio

* Activar y seguir el skill **`pagar-testing`** (`.agents/skills/pagar-testing/SKILL.md`) y la matriz completa en `docs/07-estrategia-testing.md`.
* Integración backend **siempre sobre PostgreSQL real** (nunca SQLite).
* Ninguna etapa ni PR se da por terminado sin pasar los checks estáticos, tests aplicables y sincronización OpenAPI.
