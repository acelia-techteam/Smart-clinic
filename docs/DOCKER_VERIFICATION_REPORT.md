# SMART CLINIC OS — DOCKER, CONTAINER PACKAGING & CI AUDIT REPORT

**Execution Status:** **`BLOCKED BY EXTERNAL DEPENDENCY`** (`BLK-002`: WSL2 not installed + `docker` CLI absent + `IS_ADMIN=False` on local Windows 11 workstation)  
**Static Container & Infra Audit:** **`PASS`** via [static_security_and_ai_audit.mjs](file:///d:/clinicO/tests/static_security_and_ai_audit.mjs) (`infra_config_audit.issues: []`, `findings: []`)

---

## 1. Container, Restore & CI Defects Remediated
Inspection of deployment scripts and container manifests identified concrete packaging and security defects, all remediated in source:

1. **`deploy/restore.sh` Pasted Prompt Artifact Fixed:**
   - Removed 456 lines of accidentally prepended markdown prompt text glued onto `#!/usr/bin/env bash`; restored a clean executable bash script supporting PostgreSQL `.dump` (`pg_restore`) and SQLite file restoration.
2. **`server/Dockerfile` & `web/Dockerfile` Fixed for `pnpm` Workspaces & Non-Root Execution:**
   - Replaced failing `COPY package*.json ./` + `npm ci` commands (repository uses `pnpm-lock.yaml` and `pnpm-workspace.yaml` security overrides, with no `package-lock.json`) with `corepack enable && corepack prepare pnpm@11.23.0 --activate` + `pnpm install --frozen-lockfile`.
   - Switched both runtime containers to non-root user `node` and added native Docker `HEALTHCHECK` directives (`5050/api/v1/health` and `3050/`).
3. **`docker-compose.yml` PostgreSQL 18 RLS Init & Network Isolation Fixed:**
   - Upgraded `postgres` service to `postgres:18-alpine` running under owner `${POSTGRES_ADMIN_USER:-scos_owner}` with [000_create_scos_app.sh](file:///d:/clinicO/deploy/postgres-init/000_create_scos_app.sh) + migrations `001`–`003` (creating non-owner `scos_app` with `NOBYPASSRLS` so RLS is enforced cleanly inside containers, replacing the earlier 6-table `postgres_rls_schema.sql` mount).
   - Removed public host port bindings from `postgres` and `redis` (keeping both isolated on the internal Docker bridge network without conflicting with host port `5432`) and added `healthcheck` directives across `redis`, `api`, `web`, `nginx`, `prometheus`, and `grafana`.
4. **GitHub Actions CI ([.github/workflows/ci.yml](file:///d:/clinicO/.github/workflows/ci.yml)) & AWS IaC ([deploy/aws/main.tf](file:///d:/clinicO/deploy/aws/main.tf)):**
   - Updated CI workflow to provision `postgres:18-alpine` + `redis:7-alpine` service containers, create `scos_app`, run `pnpm audit --audit-level=high`, run `npm test`, `pg_rls_and_integrations.test.mjs`, `security_test.mjs`, `e2e_40_step_journey.test.mjs`, `static_security_and_ai_audit.mjs`, `load_test.mjs`, and build `web` with `NEXT_PUBLIC_DEMO_MODE=false`.
   - Completed [deploy/aws/main.tf](file:///d:/clinicO/deploy/aws/main.tf) with `aws_iam_role.ecs_task_execution`, `aws_ecs_task_definition` (`api` & `web`), `aws_ecs_service` (`api` & `web`), conditional HTTPS `aws_lb_listener` (`ELBSecurityPolicy-TLS13-1-2-2021-06`), and `/api/*` + `/socket.io/*` path routing rules.

---

## 2. Unexecuted Runtime Steps Pending Host Elevation (`BLK-002`)
1. Run elevated [setup_toolchains.ps1](file:///d:/clinicO/scripts/setup_toolchains.ps1) as Administrator + reboot for WSL2, Docker Desktop, and Memurai/Redis 7.
2. Execute `docker compose up --build -d`, verify health across all 7 services (`postgres`, `redis`, `api`, `web`, `nginx`, `prometheus`, `grafana`), verify restart persistence, and test `/metrics` scraping.
3. Run `terraform validate` / `terraform plan` against staging AWS credentials prior to provisioning.
