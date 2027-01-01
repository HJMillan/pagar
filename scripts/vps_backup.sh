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

if [ "$(printf '%s' "${BACKUP_ENCRYPTION_KEY:-}" | wc -c)" -lt 32 ]; then
  echo "Error: BACKUP_ENCRYPTION_KEY must have at least 32 characters in $ENV_FILE. No backup was made." >&2
  exit 1
fi

POSTGRES_USER="${POSTGRES_USER:-pagar}"
POSTGRES_DB="${POSTGRES_DB:-pagar}"

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

TIMESTAMP="$(date -u +%Y%m%d_%H%M%SZ)"
DUMP_PATH="${BACKUP_DIR}/pagar_${TIMESTAMP}.dump"

cleanup() {
  rm -f "$DUMP_PATH"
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

FINAL_PATH="${DUMP_PATH}.enc"
openssl enc -aes-256-cbc -pbkdf2 -iter "$PBKDF2_ITER" -salt \
  -in "$DUMP_PATH" \
  -out "$FINAL_PATH" \
  -pass env:BACKUP_ENCRYPTION_KEY
rm -f "$DUMP_PATH"

if [ ! -s "$FINAL_PATH" ]; then
  echo "Error: final backup file is missing or empty: $FINAL_PATH" >&2
  exit 1
fi

chmod 600 "$FINAL_PATH"

find "$BACKUP_DIR" -type f \( -name "pagar_*.dump" -o -name "pagar_*.dump.enc" \) -mtime "+$RETENTION_DAYS" -delete

printf '%s\n' "$FINAL_PATH"
