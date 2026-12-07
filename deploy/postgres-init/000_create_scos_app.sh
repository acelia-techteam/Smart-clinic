#!/usr/bin/env bash
set -euo pipefail

APP_PASS="${SCOS_APP_PASSWORD:-scos_app_change_me}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-EOSQL
  DO \$\$
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'scos_app') THEN
      CREATE ROLE scos_app LOGIN PASSWORD '${APP_PASS}'
        NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
    END IF;
  END \$\$;
EOSQL
