#!/bin/sh
set -eu

if [ -z "${DATABASE_URL:-}" ]; then
  echo "Error: DATABASE_URL is required." >&2
  exit 1
fi

normalize_url() {
  printf '%s' "$1" | sed -e 's|^postgresql+psycopg://|postgresql://|' -e 's|^postgres://|postgresql://|'
}

PG_URL="$(normalize_url "$DATABASE_URL")"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
TIMESTAMP="$(date -u +%Y%m%d_%H%M%SZ)"
DUMP_PATH="${BACKUP_DIR}/pagar_${TIMESTAMP}.dump"

mkdir -p "$BACKUP_DIR"

pg_dump \
  --format=custom \
  --no-owner \
  --no-privileges \
  --file "$DUMP_PATH" \
  "$PG_URL"

FINAL_PATH="$DUMP_PATH"
if [ -n "${BACKUP_ENCRYPTION_KEY:-}" ]; then
  if ! command -v openssl >/dev/null 2>&1; then
    echo "Error: openssl is required when BACKUP_ENCRYPTION_KEY is set." >&2
    rm -f "$DUMP_PATH"
    exit 1
  fi
  ENC_PATH="${DUMP_PATH}.enc"
  openssl enc -aes-256-cbc -pbkdf2 -salt \
    -in "$DUMP_PATH" \
    -out "$ENC_PATH" \
    -pass env:BACKUP_ENCRYPTION_KEY
  rm -f "$DUMP_PATH"
  FINAL_PATH="$ENC_PATH"
fi

if [ ! -s "$FINAL_PATH" ]; then
  echo "Error: backup file is missing or empty: $FINAL_PATH" >&2
  exit 1
fi

printf '%s\n' "$FINAL_PATH"
