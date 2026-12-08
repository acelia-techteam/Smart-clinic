#!/usr/bin/env bash
set -euo pipefail

if [ $# -lt 1 ]; then
  echo "Usage: $0 <backup_file.db|pg_dump_file.dump>"
  exit 1
fi

BACKUP_FILE="$1"
if [ ! -f "$BACKUP_FILE" ]; then
  echo "Backup file not found: $BACKUP_FILE"
  exit 1
fi

if [ -f "${BACKUP_FILE}.sha256" ]; then
  echo "[Smart Clinic OS] Verifying backup SHA-256 checksum..."
  # The checksum file names the backup without a directory, so verify from inside its folder.
  (cd "$(dirname "$BACKUP_FILE")" && sha256sum -c "$(basename "$BACKUP_FILE").sha256")
elif [ "${ALLOW_UNVERIFIED_RESTORE:-}" != "yes" ]; then
  echo "No checksum file ${BACKUP_FILE}.sha256. Set ALLOW_UNVERIFIED_RESTORE=yes to restore without verification." >&2
  exit 1
fi

confirm_overwrite() {
  [ "${CONFIRM_RESTORE:-}" = "yes" ] && return 0
  local answer=""
  read -r -p "This overwrites $1. Type 'yes' to continue: " answer || true
  if [ "$answer" != "yes" ]; then
    echo "Restore cancelled." >&2
    exit 1
  fi
}

if [[ "$BACKUP_FILE" == *.dump ]]; then
  PG_TARGET_URL="${PG_MIGRATE_URL:-${DATABASE_URL:-}}"
  : "${PG_TARGET_URL:?PG_MIGRATE_URL or DATABASE_URL environment variable required for PostgreSQL restore}"
  confirm_overwrite "the PostgreSQL database in PG_MIGRATE_URL / DATABASE_URL"
  pg_restore --clean --if-exists --no-owner --no-privileges -d "$PG_TARGET_URL" "$BACKUP_FILE"
  echo "[Smart Clinic OS] PostgreSQL 18 restore complete from $BACKUP_FILE"
else
  SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
  TARGET_DB="${DB_PATH:-$ROOT_DIR/server/data/smart_clinic_os.db}"
  confirm_overwrite "$TARGET_DB (stop the API server first)"
  # Leftover WAL files belong to the old database and would be replayed over the restored one.
  rm -f "${TARGET_DB}-wal" "${TARGET_DB}-shm"
  cp "$BACKUP_FILE" "$TARGET_DB"
  echo "[Smart Clinic OS] SQLite restore copied to $TARGET_DB"
fi
