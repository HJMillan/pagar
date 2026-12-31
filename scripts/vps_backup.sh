#!/bin/sh
set -eu

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
APP_DIR="${APP_DIR:-$(cd "$SCRIPT_DIR/.." && pwd)}"
ENV_FILE="${ENV_FILE:-$APP_DIR/.env.prod}"
COMPOSE_FILE="${COMPOSE_FILE:-$APP_DIR/docker-compose.prod.yml}"
BACKUP_DIR="${BACKUP_DIR:-$HOME/pagar-backups}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
PBKDF2_ITER="${BACKUP_PBKDF2_ITER:-600000}"

if [ ! -f "$ENV_FILE" ]; then
  echo "Error: env file not found: $ENV_FILE" >&2
  exit 1
fi

if [ ! -f "$COMPOSE_FILE" ]; then
  echo "Error: compose file not found: $COMPOSE_FILE" >&2
  exit 1
fi

set -a
# shellcheck disable=SC1090
. "$ENV_FILE"
set +a

POSTGRES_USER="${POSTGRES_USER:-pagar}"
POSTGRES_DB="${POSTGRES_DB:-pagar}"

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

TIMESTAMP="$(date -u +%Y%m%d_%H%M%SZ)"
DUMP_PATH="${BACKUP_DIR}/pagar_${TIMESTAMP}.dump"

cleanup() {
  if [ -f "$DUMP_PATH" ] && [ "${KEEP_PLAIN_DUMP:-0}" != "1" ]; then
    rm -f "$DUMP_PATH"
  fi
}
trap cleanup EXIT INT TERM

if docker info >/dev/null 2>&1; then
  docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" exec -T postgres \
    pg_dump --format=custom --no-owner --no-privileges -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
    > "$DUMP_PATH"
else
  sudo docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" exec -T postgres \
    pg_dump --format=custom --no-owner --no-privileges -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
    > "$DUMP_PATH"
fi

if [ ! -s "$DUMP_PATH" ]; then
  echo "Error: generated dump is empty: $DUMP_PATH" >&2
  exit 1
fi

FINAL_PATH="$DUMP_PATH"
if [ -n "${BACKUP_ENCRYPTION_KEY:-}" ]; then
  ENC_PATH="${DUMP_PATH}.enc"
  openssl enc -aes-256-cbc -pbkdf2 -iter "$PBKDF2_ITER" -salt \
    -in "$DUMP_PATH" \
    -out "$ENC_PATH" \
    -pass env:BACKUP_ENCRYPTION_KEY
  rm -f "$DUMP_PATH"
  FINAL_PATH="$ENC_PATH"
else
  KEEP_PLAIN_DUMP=1
fi

if [ ! -s "$FINAL_PATH" ]; then
  echo "Error: final backup file is missing or empty: $FINAL_PATH" >&2
  exit 1
fi

chmod 600 "$FINAL_PATH"

find "$BACKUP_DIR" -type f \( -name "pagar_*.dump" -o -name "pagar_*.dump.enc" \) -mtime "+$RETENTION_DAYS" -delete

printf '%s\n' "$FINAL_PATH"
