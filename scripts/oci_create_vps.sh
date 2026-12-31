#!/usr/bin/env bash
set -euo pipefail

SETUP_SCRIPT_URL="${SETUP_SCRIPT_URL:-https://raw.githubusercontent.com/HJMillan/pagar/main/scripts/setup_oracle_vps.sh}"
SETUP_SCRIPT_SHA256="${SETUP_SCRIPT_SHA256:-}"
SSH_KEY_PATH="${SSH_KEY_PATH:-$HOME/.ssh/pagar_oracle}"

validate_setup_url() {
  if [[ ! "$SETUP_SCRIPT_URL" =~ ^https://[A-Za-z0-9._:/-]+$ ]]; then
    echo "Error: SETUP_SCRIPT_URL inválida (solo se permite HTTPS sin caracteres especiales)." >&2
    exit 1
  fi
}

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

require_cmd() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "Error: falta el comando '$1'. Ejecutá este script dentro de Oracle Cloud Shell (ícono >_)." >&2
    exit 1
  fi
}

check_prereqs() {
  require_cmd oci
  require_cmd jq
  require_cmd ssh
  require_cmd ssh-keygen

  COMPARTMENT_ID="${COMPARTMENT_ID:-${OCI_TENANCY:-}}"
  if [ -z "$COMPARTMENT_ID" ]; then
    COMPARTMENT_ID="$(oci iam tenancy get --tenancy-id "${OCI_CLI_TENANCY_ID:-}" --query 'data.id' --raw-output 2>/dev/null || true)"
  fi
  if [ -z "$COMPARTMENT_ID" ]; then
    echo "Error: no se detectó OCI_TENANCY. Ejecutá este script dentro de Oracle Cloud Shell o exportá COMPARTMENT_ID." >&2
    exit 1
  fi

  REGION_DISPLAY="${OCI_REGION:-$(oci iam region-subscription list --query 'data[?"is-home-region"]."region-name" | [0]' --raw-output 2>/dev/null || echo "desconocida")}"
  log "Oracle Cloud Shell listo (región: ${REGION_DISPLAY})"
}

ensure_ssh_key() {
  mkdir -p "$(dirname "$SSH_KEY_PATH")"
  chmod 700 "$(dirname "$SSH_KEY_PATH")"
  if [ ! -f "$SSH_KEY_PATH" ] || [ ! -f "${SSH_KEY_PATH}.pub" ]; then
    log "Generando par de llaves SSH ed25519 en ${SSH_KEY_PATH}..."
    if [ -n "${SSH_KEY_PASSPHRASE:-}" ]; then
      ssh-keygen -t ed25519 -N "$SSH_KEY_PASSPHRASE" -f "$SSH_KEY_PATH" -C "pagar-oracle-vps" >/dev/null
    else
      ssh-keygen -t ed25519 -f "$SSH_KEY_PATH" -C "pagar-oracle-vps"
    fi
    chmod 600 "$SSH_KEY_PATH"
    chmod 644 "${SSH_KEY_PATH}.pub"
  else
    log "Usando llave SSH existente: ${SSH_KEY_PATH}"
  fi
}

select_or_create_public_subnet() {
  log "Buscando VCN y subnet pública en el compartment..."
  local vcns_json
  vcns_json="$(oci network vcn list --compartment-id "$COMPARTMENT_ID" --lifecycle-state AVAILABLE --output json)"

  local candidates=""
  local vcn_count
  vcn_count="$(echo "$vcns_json" | jq '.data | length')"

  if [ "$vcn_count" -gt 0 ]; then
    local vcn_ids
    vcn_ids="$(echo "$vcns_json" | jq -r '.data[].id')"
    while IFS= read -r vcn_id; do
      [ -z "$vcn_id" ] && continue
      local vcn_name subnets_json pub_id pub_name
      vcn_name="$(echo "$vcns_json" | jq -r --arg id "$vcn_id" '.data[] | select(.id == $id) | ."display-name"')"
      subnets_json="$(oci network subnet list --compartment-id "$COMPARTMENT_ID" --vcn-id "$vcn_id" --lifecycle-state AVAILABLE --output json)"
      pub_id="$(echo "$subnets_json" | jq -r '.data[] | select(."prohibit-public-ip-on-vnic" == false) | .id' | head -n 1)"
      if [ -n "$pub_id" ]; then
        pub_name="$(echo "$subnets_json" | jq -r --arg id "$pub_id" '.data[] | select(.id == $id) | ."display-name"')"
        candidates+="${vcn_id}|${vcn_name}|${pub_id}|${pub_name}"$'\n'
      fi
    done <<< "$vcn_ids"
  fi

  if [ -n "$candidates" ]; then
    local lines=()
    while IFS= read -r line; do
      [ -n "$line" ] && lines+=("$line")
    done <<< "$candidates"

    local chosen="${lines[0]}"
    if [ "${#lines[@]}" -gt 1 ]; then
      echo ""
      echo "Se encontraron varias subnets públicas:"
      local i=1
      for entry in "${lines[@]}"; do
        IFS='|' read -r _ vname _ sname <<< "$entry"
        echo "  ${i}) VCN: ${vname} / Subnet: ${sname}"
        i=$((i + 1))
      done
      local pick=""
      read -r -p "Elegí una opción [1-${#lines[@]}] (default 1): " pick
      pick="${pick:-1}"
      chosen="${lines[$((pick - 1))]}"
    fi

    IFS='|' read -r VCN_ID VCN_NAME SUBNET_ID SUBNET_NAME <<< "$chosen"
    log "Usando VCN '${VCN_NAME}' / subnet pública '${SUBNET_NAME}'."
    return
  fi

  log "No se encontró subnet pública. Creando red vcn-pagar (10.0.0.0/16) con salida a internet..."
  VCN_ID="$(oci network vcn create \
    --compartment-id "$COMPARTMENT_ID" \
    --display-name "vcn-pagar" \
    --cidr-block "10.0.0.0/16" \
    --dns-label "vcnpagar" \
    --wait-for-state AVAILABLE \
    --query 'data.id' --raw-output)"

  local igw_id rt_id
  igw_id="$(oci network internet-gateway create \
    --compartment-id "$COMPARTMENT_ID" \
    --vcn-id "$VCN_ID" \
    --display-name "igw-pagar" \
    --is-enabled true \
    --wait-for-state AVAILABLE \
    --query 'data.id' --raw-output)"

  rt_id="$(oci network vcn get --vcn-id "$VCN_ID" --query 'data."default-route-table-id"' --raw-output)"
  oci network route-table update \
    --rt-id "$rt_id" \
    --route-rules "[{\"destination\":\"0.0.0.0/0\",\"destinationType\":\"CIDR_BLOCK\",\"networkEntityId\":\"${igw_id}\"}]" \
    --force >/dev/null

  SUBNET_ID="$(oci network subnet create \
    --compartment-id "$COMPARTMENT_ID" \
    --vcn-id "$VCN_ID" \
    --display-name "subnet-pagar-public" \
    --cidr-block "10.0.1.0/24" \
    --dns-label "public" \
    --route-table-id "$rt_id" \
    --prohibit-public-ip-on-vnic false \
    --wait-for-state AVAILABLE \
    --query 'data.id' --raw-output)"

  VCN_NAME="vcn-pagar"
  SUBNET_NAME="subnet-pagar-public"
  log "Red pública creada correctamente."
}

ensure_security_list_ports() {
  log "Verificando reglas de entrada (80/tcp, 443/tcp, 443/udp) en Security List..."
  local sl_id
  sl_id="$(oci network subnet get --subnet-id "$SUBNET_ID" --query 'data."security-list-ids"[0]' --raw-output)"
  local current_rules
  current_rules="$(oci network security-list get --security-list-id "$sl_id" --query 'data."ingress-security-rules"' --output json)"

  local merged_rules
  merged_rules="$(echo "$current_rules" | jq '
    def has_tcp(port):
      any(.[]; .protocol == "6" and .source == "0.0.0.0/0" and (."tcp-options"."destination-port-range".min == port and ."tcp-options"."destination-port-range".max == port));
    def has_udp(port):
      any(.[]; .protocol == "17" and .source == "0.0.0.0/0" and (."udp-options"."destination-port-range".min == port and ."udp-options"."destination-port-range".max == port));
    .
    + (if has_tcp(80) then [] else [{
        "description": "pag.ar HTTP (Let'\''s Encrypt / Caddy)",
        "is-stateless": false,
        "protocol": "6",
        "source": "0.0.0.0/0",
        "source-type": "CIDR_BLOCK",
        "tcp-options": {"destination-port-range": {"min": 80, "max": 80}}
      }] end)
    + (if has_tcp(443) then [] else [{
        "description": "pag.ar HTTPS (Caddy)",
        "is-stateless": false,
        "protocol": "6",
        "source": "0.0.0.0/0",
        "source-type": "CIDR_BLOCK",
        "tcp-options": {"destination-port-range": {"min": 443, "max": 443}}
      }] end)
    + (if has_udp(443) then [] else [{
        "description": "pag.ar HTTP/3 (Caddy)",
        "is-stateless": false,
        "protocol": "17",
        "source": "0.0.0.0/0",
        "source-type": "CIDR_BLOCK",
        "udp-options": {"destination-port-range": {"min": 443, "max": 443}}
      }] end)
  ')"

  local old_len new_len
  old_len="$(echo "$current_rules" | jq 'length')"
  new_len="$(echo "$merged_rules" | jq 'length')"

  if [ "$new_len" -gt "$old_len" ]; then
    oci network security-list update \
      --security-list-id "$sl_id" \
      --ingress-security-rules "$merged_rules" \
      --force >/dev/null
    log "Se agregaron $((new_len - old_len)) reglas nuevas (SSH puerto 22 preservado)."
  else
    log "Los puertos 80/tcp, 443/tcp y 443/udp ya estaban habilitados."
  fi
}

find_ubuntu_image() {
  local shape="$1"
  local images_json img_id
  images_json="$(oci compute image list \
    --compartment-id "$COMPARTMENT_ID" \
    --operating-system "Canonical Ubuntu" \
    --operating-system-version "24.04" \
    --shape "$shape" \
    --sort-by TIMECREATED \
    --sort-order DESC \
    --limit 10 \
    --output json)"

  img_id="$(echo "$images_json" | jq -r '.data[] | select(."display-name" | test("Minimal"; "i") | not) | .id' | head -n 1)"
  if [ -z "$img_id" ]; then
    img_id="$(echo "$images_json" | jq -r '.data[0].id // empty')"
  fi
  printf '%s\n' "$img_id"
}

INSTANCE_ID=""
SELECTED_SHAPE=""

try_launch() {
  local ad="$1"
  local shape="$2"
  local ocpus="$3"
  local mem_gb="$4"
  local image_id="$5"

  local shape_label="$shape"
  local shape_args=()
  if [ "$shape" = "VM.Standard.A1.Flex" ]; then
    shape_label="${shape} (${ocpus} OCPU / ${mem_gb} GB)"
    shape_args=(--shape-config "{\"ocpus\":${ocpus},\"memoryInGBs\":${mem_gb}}")
  fi

  log "Intentando crear '${VM_NAME}' en ${ad} con ${shape_label}..."
  local output=""
  local rc=0
  set +e
  output="$(oci compute instance launch \
    --compartment-id "$COMPARTMENT_ID" \
    --availability-domain "$ad" \
    --display-name "$VM_NAME" \
    --shape "$shape" \
    ${shape_args[@]+"${shape_args[@]}"} \
    --image-id "$image_id" \
    --subnet-id "$SUBNET_ID" \
    --assign-public-ip true \
    --ssh-authorized-keys-file "${SSH_KEY_PATH}.pub" \
    --output json 2>&1)"
  rc=$?
  set -e

  if [ "$rc" -eq 0 ]; then
    INSTANCE_ID="$(echo "$output" | jq -r '.data.id')"
    SELECTED_SHAPE="$shape_label"
    log "Instancia creada: ${INSTANCE_ID} (${SELECTED_SHAPE})"
    return 0
  fi

  if echo "$output" | grep -qiE "Out of host capacity|Out of capacity|InternalError|LimitExceeded"; then
    local reason
    reason="$(echo "$output" | grep -oE '"(code|message)"[[:space:]]*:[[:space:]]*"[^"]*"' | paste -sd ' | ' - || true)"
    warn "Sin capacidad disponible en ${ad} para ${shape_label} (${reason:-sin detalle}). Probando siguiente opción..."
    return 1
  fi

  echo "Error inesperado al crear la instancia:" >&2
  echo "$output" >&2
  exit 1
}

launch_vm() {
  echo ""
  read -r -p "Nombre de la VM [pagar-vps]: " VM_NAME
  VM_NAME="${VM_NAME:-pagar-vps}"

  echo ""
  echo "Estrategia ante posible falta de cupo ('Out of host capacity'):"
  echo "  1) Ampere A1.Flex (2 OCPU/12 GB -> 1 OCPU/6 GB en todos los AD) con fallback a AMD E2.1.Micro [Recomendado]"
  echo "  2) Solo Ampere A1.Flex reintentando cada 60s hasta conseguir cupo (Ctrl+C para cancelar)"
  echo "  3) Directo AMD E2.1.Micro (1 OCPU / 1 GB RAM, cupo inmediato)"
  echo "  4) Reintentar Ampere A1.Flex y AMD E2.1.Micro cada 60s hasta conseguir cupo (Ctrl+C para cancelar)"
  local strategy=""
  read -r -p "Elegí una opción [1/2/3/4] (default 1): " strategy
  strategy="${strategy:-1}"

  local ads=()
  while IFS= read -r ad; do
    [ -n "$ad" ] && ads+=("$ad")
  done < <(oci iam availability-domain list --compartment-id "$COMPARTMENT_ID" --query 'data[].name' --output json | jq -r '.[]')

  if [ "${#ads[@]}" -eq 0 ]; then
    echo "Error: no se pudieron obtener Availability Domains." >&2
    exit 1
  fi

  local a1_image="" e2_image=""
  if [ "$strategy" != "3" ]; then
    a1_image="$(find_ubuntu_image "VM.Standard.A1.Flex")"
  fi
  if [ "$strategy" != "2" ]; then
    e2_image="$(find_ubuntu_image "VM.Standard.E2.1.Micro")"
  fi

  if [ "$strategy" = "1" ]; then
    if [ -n "$a1_image" ]; then
      for spec in "2:12" "1:6"; do
        local ocpus="${spec%%:*}"
        local mem="${spec##*:}"
        for ad in "${ads[@]}"; do
          if try_launch "$ad" "VM.Standard.A1.Flex" "$ocpus" "$mem" "$a1_image"; then
            return
          fi
        done
      done
    else
      warn "No se encontró imagen Ubuntu 24.04 para Ampere A1.Flex; pasando a AMD E2.1.Micro."
    fi

    if [ -n "$e2_image" ]; then
      for ad in "${ads[@]}"; do
        if try_launch "$ad" "VM.Standard.E2.1.Micro" "1" "1" "$e2_image"; then
          return
        fi
      done
    fi
    echo "Error: no hubo capacidad disponible en ningún AD/shape en este momento." >&2
    exit 1
  elif [ "$strategy" = "2" ]; then
    if [ -z "$a1_image" ]; then
      echo "Error: no se encontró imagen Ubuntu 24.04 para VM.Standard.A1.Flex." >&2
      exit 1
    fi
    local attempt=1
    while true; do
      echo "Intento #${attempt} buscando cupo Ampere A1.Flex..."
      for spec in "2:12" "1:6"; do
        local ocpus="${spec%%:*}"
        local mem="${spec##*:}"
        for ad in "${ads[@]}"; do
          if try_launch "$ad" "VM.Standard.A1.Flex" "$ocpus" "$mem" "$a1_image"; then
            return
          fi
        done
      done
      attempt=$((attempt + 1))
      warn "Sin cupo por ahora. Reintentando en 60 segundos (Ctrl+C para cancelar)..."
      sleep 60
    done
  elif [ "$strategy" = "4" ]; then
    local attempt=1
    while true; do
      echo "Intento #${attempt} buscando cupo en Ampere A1.Flex y AMD E2.1.Micro..."
      if [ -n "$a1_image" ]; then
        for spec in "2:12" "1:6"; do
          local ocpus="${spec%%:*}"
          local mem="${spec##*:}"
          for ad in "${ads[@]}"; do
            if try_launch "$ad" "VM.Standard.A1.Flex" "$ocpus" "$mem" "$a1_image"; then
              return
            fi
          done
        done
      fi
      if [ -n "$e2_image" ]; then
        for ad in "${ads[@]}"; do
          if try_launch "$ad" "VM.Standard.E2.1.Micro" "1" "1" "$e2_image"; then
            return
          fi
        done
      fi
      attempt=$((attempt + 1))
      warn "Sin cupo por ahora. Reintentando en 60 segundos (Ctrl+C para cancelar)..."
      sleep 60
    done
  else
    if [ -z "$e2_image" ]; then
      echo "Error: no se encontró imagen Ubuntu 24.04 para VM.Standard.E2.1.Micro." >&2
      exit 1
    fi
    for ad in "${ads[@]}"; do
      if try_launch "$ad" "VM.Standard.E2.1.Micro" "1" "1" "$e2_image"; then
        return
      fi
    done
    echo "Error: no hubo capacidad disponible para AMD E2.1.Micro en este momento." >&2
    exit 1
  fi
}

wait_for_public_ip_and_ssh() {
  log "Esperando que '${VM_NAME}' pase a estado RUNNING..."
  local state=""
  while true; do
    state="$(oci compute instance get --instance-id "$INSTANCE_ID" --query 'data."lifecycle-state"' --raw-output)"
    if [ "$state" = "RUNNING" ]; then
      break
    fi
    printf '.'
    sleep 5
  done
  echo ""

  PUBLIC_IP="$(oci compute instance list-vnics --instance-id "$INSTANCE_ID" --query 'data[0]."public-ip"' --raw-output)"
  if [ -z "$PUBLIC_IP" ] || [ "$PUBLIC_IP" = "null" ]; then
    echo "Error: la instancia arrancó pero no tiene IP pública asignada." >&2
    exit 1
  fi

  log "VM lista! IP pública: ${PUBLIC_IP} (${SELECTED_SHAPE})"
  echo "  Llave SSH privada en Cloud Shell: ${SSH_KEY_PATH}"
  echo "  (Para bajarla a tu PC: menú engranaje/tres puntos de Cloud Shell -> Download -> ${SSH_KEY_PATH})"

  log "Esperando que SSH (puerto 22) esté disponible..."
  local ready=0
  for _ in $(seq 1 24); do
    if ssh -i "$SSH_KEY_PATH" \
      -o BatchMode=yes \
      -o StrictHostKeyChecking=accept-new \
      -o ConnectTimeout=5 \
      "ubuntu@${PUBLIC_IP}" true >/dev/null 2>&1; then
      ready=1
      break
    fi
    printf '.'
    sleep 5
  done
  echo ""

  if [ "$ready" -ne 1 ]; then
    warn "SSH aún no respondió. Cuando esté listo, entrá y corré:"
    echo "  ssh -i ${SSH_KEY_PATH} ubuntu@${PUBLIC_IP}"
    echo "  curl -fsSL ${SETUP_SCRIPT_URL} -o setup_oracle_vps.sh && bash setup_oracle_vps.sh"
    return
  fi

  if ask_yes_no "¿Querés instalar pag.ar automáticamente adentro de la VM ahora mismo?" "S"; then
    validate_setup_url
    ssh -t -i "$SSH_KEY_PATH" -o StrictHostKeyChecking=accept-new "ubuntu@${PUBLIC_IP}" \
      bash -s -- "$SETUP_SCRIPT_URL" "$SETUP_SCRIPT_SHA256" <<'REMOTE_EOF'
set -euo pipefail
script_url="$1"
script_sha256="${2:-}"
curl -fsSL "$script_url" -o setup_oracle_vps.sh
if [ -n "$script_sha256" ]; then
  printf '%s  setup_oracle_vps.sh\n' "$script_sha256" | sha256sum -c -
fi
exec bash setup_oracle_vps.sh
REMOTE_EOF
  else
    echo ""
    echo "Cuando quieras instalar pag.ar, ejecutá:"
    echo "  ssh -t -i ${SSH_KEY_PATH} ubuntu@${PUBLIC_IP} 'curl -fsSL ${SETUP_SCRIPT_URL} -o setup_oracle_vps.sh && bash setup_oracle_vps.sh'"
  fi
}

main() {
  check_prereqs
  ensure_ssh_key
  select_or_create_public_subnet
  ensure_security_list_ports
  launch_vm
  wait_for_public_ip_and_ssh
}

main "$@"
