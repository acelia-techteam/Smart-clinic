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

if [ -f "${BACKUP_FILE}.sha256" ] && command -v sha256sum >/dev/null 2>&1; then
  echo "[Smart Clinic OS] Verifying backup SHA-256 checksum..."
  sha256sum -c "${BACKUP_FILE}.sha256"
fi

if [[ "$BACKUP_FILE" == *.dump ]]; then
  PG_TARGET_URL="${PG_MIGRATE_URL:-${DATABASE_URL:-}}"
  : "${PG_TARGET_URL:?PG_MIGRATE_URL or DATABASE_URL environment variable required for PostgreSQL restore}"
  pg_restore --clean --if-exists --no-owner --no-privileges -d "$PG_TARGET_URL" "$BACKUP_FILE"
  echo "[Smart Clinic OS] PostgreSQL 18 restore complete from $BACKUP_FILE"
else
  SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
  TARGET_DB="${DB_PATH:-$ROOT_DIR/server/data/smart_clinic_os.db}"
  cp "$BACKUP_FILE" "$TARGET_DB"
  echo "[Smart Clinic OS] SQLite restore copied to $TARGET_DB"
fi
