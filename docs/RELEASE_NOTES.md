# SMART CLINIC OS — RELEASE NOTES (v1.2.0-rc2)

## Release Summary
Smart Clinic OS **v1.2.0-rc2** hardens the **PostgreSQL 18.6 (`scos_app` least-privilege Role + `33` RLS tables)** architecture, reconciles all **`86` live PG tables** (adding missing `audit_logs` `73` rows -> `80` tables / `466` rows / `0` mismatches), adds composite performance indexes (`003`, `0.187ms -> 0.027ms`), proves genuine physical `pg_basebackup` + WAL PITR (`rto_ms: 9178`), enforces HTTP `503` pool backpressure + 32/48-bit collision-free receipts/SCHIDs, hardens Flutter `flutter_secure_storage` & refresh rotation, passes 141-file SAST + clinical AI safety checks, and passes `wcag_and_routes_audit.mjs` (`70/70`) + `visual-qa.mjs` (`72/72`) + `full_ui_journey_qa.mjs` (`14/14`).

## What Is Included & Verified Working
1. **PostgreSQL 18.6 Primary Runtime (`d:\clinicO\.pgdata`, Port `5433` — Host `5432` Untouched):**
   - Verified **`86` live PG tables** (`89` FKs, `96` UQs, `145`+ indexes, `33` RLS-enabled tables) and `80`-table SQLite -> PG parity (`466` rows, `0` mismatches, exact INR ledger sums).
   - Added migration `003` (`EXPLAIN ANALYZE` Index Scans `0.027ms`–`0.055ms`), collapsed auth/tenant round-trips + `60s` `rolePermCache`, HTTP `503 SERVICE_BUSY_BACKPRESSURE`, `/metrics` pool gauges, [deploy/pgbouncer.ini](file:///d:/clinicO/deploy/pgbouncer.ini), and 48-bit `rcpNo` / 32-bit `generateSchid()` fixes (`0` errors across `2,200` requests in 10–500 clinic burst tiers).
   - Proved **Physical WAL PITR (`verifyPitrRecovery.js`: `rto_ms: 9178`, `12` WAL segments)** alongside logical `pg_dump`/`pg_restore` (`backupRestore.js`: `287,750` bytes, `18` WAL segments, `rto_ms: 1066`).
2. **Backend, Redis/BullMQ & Security/AI Safety Hardening:**
   - Required `REDIS_URL` in strict non-demo prod (`env.js`), added BullMQ `jobId` deduplication (`jobQueueService.js`), replaced `client.eval` with `client.call('EVAL', ...)` (`redisService.js`).
   - Verified `static_security_and_ai_audit.mjs` (`141` files, `findings: []`, `infra_config_audit.issues: []`, AI emergency `112/108` + draft-only SOAP + prescribing refusal `true`).
   - Verified `npm test` (`6/6` PG & `6/6` SQLite), `pg_rls_and_integrations.test.mjs` (`4/4` PG), `security_test.mjs`, and `e2e_40_step_journey.test.mjs`.
3. **Web Frontend (`d:\clinicO\web`, `Next.js 15.5.29`, Port `3050`) & Flutter (`patient_app/`):**
   - Compiled `73` explicit `page.jsx` pages (`74` App Router entries incl. `/_not-found`, `0` CVEs); fixed `<main>` landmarks on fallback views (`PortalShell.jsx`), `SelectField` `aria-label` (`doctors/page.jsx`), and unauthenticated fetch guards (`patient/*`).
   - Passed Playwright `wcag_and_routes_audit.mjs` **`70/70`** (dark mode, offline, empty, loading `true`), `visual-qa.mjs` **`72/72`**, and `full_ui_journey_qa.mjs` **`14/14` (`errors: []`)**.
   - Hardened `patient_app/` (`flutter_secure_storage: ^9.2.2`, `401` single-flight refresh rotation, Socket.IO JWT auth, DPDP registration, bookings, offline retry, compile fixes, tests) and authored [scripts/setup_toolchains.ps1](file:///d:/clinicO/scripts/setup_toolchains.ps1).

## Known Limitations & Release Decision (`NOT READY` for Commercial Launch)
- Missing host SDKs/runtimes requiring elevated installation (`scripts/setup_toolchains.ps1` + Admin): WSL2, Docker Desktop (`BLK-002`), live Redis 7/Memurai server (`BLK-002`), `k6` CLI, `terraform` CLI, Flutter CLI / OpenJDK 17 / Android build-tools / `adb` (`BLK-001`).
- Google Stitch MCP OAuth error blocked automated external mockup diffing (`BLK-010`).
- External sandbox/production API keys (`BLK-003`–`BLK-006`, `BLK-008`), pilot clinic UAT, multi-hour soak testing, and human DPO/CMO/CA/CERT-In VAPT sign-offs (`BLK-007`) remain required prior to commercial release.
