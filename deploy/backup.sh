#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
PG_TARGET_URL="${PG_MIGRATE_URL:-${DATABASE_URL:-}}"

if [ -n "$PG_TARGET_URL" ] && command -v pg_dump >/dev/null 2>&1; then
  TS="$(date -u +%Y%m%dT%H%M%SZ)"
  mkdir -p "$ROOT_DIR/server/data/backups"
  PG_OUT="$ROOT_DIR/server/data/backups/pg_scos_${TS}.dump"
  echo "[Smart Clinic OS] Dumping PostgreSQL 18 database to $PG_OUT..."
  pg_dump -Fc "$PG_TARGET_URL" > "$PG_OUT"
  if command -v sha256sum >/dev/null 2>&1; then
    (cd "$(dirname "$PG_OUT")" && sha256sum "$(basename "$PG_OUT")" > "$(basename "$PG_OUT").sha256")
  fi
  echo "[Smart Clinic OS] Running PostgreSQL 18 DR parity verification..."
  cd "$ROOT_DIR/server"
  node src/scripts/backupRestore.js
else
  echo "[Smart Clinic OS] Running SQLite WAL checkpoint & SHA-256 verified backup..."
  cd "$ROOT_DIR/server"
  node src/scripts/backupRestore.js
fi
