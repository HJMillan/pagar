---
name: pagar-testing
description: >-
  Guides writing, running, and verifying tests across all 6 levels of pag.ar's
  testing pyramid (Pytest unit, Pytest + PostgreSQL integration, OpenAPI
  contract diff, Vitest/RTL/MSW, Playwright E2E, and static/operational checks).
  Use when implementing any feature or stage, fixing bugs, changing tax/USD
  rules, cards/installments, auth/security, API schemas, frontend forms, or
  preparing a PR in pag.ar.
---

# Testing Workflow — pag.ar

La especificación completa de niveles, casos obligatorios y cobertura por etapa vive en [docs/07-estrategia-testing.md](../../../docs/07-estrategia-testing.md). Usar este skill como runbook operativo cada vez que se agrega o modifica código.

## 1. Selección de niveles según el cambio

| Área modificada | Niveles obligatorios a crear / ejecutar |
| --- | --- |
| Reglas de cálculo USD, impuestos, redondeo, cierre de tarjeta, cuotas, CSV o `ProveedorCotizacion` | **Nivel 1** (unitarios sin DB) + **Nivel 2** (persistencia/consistencia) |
| Rutas FastAPI, repositorios, auth, CSRF, rate-limit, roles, modelos o migraciones Alembic | **Nivel 2** (PostgreSQL real, **nunca SQLite**) + **Nivel 3** (OpenAPI diff) |
| Cambios en schemas Pydantic o contrato `/api/v1` | **Nivel 3** (regenerar cliente TS en `frontend/src/services/api/` y verificar diff limpio) |
| Formateadores, esquemas Zod, formularios, toggles, dashboard o tabla CSV en React | **Nivel 4** (Vitest + RTL + MSW) |
| Flujos críticos (login/refresh/logout, gasto ARS/USD, cuotas `5/12`/confirmación/`paid`, devengado vs. caja, CSV) | **Nivel 5** (Playwright E2E) |
| Cualquier PR o cierre de etapa | **Nivel 6** (`Ruff`, `ESLint`, `tsc`, regla anti-colores literales) |

## 2. Checklist innegociable antes de cerrar una tarea

- [ ] **PostgreSQL real:** ningún test de integración usa SQLite ni mocks del ORM para reglas de DB (`NUMERIC`, índices parciales, constraints, transacciones).
- [ ] **Aislamiento multiusuario:** si el endpoint toca recursos de usuario, hay test con `user_a` y `user_b` verificando `404` cruzado en lectura, edición y borrado.
- [ ] **Matriz legal USD:** cualquier cambio en `charge_rules` o cálculo verifica los 6 casos base (`RN-03`) con `Decimal` y `ROUND_HALF_UP`, sin doble cómputo del 30%.
- [ ] **Seguridad:** cambios en auth verifican cookies `HttpOnly`, CSRF `403`, revocación en `refresh_tokens`, bloqueo 5/15 min en `login_attempts` y permisos `admin` / `X-Cron-Secret`.
- [ ] **Migraciones:** toda nueva migración Alembic pasa `upgrade head` → `downgrade base` → `upgrade head` en DB limpia.
- [ ] **Determinismo:** cero llamadas reales a `bna.com.ar` o APIs externas; reloj congelado en `America/Argentina/Buenos_Aires` cuando aplique.
- [ ] **Contrato sincronizado:** `/openapi.json` y `frontend/src/services/api/` sin divergencias.
- [ ] **Etapa 7:** incluir evidencia de prueba real de restauración `pg_dump` → `pg_restore`.

## 3. Comandos estándar de verificación

*(Ejecutar desde cada carpeta una vez creados `backend/`, `frontend/` y `e2e/` en la Etapa 1.)*

```bash
# Backend — Niveles 1, 2 y 6
cd backend
uv run ruff check .
uv run pytest tests/unit
uv run pytest tests/integration
uv run alembic upgrade head && uv run alembic downgrade base && uv run alembic upgrade head

# Contrato API — Nivel 3 (comparar cliente generado contra /openapi.json actual)
# Regenerar con el script de scripts/ y comprobar git diff limpio sobre frontend/src/services/api/

# Frontend — Niveles 4 y 6
cd frontend
npm run lint
npx tsc --noEmit
npm test -- --run

# E2E — Nivel 5
npx playwright test
```

## 4. Validación del resultado

1. Reportar explícitamente qué niveles se ejecutaron, qué tests nuevos se añadieron y el resultado exacto (cantidad passed/failed/skipped).
2. Si un nivel aún no aplica porque su módulo/etapa no existe, indicarlo con claridad; nunca marcarlo como aprobado sin correrlo.
3. Si falla cualquier check de seguridad, aislamiento, precisión decimal o OpenAPI diff, corregir la causa raíz antes de dar la tarea por terminada.
