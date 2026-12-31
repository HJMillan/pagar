#!/bin/sh
set -eu

FORCE_RESTORE="${CONFIRM_RESTORE:-0}"
if [ "${1:-}" = "--force" ]; then
  FORCE_RESTORE=1
  shift
fi

if [ "$#" -lt 1 ]; then
  echo "Usage: sh scripts/restore_db.sh [--force] <backup_file> [target_database_url]" >&2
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

# Move password out of process arguments (ps / /proc/<pid>/cmdline) into PGPASSWORD.
PG_PASS_EXTRACTED=""
PG_URL_SAFE="$PG_URL"
case "$PG_URL" in
  *://*:*@*)
    PG_SCHEME="${PG_URL%%://*}"
    PG_REST="${PG_URL#*://}"
    PG_AUTH="${PG_REST%%@*}"
    PG_HOST_PART="${PG_REST#*@}"
    PG_USER_PART="${PG_AUTH%%:*}"
    PG_PASS_EXTRACTED="${PG_AUTH#*:}"
    PG_URL_SAFE="${PG_SCHEME}://${PG_USER_PART}@${PG_HOST_PART}"
    ;;
esac

if [ "$FORCE_RESTORE" != "1" ]; then
  printf "ATENCION: esta accion reemplazara los datos existentes en %s.\n" "$PG_URL_SAFE" >&2
  printf "Escribi 'RESTORE' para confirmar: " >&2
  IFS= read -r REPLY
  if [ "$REPLY" != "RESTORE" ]; then
    echo "Restore cancelado." >&2
    exit 1
  fi
fi

RESTORE_FILE="$BACKUP_FILE"
TEMP_FILE=""
PBKDF2_ITER="${BACKUP_PBKDF2_ITER:-600000}"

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
    chmod 600 "$TEMP_FILE"
    openssl enc -d -aes-256-cbc -pbkdf2 -iter "$PBKDF2_ITER" \
      -in "$BACKUP_FILE" \
      -out "$TEMP_FILE" \
      -pass env:BACKUP_ENCRYPTION_KEY
    RESTORE_FILE="$TEMP_FILE"
    ;;
esac

if [ -n "$PG_PASS_EXTRACTED" ]; then
  PGPASSWORD="$PG_PASS_EXTRACTED" pg_restore \
    --clean \
    --if-exists \
    --no-owner \
    --no-privileges \
    --exit-on-error \
    --dbname "$PG_URL_SAFE" \
    "$RESTORE_FILE"
else
  pg_restore \
    --clean \
    --if-exists \
    --no-owner \
    --no-privileges \
    --exit-on-error \
    --dbname "$PG_URL_SAFE" \
    "$RESTORE_FILE"
fi

echo "Restore completed successfully into target database."
