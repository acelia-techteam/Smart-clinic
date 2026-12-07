# SMART CLINIC OS — DEPLOYMENT & OPERATIONS MANUAL

## 1. Local Live Stack Execution (Isolated PostgreSQL 18.6 + Non-Conflicting Ports)
Default host ports `3000`/`5000`/`5432` are reserved on this workstation for other software (`postgresql-x64-18` runs untouched on `5432`). Smart Clinic OS uses **`3050`** (Next.js Web), **`5050`** (Node API + Socket.IO), and **`5433`** (isolated PostgreSQL 18.6 data directory `d:\clinicO\.pgdata`):

```powershell
# 1. Isolated PostgreSQL 18.6 cluster (port 5433)
& 'C:\Program Files\PostgreSQL\18\bin\postgres.exe' -D 'd:\clinicO\.pgdata'

# 2. Backend API + Socket.IO (reads d:\clinicO\server\.env -> PG 5433)
cd d:\clinicO\server
$env:PORT = '5050'
$env:FRONTEND_URL = 'http://localhost:3050'
node src/server.js

# 3. Frontend Next.js 15.5.29 production server (port 3050)
cd d:\clinicO\web
$env:NEXT_PUBLIC_DEMO_MODE = 'true'
$env:NEXT_PUBLIC_API_URL = 'http://localhost:5050/api/v1'
$env:NEXT_PUBLIC_SOCKET_URL = 'http://localhost:5050'
npx next start -p 3050
```

- **Health & Telemetry:** `GET http://127.0.0.1:5050/api/v1/health` and `/api/v1/system/integrations-status`
- **OpenAPI 3.0 Docs:** `http://127.0.0.1:5050/api/v1/docs` & `/api/v1/openapi.json`
- **Prometheus Metrics:** `http://127.0.0.1:5050/metrics`

## 2. Database Migrations & Data Seeding
- `PG_MIGRATE_URL=postgresql://scos_owner:...@127.0.0.1:5433/smartclinicos node server/src/db/migrate.js` applies `001_full_postgres_schema.sql` (87 tables) and `002_row_level_security_and_roles.sql` (32+ RLS policies + `scos_app` least-privilege grants) inside an advisory-locked transaction (`pg_advisory_xact_lock`).
- Runtime API processes connect strictly via `DATABASE_URL` (`scos_app`, `NOBYPASSRLS`) and bind `app.current_clinic_id`, `app.current_user_id`, and `app.current_role` per transaction via `AsyncLocalStorage`.

## 3. Container Stack, Redis & Cloud Infrastructure (`BLK-002`)
- **Docker Compose (`docker-compose.yml`):** Authored with PostgreSQL 16/18, Redis 7, Nginx (`deploy/nginx.conf`), API (`:5050`), Web (`:3050`), Prometheus (`deploy/prometheus.yml`), Alertmanager rules (`deploy/alerts.yml`), and Grafana dashboard (`deploy/grafana_dashboard.json`). *Not executed locally because Docker Engine / WSL2 and Redis are absent on host; see [HOST_ENVIRONMENT_SETUP_GUIDE.md](file:///d:/clinicO/docs/HOST_ENVIRONMENT_SETUP_GUIDE.md).*
- **AWS `ap-south-1` Reference Terraform:** See [deploy/aws/main.tf](file:///d:/clinicO/deploy/aws/main.tf) and [CLOUD_DEPLOYMENT_GUIDE.md](file:///d:/clinicO/docs/CLOUD_DEPLOYMENT_GUIDE.md).

## 4. Backup & Disaster Recovery Verification
- Execute `node d:\clinicO\server\src\scripts\backupRestore.js` (or `deploy/backup.sh` / `deploy/restore.sh`) for automated `pg_dump -Fc` -> SHA-256 checksum -> isolated restore verification into `scos_restore_verify` -> WAL segment telemetry (`rto_ms: 1123`).
