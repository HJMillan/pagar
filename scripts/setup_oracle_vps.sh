#!/usr/bin/env bash
set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/HJMillan/pagar.git}"
REPO_BRANCH="${REPO_BRANCH:-main}"

if [ "$(id -u)" -eq 0 ]; then
  SUDO=""
else
  SUDO="sudo"
fi

log() {
  printf '\n\033[1;32m==>\033[0m %s\n' "$1"
}

warn() {
  printf '\033[1;33m[AVISO]\033[0m %s\n' "$1"
}

ask_yes_no() {
  local prompt="$1"
  local default="${2:-S}"
  local reply=""
  local hint="[S/n]"
  if [ "$default" = "N" ]; then
    hint="[s/N]"
  fi
  read -r -p "${prompt} ${hint}: " reply
  reply="${reply:-$default}"
  case "$reply" in
    [sSyY]*) return 0 ;;
    *) return 1 ;;
  esac
}

run_docker() {
  if docker info >/dev/null 2>&1; then
    docker "$@"
  else
    $SUDO docker "$@"
  fi
}

resolve_app_dir() {
  if [ -f "$PWD/docker-compose.prod.yml" ] && [ -f "$PWD/.env.prod.example" ]; then
    printf '%s\n' "$PWD"
  else
    printf '%s\n' "${INSTALL_DIR:-$HOME/pagar}"
  fi
}

ensure_swap_if_low_ram() {
  local mem_mb
  mem_mb="$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)"
  local swap_mb
  swap_mb="$(awk '/SwapTotal/ {print int($2/1024)}' /proc/meminfo)"

  if [ "$mem_mb" -lt 1800 ] && [ "$swap_mb" -lt 512 ]; then
    log "RAM baja detectada (${mem_mb} MB). Creando swap de 2 GB para evitar OOM en el build..."
    if [ ! -f /swapfile ]; then
      if command -v fallocate >/dev/null 2>&1; then
        $SUDO fallocate -l 2G /swapfile
      else
        $SUDO dd if=/dev/zero of=/swapfile bs=1M count=2048 status=progress
      fi
      $SUDO chmod 600 /swapfile
      $SUDO mkswap /swapfile
    fi
    $SUDO swapon /swapfile || true
    if ! grep -q '^/swapfile ' /etc/fstab; then
      echo '/swapfile none swap sw 0 0' | $SUDO tee -a /etc/fstab >/dev/null
    fi
  fi
}

install_dependencies_and_docker() {
  log "Instalando paquetes base..."
  $SUDO apt-get update -y
  $SUDO env DEBIAN_FRONTEND=noninteractive apt-get install -y \
    ca-certificates \
    curl \
    git \
    openssl \
    cron \
    iptables-persistent

  if ! command -v docker >/dev/null 2>&1; then
    log "Instalando Docker Engine y Docker Compose plugin desde repositorio oficial APT..."
    $SUDO install -m 0755 -d /etc/apt/keyrings
    $SUDO curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
    $SUDO chmod a+r /etc/apt/keyrings/docker.asc
    local arch codename
    arch="$(dpkg --print-architecture)"
    codename="$(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}")"
    echo "deb [arch=${arch} signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${codename} stable" | $SUDO tee /etc/apt/sources.list.d/docker.list >/dev/null
    $SUDO apt-get update -y
    $SUDO env DEBIAN_FRONTEND=noninteractive apt-get install -y \
      docker-ce \
      docker-ce-cli \
      containerd.io \
      docker-buildx-plugin \
      docker-compose-plugin
    $SUDO systemctl enable --now docker
  else
    log "Docker ya está instalado: $(docker --version)"
    $SUDO systemctl enable --now docker >/dev/null 2>&1 || true
  fi

  if [ -n "$SUDO" ] && ! id -nG "$USER" | grep -qw docker; then
    $SUDO usermod -aG docker "$USER"
    warn "Se agregó '$USER' al grupo docker (aplica en la próxima sesión SSH; este script usa sudo si hace falta)."
  fi
}

configure_firewall() {
  log "Configurando firewall de Ubuntu para puertos 80/tcp, 443/tcp y 443/udp..."
  if command -v ufw >/dev/null 2>&1 && $SUDO ufw status 2>/dev/null | grep -q "Status: active"; then
    $SUDO ufw allow 80/tcp >/dev/null
    $SUDO ufw allow 443/tcp >/dev/null
    $SUDO ufw allow 443/udp >/dev/null
    return
  fi

  if command -v iptables >/dev/null 2>&1; then
    local proto port
    for rule in "tcp:80" "tcp:443" "udp:443"; do
      proto="${rule%%:*}"
      port="${rule##*:}"
      if ! $SUDO iptables -C INPUT -m state --state NEW -p "$proto" --dport "$port" -j ACCEPT >/dev/null 2>&1; then
        if ! $SUDO iptables -I INPUT 6 -m state --state NEW -p "$proto" --dport "$port" -j ACCEPT >/dev/null 2>&1; then
          $SUDO iptables -A INPUT -m state --state NEW -p "$proto" --dport "$port" -j ACCEPT
        fi
      fi
    done
    if command -v netfilter-persistent >/dev/null 2>&1; then
      $SUDO netfilter-persistent save >/dev/null 2>&1 || true
    fi
  fi
}

clone_or_update_repo() {
  local app_dir="$1"
  if [ -d "$app_dir/.git" ]; then
    log "Actualizando repositorio en $app_dir..."
    git -C "$app_dir" fetch origin "$REPO_BRANCH"
    git -C "$app_dir" checkout "$REPO_BRANCH"
    git -C "$app_dir" pull --ff-only origin "$REPO_BRANCH"
  else
    log "Clonando $REPO_URL en $app_dir..."
    git clone --branch "$REPO_BRANCH" "$REPO_URL" "$app_dir"
  fi
}

generate_env_prod() {
  umask 077
  local app_dir="$1"
  local env_file="$app_dir/.env.prod"

  if [ -f "$env_file" ]; then
    if ask_yes_no "Ya existe $env_file. ¿Querés conservarlo?" "S"; then
      log "Conservando $env_file existente."
      return
    fi
    local backup_env="${env_file}.bak.$(date -u +%Y%m%d_%H%M%SZ)"
    cp "$env_file" "$backup_env"
    chmod 600 "$backup_env"
    warn "Se respaldó el archivo anterior en $backup_env"
  fi

  local detected_ip
  detected_ip="$(curl -fsS --max-time 5 https://ifconfig.me 2>/dev/null || true)"

  echo ""
  echo "¿Cómo vas a acceder a pag.ar?"
  echo "  1) Dominio propio con HTTPS automático (Caddy / Let's Encrypt) [Recomendado]"
  echo "  2) Solo IP pública por HTTP temporal (antes de configurar dominio)"
  local mode=""
  read -r -p "Elegí una opción [1/2] (default 1): " mode
  mode="${mode:-1}"

  local env_mode app_domain caddy_address frontend_origin cookie_secure
  if [ "$mode" = "2" ]; then
    local ip_input=""
    read -r -p "IP pública de la VPS [${detected_ip:-tu-ip-publica}]: " ip_input
    ip_input="${ip_input:-$detected_ip}"
    if [ -z "$ip_input" ]; then
      echo "Error: se requiere una IP pública válida." >&2
      exit 1
    fi
    env_mode="production"
    app_domain="$ip_input"
    caddy_address=":80"
    frontend_origin="http://${ip_input}"
    cookie_secure="false"
    warn "Modo HTTP temporal: COOKIE_SECURE=false. Activá dominio HTTPS y COOKIE_SECURE=true cuanto antes."
  else
    local domain_input=""
    read -r -p "Dominio apuntando a esta VPS [pag.ar]: " domain_input
    domain_input="${domain_input:-pag.ar}"
    env_mode="production"
    app_domain="$domain_input"
    caddy_address="$domain_input"
    frontend_origin="https://${domain_input}"
    cookie_secure="true"
  fi

  local allow_reg="true"
  if ! ask_yes_no "¿Habilitar registro público de usuarios (/register)?" "S"; then
    allow_reg="false"
  fi

  local sentry_dsn="" vite_sentry_dsn=""
  read -r -p "SENTRY_DSN backend (opcional, Enter para omitir): " sentry_dsn
  read -r -p "VITE_SENTRY_DSN frontend (opcional, Enter para omitir): " vite_sentry_dsn

  local pg_password jwt_secret csrf_secret cron_secret backup_key
  pg_password="$(openssl rand -hex 24)"
  jwt_secret="$(openssl rand -hex 32)"
  csrf_secret="$(openssl rand -hex 32)"
  cron_secret="$(openssl rand -hex 32)"
  backup_key="$(openssl rand -hex 32)"

  umask 077
  cat > "$env_file" <<EOF
ENV=${env_mode}
APP_DOMAIN=${app_domain}
CADDY_ADDRESS=${caddy_address}
FRONTEND_ORIGIN=${frontend_origin}
VITE_SITE_URL=${frontend_origin}
TRUSTED_PROXY_HOPS=1
COOKIE_SECURE=${cookie_secure}
TIMEZONE=America/Argentina/Buenos_Aires

POSTGRES_USER=pagar
POSTGRES_PASSWORD=${pg_password}
POSTGRES_DB=pagar
DATABASE_URL=postgresql+psycopg://pagar:${pg_password}@postgres:5432/pagar

JWT_SECRET=${jwt_secret}
CSRF_SECRET=${csrf_secret}
CRON_SECRET=${cron_secret}

ALLOW_PUBLIC_REGISTRATION=${allow_reg}

ACCESS_TOKEN_EXPIRE_MINUTES=15
REFRESH_TOKEN_EXPIRE_DAYS=30
LOGIN_MAX_ATTEMPTS=5
LOGIN_LOCK_MINUTES=15
CSV_MAX_ROWS=1000
CSV_MAX_FILE_BYTES=2097152

SENTRY_DSN=${sentry_dsn}
VITE_SENTRY_DSN=${vite_sentry_dsn}
BACKUP_ENCRYPTION_KEY=${backup_key}
EOF
  chmod 600 "$env_file"
  log "Archivo $env_file creado con secretos aleatorios seguros (permisos 600)."
}

start_stack() {
  local app_dir="$1"
  log "Compilando e iniciando contenedores de producción..."
  run_docker compose -f "$app_dir/docker-compose.prod.yml" --env-file "$app_dir/.env.prod" up -d --build --wait
  run_docker compose -f "$app_dir/docker-compose.prod.yml" --env-file "$app_dir/.env.prod" ps
}

check_health() {
  local app_dir="$1"
  log "Verificando salud interna de API y PostgreSQL..."
  run_docker compose -f "$app_dir/docker-compose.prod.yml" --env-file "$app_dir/.env.prod" exec -T backend \
    python -c "import urllib.request; print('health:', urllib.request.urlopen('http://127.0.0.1:8000/api/v1/health').read().decode()); print('database:', urllib.request.urlopen('http://127.0.0.1:8000/api/v1/health/database').read().decode())"
}

seed_admin_and_rates() {
  local app_dir="$1"
  if ask_yes_no "¿Querés crear el usuario administrador inicial ahora?" "S"; then
    local admin_name="" admin_email="" admin_pass="" admin_pass2="" admin_prov=""
    read -r -p "Nombre del administrador: " admin_name
    read -r -p "Email del administrador: " admin_email
    while true; do
      read -r -s -p "Contraseña (mín. 8 caracteres): " admin_pass
      echo ""
      if [ "${#admin_pass}" -lt 8 ]; then
        warn "La contraseña debe tener al menos 8 caracteres."
        continue
      fi
      read -r -s -p "Confirmá la contraseña: " admin_pass2
      echo ""
      if [ "$admin_pass" != "$admin_pass2" ]; then
        warn "Las contraseñas no coinciden."
        continue
      fi
      break
    done
    read -r -p "Código de provincia IIBB [AR-C]: " admin_prov
    admin_prov="${admin_prov:-AR-C}"

    if ! printf '%s\n' "$admin_pass" | run_docker compose -f "$app_dir/docker-compose.prod.yml" --env-file "$app_dir/.env.prod" exec -T \
      -e ADMIN_NAME="$admin_name" \
      -e ADMIN_EMAIL="$admin_email" \
      -e ADMIN_PROVINCE="$admin_prov" \
      backend sh -c 'IFS= read -r ADMIN_PASSWORD; export ADMIN_PASSWORD; exec /app/.venv/bin/python -m app.jobs.create_admin'; then
      warn "No se creó el administrador (posiblemente el email ya exista). Podés reintentarlo manualmente luego."
    fi
  fi

  log "Ejecutando sincronización inicial de cotizaciones BNA..."
  if ! run_docker compose -f "$app_dir/docker-compose.prod.yml" --env-file "$app_dir/.env.prod" exec -T \
    backend /app/.venv/bin/python -m app.jobs.sync_rates; then
    warn "No se pudo sincronizar BNA ahora mismo. El cron reintentará automáticamente."
  fi
}

harden_ssh_and_host() {
  if ! ask_yes_no "¿Aplicar hardening de host (unattended-upgrades, fail2ban y SSH solo con llave)?" "S"; then
    return
  fi

  log "Instalando unattended-upgrades y fail2ban..."
  $SUDO env DEBIAN_FRONTEND=noninteractive apt-get install -y unattended-upgrades fail2ban
  $SUDO systemctl enable --now fail2ban >/dev/null 2>&1 || true

  local auth_keys="${HOME}/.ssh/authorized_keys"
  if [ -s "$auth_keys" ]; then
    log "Aplicando configuración segura de SSH en /etc/ssh/sshd_config.d/99-pagar-hardening.conf..."
    $SUDO install -d -m 0755 /etc/ssh/sshd_config.d
    cat <<'EOF' | $SUDO tee /etc/ssh/sshd_config.d/99-pagar-hardening.conf >/dev/null
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
EOF
    if $SUDO sshd -t; then
      $SUDO systemctl reload ssh || $SUDO systemctl reload sshd || true
      log "SSH endurecido correctamente."
    else
      $SUDO rm -f /etc/ssh/sshd_config.d/99-pagar-hardening.conf
      warn "sshd -t falló; se revirtió el archivo de hardening para evitar bloqueo."
    fi
  else
    warn "No se encontró ${auth_keys} con llaves públicas; se omitió deshabilitar PasswordAuthentication para evitar bloqueo."
  fi
}

install_cron_jobs() {
  if ! ask_yes_no "¿Instalar cron automático (cotizaciones BNA + recurrentes + backup semanal cifrado)?" "S"; then
    return
  fi

  local app_dir="$1"
  log "Configurando crontab del usuario '$USER'..."
  chmod +x "$app_dir/scripts/vps_backup.sh"

  local docker_prefix="docker"
  if [ -n "$SUDO" ] && ! id -nG "$USER" | grep -qw docker; then
    docker_prefix="sudo docker"
  fi

  local sync_line="0 18,22 * * 1-5 cd ${app_dir} && ${docker_prefix} compose -f docker-compose.prod.yml --env-file .env.prod exec -T backend /app/.venv/bin/python -m app.jobs.sync_rates >> ${HOME}/pagar-sync.log 2>&1 # pagar:sync-rates"
  local recurring_line="0 12 * * * cd ${app_dir} && ${docker_prefix} compose -f docker-compose.prod.yml --env-file .env.prod exec -T backend /app/.venv/bin/python -m app.jobs.process_recurring >> ${HOME}/pagar-recurring.log 2>&1 # pagar:process-recurring"
  local cleanup_line="30 4 * * 0 cd ${app_dir} && ${docker_prefix} compose -f docker-compose.prod.yml --env-file .env.prod exec -T backend /app/.venv/bin/python -m app.jobs.cleanup_auth >> ${HOME}/pagar-cleanup.log 2>&1 # pagar:cleanup-auth"
  local backup_line="0 4 * * 0 APP_DIR=${app_dir} BACKUP_DIR=${HOME}/pagar-backups sh ${app_dir}/scripts/vps_backup.sh >> ${HOME}/pagar-backup.log 2>&1 # pagar:weekly-backup"

  local existing
  existing="$(crontab -l 2>/dev/null | grep -v '# pagar:sync-rates' | grep -v '# pagar:process-recurring' | grep -v '# pagar:cleanup-auth' | grep -v '# pagar:weekly-backup' || true)"
  {
    if [ -n "$existing" ]; then
      printf '%s\n' "$existing"
    fi
    printf '%s\n' "$sync_line"
    printf '%s\n' "$recurring_line"
    printf '%s\n' "$cleanup_line"
    printf '%s\n' "$backup_line"
  } | crontab -

  log "Cron instalado correctamente."
}

print_summary() {
  local app_dir="$1"
  local frontend_origin caddy_address
  frontend_origin="$(grep '^FRONTEND_ORIGIN=' "$app_dir/.env.prod" | cut -d= -f2-)"
  caddy_address="$(grep '^CADDY_ADDRESS=' "$app_dir/.env.prod" | cut -d= -f2-)"

  echo ""
  echo "================================================================"
  echo "  pag.ar quedó instalado y corriendo en Docker"
  echo "================================================================"
  echo "  URL:              ${frontend_origin}"
  echo "  Directorio:       ${app_dir}"
  echo "  Env producción:   ${app_dir}/.env.prod  (guardá BACKUP_ENCRYPTION_KEY en lugar seguro)"
  echo "  Backups locales:  ${HOME}/pagar-backups"
  echo "  Actualizar app:   bash ${app_dir}/scripts/setup_oracle_vps.sh --update"
  echo "  Ver logs:         docker compose -f ${app_dir}/docker-compose.prod.yml --env-file ${app_dir}/.env.prod logs -f"
  echo ""
  echo "  Recordatorio final en Oracle Cloud Console:"
  echo "   1. VCN -> Subnet -> Default Security List -> Ingress Rules:"
  echo "      TCP 80 (0.0.0.0/0), TCP 443 (0.0.0.0/0) y opcional UDP 443."
  if [ "$caddy_address" != ":80" ]; then
    echo "   2. DNS: creá el registro A de '${caddy_address}' apuntando a la IP pública de esta VPS."
  fi
  echo "================================================================"
}

main() {
  local app_dir
  app_dir="$(resolve_app_dir)"

  if [ "${1:-}" = "--update" ]; then
    if [ ! -f "$app_dir/.env.prod" ]; then
      echo "Error: no se encontró $app_dir/.env.prod. Ejecutá el script sin --update primero." >&2
      exit 1
    fi
    clone_or_update_repo "$app_dir"
    start_stack "$app_dir"
    check_health "$app_dir"
    log "Actualización completada."
    exit 0
  fi

  log "Iniciando instalación de pag.ar en Oracle Cloud VPS ($(uname -m), $(nproc) CPU)..."
  ensure_swap_if_low_ram
  install_dependencies_and_docker
  harden_ssh_and_host
  configure_firewall
  clone_or_update_repo "$app_dir"
  generate_env_prod "$app_dir"
  start_stack "$app_dir"
  check_health "$app_dir"
  seed_admin_and_rates "$app_dir"
  install_cron_jobs "$app_dir"
  print_summary "$app_dir"
}

main "$@"
