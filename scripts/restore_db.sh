#!/bin/sh
set -eu

if [ "$#" -lt 1 ]; then
  echo "Usage: sh scripts/restore_db.sh <backup_file> [target_database_url]" >&2
  exit 1
fi

BACKUP_FILE="$1"
TARGET_URL="${2:-${TARGET_DATABASE_URL:-${DATABASE_URL:-}}}"

if [ ! -s "$BACKUP_FILE" ]; then
  echo "Error: backup file not found or empty: $BACKUP_FILE" >&2
  exit 1
fi

if [ -z "$TARGET_URL" ]; then
  echo "Error: target database URL is required (arg 2, TARGET_DATABASE_URL, or DATABASE_URL)." >&2
  exit 1
fi

normalize_url() {
  printf '%s' "$1" | sed -e 's|^postgresql+psycopg://|postgresql://|' -e 's|^postgres://|postgresql://|'
}

PG_URL="$(normalize_url "$TARGET_URL")"
RESTORE_FILE="$BACKUP_FILE"
TEMP_FILE=""

cleanup() {
  if [ -n "$TEMP_FILE" ] && [ -f "$TEMP_FILE" ]; then
    rm -f "$TEMP_FILE"
  fi
}
trap cleanup EXIT INT TERM

case "$BACKUP_FILE" in
  *.enc)
    if [ -z "${BACKUP_ENCRYPTION_KEY:-}" ]; then
      echo "Error: BACKUP_ENCRYPTION_KEY is required to decrypt $BACKUP_FILE." >&2
      exit 1
    fi
    if ! command -v openssl >/dev/null 2>&1; then
      echo "Error: openssl is required to decrypt $BACKUP_FILE." >&2
      exit 1
    fi
    TEMP_FILE="$(mktemp)"
    openssl enc -d -aes-256-cbc -pbkdf2 \
      -in "$BACKUP_FILE" \
      -out "$TEMP_FILE" \
      -pass env:BACKUP_ENCRYPTION_KEY
    RESTORE_FILE="$TEMP_FILE"
    ;;
esac

pg_restore \
  --clean \
  --if-exists \
  --no-owner \
  --no-privileges \
  --exit-on-error \
  --dbname "$PG_URL" \
  "$RESTORE_FILE"

echo "Restore completed successfully into target database."
