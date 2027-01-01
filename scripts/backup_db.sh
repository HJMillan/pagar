#!/bin/sh
set -eu
umask 077

if [ -z "${DATABASE_URL:-}" ]; then
  echo "Error: DATABASE_URL is required." >&2
  exit 1
fi

# Only for callers that encrypt the file themselves right away (.github/workflows/backup-db.yml).
if [ "${BACKUP_ALLOW_PLAINTEXT:-0}" != "1" ]; then
  if [ "$(printf '%s' "${BACKUP_ENCRYPTION_KEY:-}" | wc -c)" -lt 32 ]; then
    echo "Error: BACKUP_ENCRYPTION_KEY must have at least 32 characters. No backup was made." >&2
    exit 1
  fi
fi

normalize_url() {
  printf '%s' "$1" | sed -e 's|^postgresql+psycopg://|postgresql://|' -e 's|^postgres://|postgresql://|'
}

PG_URL="$(normalize_url "$DATABASE_URL")"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
PBKDF2_ITER="${BACKUP_PBKDF2_ITER:-600000}"
TIMESTAMP="$(date -u +%Y%m%d_%H%M%SZ)"
DUMP_PATH="${BACKUP_DIR}/pagar_${TIMESTAMP}.dump"
KEEP_PLAIN_DUMP=0

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

cleanup() {
  if [ -f "$DUMP_PATH" ] && [ "$KEEP_PLAIN_DUMP" != "1" ]; then
    rm -f "$DUMP_PATH"
  fi
}
trap cleanup EXIT INT TERM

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

if [ -n "$PG_PASS_EXTRACTED" ]; then
  PGPASSWORD="$PG_PASS_EXTRACTED" pg_dump \
    --format=custom \
    --no-owner \
    --no-privileges \
    --file "$DUMP_PATH" \
    "$PG_URL_SAFE"
else
  pg_dump \
    --format=custom \
    --no-owner \
    --no-privileges \
    --file "$DUMP_PATH" \
    "$PG_URL_SAFE"
fi

FINAL_PATH="$DUMP_PATH"
if [ -n "${BACKUP_ENCRYPTION_KEY:-}" ]; then
  if ! command -v openssl >/dev/null 2>&1; then
    echo "Error: openssl is required when BACKUP_ENCRYPTION_KEY is set." >&2
    exit 1
  fi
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
  echo "Error: backup file is missing or empty: $FINAL_PATH" >&2
  exit 1
fi

chmod 600 "$FINAL_PATH"
printf '%s\n' "$FINAL_PATH"
