# 08 — Guía de Despliegue en Oracle Cloud VPS (Docker + Caddy)

Esta guía deja **pag.ar** funcionando en una instancia **Oracle Cloud Always Free** con **PostgreSQL 16 + FastAPI + React/Nginx + Caddy (HTTPS automático)**, registro público habilitado (con selector de provincia en `/register`) y tareas programadas en el host.

> [!NOTE]
> El stack de [docker-compose.prod.yml](../docker-compose.prod.yml) funciona tanto en **ARM64 (Ampere A1)** como en **x86_64 (AMD)** porque todas las imágenes (`postgres:16-alpine`, `python:3.12-slim`, `node:22-alpine`, `nginxinc/nginx-unprivileged:1.27-alpine`, `caddy:2-alpine`) son multi-arquitectura.

---

## Opción 1: Todo 100% por consola desde Oracle Cloud Shell (`>_`) *(Recomendado)*

No hace falta crear la VM ni abrir puertos a mano en la web de Oracle Cloud:

1. En la consola de Oracle Cloud, hacé clic en el ícono **`>_`** (**Cloud Shell**) arriba a la derecha (al lado del selector de región).
2. Pegá este único comando:

```bash
curl -fsSL https://raw.githubusercontent.com/HJMillan/pagar/main/scripts/oci_create_vps.sh -o oci_create_vps.sh && bash oci_create_vps.sh
```

El script [oci_create_vps.sh](../scripts/oci_create_vps.sh) se encarga de todo de punta a punta:
* Genera tu llave SSH en `~/.ssh/pagar_oracle` *(recordá descargarla desde el menú de Cloud Shell si querés entrar desde tu PC)*.
* Reutiliza tu VCN existente (ej. `vcn-default`) o crea una subnet pública nueva si no hay ninguna.
* Abre de forma no destructiva los puertos **80/tcp, 443/tcp y 443/udp** en la *Security List* (conservando SSH puerto 22).
* Crea la VM **Ubuntu 24.04 Always Free** manejando **`Out of host capacity`**: podés elegir Ampere `A1.Flex` (`2/12` → `1/6` en todos los AD) con fallback automático a AMD `E2.1.Micro`, solo Ampere reintentando cada 60s, o AMD directo.
* Espera la IP pública, se conecta por SSH y ejecuta automáticamente [setup_oracle_vps.sh](../scripts/setup_oracle_vps.sh) para dejar Docker, Caddy, PostgreSQL, `.env.prod`, usuario admin, sincronización BNA y cron de backups ([vps_backup.sh](../scripts/vps_backup.sh)) funcionando.

---

## Opción 2: Si ya creaste la VM a mano (1 comando por SSH)

Una vez creada la VM Ubuntu 24.04 y abiertos los puertos **80/443** en la **Security List de la VCN** de Oracle Cloud (pasos 1 y 2.A), conectate por SSH y ejecutá:

```bash
curl -fsSL https://raw.githubusercontent.com/HJMillan/pagar/main/scripts/setup_oracle_vps.sh -o setup_oracle_vps.sh && bash setup_oracle_vps.sh
```

El script [setup_oracle_vps.sh](../scripts/setup_oracle_vps.sh) se encarga automáticamente de:
* Crear **swap de 2 GB** si la VM tiene poca RAM (ej. `E2.1.Micro`).
* Instalar Docker Engine, Compose plugin y utilidades base (`git`, `openssl`, `cron`, `iptables-persistent`).
* Abrir puertos `80/tcp`, `443/tcp` y `443/udp` en el firewall de Ubuntu (`ufw` o `iptables`).
* Clonar (o actualizar) el repositorio en `~/pagar`.
* Generar `.env.prod` (permisos `600`) de forma interactiva: modo **dominio HTTPS** o **IP HTTP temporal**, `ALLOW_PUBLIC_REGISTRATION`, `SENTRY_DSN` opcional y todos los secretos con `openssl rand -hex 32`.
* Compilar y levantar `postgres + backend + frontend + caddy` con `docker compose --wait`.
* Verificar `/api/v1/health` y `/api/v1/health/database`, crear tu usuario administrador, ejecutar `sync_rates` e instalar los `crontab` (BNA diario + backup semanal cifrado con [vps_backup.sh](../scripts/vps_backup.sh)).

Para actualizar la app más adelante:

```bash
bash ~/pagar/scripts/setup_oracle_vps.sh --update
```

> [!TIP]
> El resto de este documento conserva el paso a paso manual como referencia si preferís ejecutar cada comando por separado.

---

## 1. Crear la instancia en Oracle Cloud (OCI)

1. En Oracle Cloud Console → **Compute → Instances → Create instance**.
2. **Imagen:** `Canonical Ubuntu 24.04` (ARM64 si elegís Ampere; x86_64 si elegís AMD).
3. **Shape recomendado (Always Free):**
   * **Opción ideal:** `VM.Standard.A1.Flex` (**Ampere ARM64**), `2 OCPUs` / `12 GB RAM` (o hasta `4 OCPUs` / `24 GB RAM`).
   * **Alternativa si no hay capacidad Ampere:** `VM.Standard.E2.1.Micro` (AMD, 1 GB RAM — en ese caso conviene crear 2 GB de swap antes de compilar el frontend).
4. **Networking:** asignar IPv4 pública.
5. **SSH keys:** descargar la llave privada (`.key` / `.pem`) y guardarla de forma segura.

---

## 2. Abrir puertos 80 y 443 (en DOS lugares)

En Oracle Cloud es obligatorio abrir los puertos tanto en la red virtual (VCN) como en el firewall interno de Ubuntu.

### A. En la consola de OCI (VCN Security List)
1. Ir a la instancia → **Subnet** → **Security Lists** → **Default Security List**.
2. Agregar dos **Ingress Rules**:
   * Source CIDR: `0.0.0.0/0`, Protocol: `TCP`, Destination Port Range: `80`.
   * Source CIDR: `0.0.0.0/0`, Protocol: `TCP`, Destination Port Range: `443`.
   * *(Opcional para HTTP/3 con Caddy)* Source CIDR: `0.0.0.0/0`, Protocol: `UDP`, Destination Port Range: `443`.

### B. Dentro de Ubuntu (SSH)
```bash
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p udp --dport 443 -j ACCEPT
sudo netfilter-persistent save
```

*(Si usás `ufw` en lugar de `iptables`, permitir `80/tcp`, `443/tcp` y `443/udp`.)*

---

## 3. Instalar Docker Engine y Compose plugin

Conectate por SSH (`ssh -i tu-llave.key ubuntu@TU_IP_PUBLICA`) y ejecutá:

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl git openssl postgresql-client
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"
newgrp docker
docker --version && docker compose version
```

---

## 4. Clonar el repositorio y configurar `.env.prod`

```bash
git clone https://github.com/HJMillan/pagar.git
cd pagar
cp .env.prod.example .env.prod
```

Generá secretos reales (64 caracteres hexadecimales cada uno):

```bash
openssl rand -hex 32   # usar para JWT_SECRET
openssl rand -hex 32   # usar para CSRF_SECRET
openssl rand -hex 32   # usar para CRON_SECRET
openssl rand -hex 24   # usar para POSTGRES_PASSWORD (y repetir en DATABASE_URL)
openssl rand -hex 32   # usar para BACKUP_ENCRYPTION_KEY (obligatoria para los backups)
```

Editá `.env.prod` (`nano .env.prod`) según cómo vayas a exponer la app:

| Escenario | `ENV` | `CADDY_ADDRESS` | `APP_DOMAIN` | `FRONTEND_ORIGIN` |
| --- | --- | --- | --- | --- |
| **Con dominio propio (HTTPS automático)** *(recomendado)* | `production` | `pag.ar` | `pag.ar` | `https://pag.ar` |
| **Solo IP pública (temporal, antes del DNS)** | `development` | `:80` | `TU_IP_PUBLICA` | `http://TU_IP_PUBLICA` |

> [!WARNING]
> Con `ENV=production`, FastAPI exige cookies `Secure` (solo funcionan sobre **HTTPS**) y bloquea el arranque si `JWT_SECRET`, `CSRF_SECRET` o `CRON_SECRET` tienen menos de 32 caracteres o conservan valores de ejemplo. Cuando configures tu dominio (registro DNS `A` apuntando a la IP pública de OCI), cambiá `.env.prod` a los valores HTTPS y volvé a ejecutar `up -d`.

Dejá `ALLOW_PUBLIC_REGISTRATION=true` para mostrar **«Crear cuenta»** (con selector de provincia IIBB) en `/` y `/login`.

Completá `VITE_LEGAL_NAME`, `VITE_LEGAL_ADDRESS` y `VITE_LEGAL_EMAIL` para habilitar los términos y la política de privacidad.

> [!IMPORTANT]
> La política de privacidad dice que el sitio está en Vercel y Neon, en Brasil. Al pasar a este servidor, actualizá esa parte en `frontend/src/features/legal/PrivacyPage.tsx`.

Para recuperar contraseñas y verificar emails, completá `SMTP_HOST`, `SMTP_USERNAME`, `SMTP_PASSWORD` y `EMAIL_FROM` con los datos de tu proveedor, volvé a ejecutar `up -d` y probá el envío:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod exec -T \
  backend uv run --no-sync python -m app.jobs.send_test_email tu@email.com
```

---

## 5. Levantar el stack y verificar

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
docker compose -f docker-compose.prod.yml --env-file .env.prod ps
```

*(Al iniciar, `backend/entrypoint.sh` ejecuta automáticamente `alembic upgrade head`. Ni `postgres`, ni `backend`, ni `frontend` exponen puertos al exterior — solo Caddy escucha en 80/443 y le pasa todo el tráfico a nginx, que aplica los límites de solicitudes.)*

Verificá la salud:

```bash
curl -fsS http://localhost/api/v1/health
curl -fsS http://localhost/api/v1/health/database
```

*(Con dominio HTTPS ya activo: `curl -fsS https://pag.ar/api/v1/health`.)*

---

## 6. Seed del administrador y primera sincronización BNA

```bash
# Crear usuario admin (permite cargar/corregir cotizaciones BNA manualmente)
docker compose -f docker-compose.prod.yml --env-file .env.prod exec -T \
  -e ADMIN_EMAIL=tu@email.com \
  -e ADMIN_PASSWORD='tu-password-seguro' \
  -e ADMIN_NAME='Jesús' \
  -e ADMIN_PROVINCE=AR-C \
  backend uv run --no-sync python -m app.jobs.create_admin

# Sincronizar cotizaciones del Banco Nación
docker compose -f docker-compose.prod.yml --env-file .env.prod exec -T \
  backend uv run --no-sync python -m app.jobs.sync_rates
```

Probá abrir `/register` en el navegador: debería aparecer el formulario con el selector de las 24 provincias argentinas y su porcentaje de referencia de IIBB.

---

## 7. Tareas automáticas en el host (`crontab -e`)

```cron
# Sincronización BNA: lunes a viernes 18:00 y 22:00 UTC (15:00 y 19:00 ART)
0 18,22 * * 1-5 cd /home/ubuntu/pagar && docker compose -f docker-compose.prod.yml --env-file .env.prod exec -T backend uv run --no-sync python -m app.jobs.sync_rates >> /home/ubuntu/pagar-sync.log 2>&1

# Gastos recurrentes automáticos: todos los días 12:00 UTC (09:00 ART)
0 12 * * * cd /home/ubuntu/pagar && docker compose -f docker-compose.prod.yml --env-file .env.prod exec -T backend uv run --no-sync python -m app.jobs.process_recurring >> /home/ubuntu/pagar-recurring.log 2>&1

# Limpieza de sesiones vencidas (domingos 04:30 UTC)
30 4 * * 0 cd /home/ubuntu/pagar && docker compose -f docker-compose.prod.yml --env-file .env.prod exec -T backend uv run --no-sync python -m app.jobs.cleanup_auth >> /home/ubuntu/pagar-cleanup.log 2>&1

# Backup semanal cifrado de PostgreSQL (domingos 04:00 UTC)
0 4 * * 0 APP_DIR=/home/ubuntu/pagar BACKUP_DIR=/home/ubuntu/pagar-backups sh /home/ubuntu/pagar/scripts/vps_backup.sh >> /home/ubuntu/pagar-backup.log 2>&1 # pagar:weekly-backup
```

> [!WARNING]
> Estos backups quedan en el mismo servidor: si se pierde el VPS, se pierden también. Hasta definir un destino externo, copiá los archivos `.enc` a otro lugar. Guardá `BACKUP_ENCRYPTION_KEY` fuera del servidor, porque sin ella no se pueden restaurar.

---

## 8. Actualizar la app o pasar de IP a dominio

```bash
cd ~/pagar
git pull
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
```
