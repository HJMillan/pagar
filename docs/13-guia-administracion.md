# 13 — Guía de administración

* **Proyecto:** **pag.ar**
* **Para quién:** quien administra el sitio publicado en Vercel, Neon y GitHub
* **Última actualización:** 2 de enero de 2027

> [!NOTE]
> El manual para quienes usan la app está en `/help`. Para instalar el sitio en un servidor propio, ver [08-deploy-vps-oracle.md](08-deploy-vps-oracle.md).

> [!WARNING]
> Este repositorio es público. Nunca escribas acá una contraseña, una clave ni la dirección de la base de datos.

---

## 1. Dónde está cada cosa

| Qué | Dónde |
| --- | --- |
| El sitio | Vercel, proyecto **`pag.ar`** (`https://pagar-eight.vercel.app`) |
| Los datos | Neon (PostgreSQL) |
| El código, las pruebas y las tareas automáticas | GitHub, pestaña **Actions** |
| La configuración y las claves | Vercel → **Settings → Environment Variables** |
| Las claves de las tareas automáticas | GitHub → **Settings → Secrets and variables → Actions** |

Para saber si todo responde, abrí la portada: el bloque «Estado del sistema» tiene que decir «Conectada» en las dos líneas.

---

## 2. Cambiar la configuración en Vercel

1. Entrá al proyecto **`pag.ar`** → **Settings → Environment Variables**.
2. Buscá la variable y elegí **`⋯` → Edit**.
3. Guardá y tocá **Redeploy**. **El cambio no se aplica hasta volver a publicar.**

Vercel puede pedir un código por email antes de publicar. Cada subida a `main` también publica y toma los cambios pendientes.

---

## 3. Abrir o cerrar el registro

La variable es `ALLOW_PUBLIC_REGISTRATION`: con `false` nadie puede crear una cuenta; con `true`, cualquiera. Las cuentas que ya existen no se ven afectadas.

Para comprobarlo, abrí `/register`: con el registro cerrado, avisa que está deshabilitado.

Con el registro cerrado no hay otra forma de dar de alta a alguien desde la app. Para sumar a una persona: abrí el registro, pedile que cree su cuenta y volvé a cerrarlo.

### Antes de abrirlo a cualquiera

* [ ] Textos legales revisados por un profesional y `VITE_LEGAL_NAME`, `VITE_LEGAL_ADDRESS` y `VITE_LEGAL_EMAIL` cargadas.
* [ ] Base de datos personales inscripta ante la AAIP.
* [ ] Envío de emails conectado (sección 8). Sin él, **quien olvida su contraseña no puede recuperarla**.
* [ ] Backup semanal activo y una restauración probada (sección 6).
* [ ] Dominio propio apuntando al sitio.

---

## 4. Tareas automáticas

| Tarea | Cuándo | Qué hace |
| --- | --- | --- |
| **Sync BNA Exchange Rates** | Lunes a viernes, 15:00 y 19:00 | Guarda la cotización del Banco Nación |
| **Process Auto Recurring Expenses** | Todos los días, 9:00 | Carga los gastos recurrentes automáticos que vencieron y limpia sesiones viejas |
| **Weekly Database Backup** | Domingos, 1:00 | Guarda una copia cifrada de la base (sección 6) |

Los horarios son de Argentina y GitHub puede arrancar con demora.

**Para que corran** las dos primeras, GitHub necesita el secreto `CRON_SECRET`, con el mismo valor que en Vercel, y la variable `APP_DOMAIN` con la dirección del sitio, sin `https://`. Sin `APP_DOMAIN` figuran como omitidas (*skipped*).

**Para ejecutar una a mano:** GitHub → **Actions** → la tarea → **Run workflow**. La de cotizaciones se puede repetir sin problema. La de recurrentes tampoco duplica gastos, pero carga todos los que estén vencidos.

**Para pausarlas:** borrá `APP_DOMAIN`, o entrá a la tarea y elegí **`⋯` → Disable workflow**.

> [!IMPORTANT]
> * **Si una regla estuvo mucho sin procesarse**, la tarea carga juntos hasta 12 vencimientos atrasados de cada una. Antes de reactivarla, revisá las fechas en **Vencimientos → Recurrentes y suscripciones**.
> * **GitHub apaga las tareas programadas de un repositorio público tras 60 días sin actividad.** Avisa por email; se reactivan desde la pestaña Actions.

---

## 5. Claves

| Clave | Para qué sirve | Dónde va | Qué pasa si se cambia |
| --- | --- | --- | --- |
| `JWT_SECRET` | Firma las sesiones | Vercel | Todas las personas tienen que volver a ingresar y los enlaces enviados por email dejan de servir |
| `CSRF_SECRET` | Protege los formularios | Vercel | Quien tenga la app abierta puede ver un error al guardar; se arregla volviendo a ingresar |
| `CRON_SECRET` | Autoriza las tareas automáticas | Vercel **y** GitHub | Las tareas fallan hasta que coincida en los dos lados |
| `DATABASE_URL` | Conexión a la base | Vercel y, para el backup, GitHub | El sitio deja de funcionar si queda mal |
| `BACKUP_ENCRYPTION_KEY` | Cifra las copias | GitHub | Las copias anteriores solo se abren con la clave anterior |

Las tres primeras tienen que ser distintas entre sí y de 32 caracteres o más: si no, el sitio no arranca.

**Para generar una** y dejarla copiada sin que se vea, en PowerShell:

```powershell
Set-Clipboard ([guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N'))
```

Guardá en Vercel las claves como **Secret**, y volvé a publicar después de cambiarlas. Guardá `BACKUP_ENCRYPTION_KEY` también en un gestor de contraseñas: **sin ella, las copias no se pueden recuperar**.

---

## 6. Copias de seguridad

Hace falta un almacenamiento compatible con S3, como Cloudflare R2 o Backblaze B2, con un espacio **privado**.

1. En GitHub cargá los **secretos**:
   * `DATABASE_URL`: la dirección directa de Neon, no la del *pooler*.
   * `BACKUP_ENCRYPTION_KEY`: una clave nueva, guardada también fuera de GitHub.
   * `BACKUP_S3_ACCESS_KEY_ID` y `BACKUP_S3_SECRET_ACCESS_KEY`: las credenciales del almacenamiento.
2. Cargá las **variables** `BACKUP_S3_ENDPOINT`, `BACKUP_S3_REGION` y, al final, `BACKUP_S3_BUCKET`, que activa la tarea.
3. Ejecutá **Weekly Database Backup** a mano y comprobá que aparezca un archivo `pagar/pagar_….dump.enc` en el almacenamiento.

La tarea no borra copias viejas: configurá su vencimiento en el almacenamiento. Contienen datos de cuentas ya eliminadas, y la política de privacidad promete que se reemplazan.

### Probar que una copia sirve

Una copia que nunca se restauró no es una garantía. Hacelo **sobre una base vacía de prueba, nunca sobre la real**, porque la restauración reemplaza lo que haya:

```bash
BACKUP_ENCRYPTION_KEY="<la clave>" sh scripts/restore_db.sh pagar_AAAAMMDD_HHMMSSZ.dump.enc "<dirección de la base de prueba>"
```

---

## 7. Publicar cambios

1. **Si el cambio incluye una migración** (un archivo nuevo en `backend/migrations/versions/`), aplicala antes, salvo que el propio archivo pida publicar primero (como `0012`), desde `backend/`:
   ```bash
   DATABASE_URL="<dirección directa de Neon>" uv run alembic upgrade head
   ```
2. Subí a `main`. Vercel publica enseguida, sin esperar a las pruebas.
3. Revisá en GitHub → **Actions → CI** que las cuatro pruebas terminen bien.
4. Abrí el sitio y mirá «Estado del sistema».

**Para volver atrás:** Vercel → **Deployments** → la versión anterior → **`⋯` → Instant Rollback**. El plan gratuito solo permite volver a la inmediatamente anterior. Eso no deshace una migración ni cambios en los datos. Después de volver atrás, las subidas a `main` dejan de publicarse solas hasta que promuevas una versión desde esa misma pantalla.

---

## 8. Conectar el envío de emails

Habilita recuperar la contraseña y verificar el email. Sirve cualquier proveedor con SMTP y no hay que tocar código. Los pasos están en el [README](../README.md#conectar-el-envío-de-emails).

---

## 9. Cotizaciones

Se guardan solas. Si falla la página del Banco Nación, se prueban dos fuentes de respaldo; si fallan todas, la app sigue usando la última guardada.

**Para cargar o corregir una a mano**, con una cuenta administradora: **Cambio → Carga manual de cotización oficial**. Reemplaza a la automática de esa fecha y vale para todas las personas. Los gastos ya guardados no cambian.

---

## 10. Cuenta administradora

Tiene lo mismo que cualquier cuenta y, además, puede cargar cotizaciones oficiales. **No puede ver los datos de otras personas.**

Se crea solo por consola, desde `backend/`, con `DATABASE_URL` apuntando a la base del sitio:

```bash
uv run python -m app.jobs.create_admin
```

La única cuenta administradora activa no se puede eliminar desde la app.

---

## 11. Si algo falla

| Qué ves | Qué revisar |
| --- | --- |
| El sitio no abre o da error en todo | Vercel → **Deployments**: si la última publicación falló, volvé a la anterior. Después, **Logs**. |
| «Estado del sistema» dice que no hay base de datos | Que Neon esté activo y que `DATABASE_URL` sea la correcta. |
| Error justo después de publicar | Si faltó aplicar una migración (sección 7). |
| El sitio no arranca tras cambiar una clave | Que las tres claves tengan 32 caracteres o más y sean distintas (sección 5). |
| La cotización quedó vieja | Actions → **Sync BNA Exchange Rates**. Los fines de semana y feriados es normal ver la del último día hábil. |
| Una tarea falla con error 401 | `CRON_SECRET` no coincide entre Vercel y GitHub, o faltó volver a publicar. |
| Las tareas figuran como omitidas | Falta la variable `APP_DOMAIN` en GitHub. |
| No se cargó un recurrente automático | Que la regla esté activa y marcada como automática. Si es con tarjeta, que su resumen no esté pagado. |
| Alguien quedó bloqueado al ingresar | Se destraba solo: la espera es de 15 minutos como máximo. |
| Alguien olvidó su contraseña | Sin envío de emails no hay forma de recuperarla (sección 8). |

---

## 12. Rutina sugerida

* **Cada semana:** mirar en Actions que las tareas hayan terminado bien.
* **Cada mes:** comprobar que haya copias recientes en el almacenamiento.
* **Cada tres meses:** restaurar una copia en una base de prueba.
* **Ante un cambio de ley o de alícuota:** las reglas son de cada persona y se editan en **Ajustes → Reglas fiscales**. Las cuentas nuevas toman los valores de `backend/app/core/seed_data.py` y `provinces.py`.
