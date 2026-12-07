# Smart Clinic OS — Multi-Tenant Healthcare Operating System

**Smart Clinic OS** is a commercial-grade multi-tenant healthcare SaaS platform tailored for Indian outpatient clinics, multi-branch polyclinics, doctors, patients, home healthcare providers, and operations/finance teams.

> **Local Workspace Ports:** Frontend UI on **`http://localhost:3050`** | API + Socket.IO on **`http://localhost:5050`** *(configured away from default `3000`/`5000` so separate local projects stay undisturbed).*

---

## Architecture & Directory Map
- **`server/`** — Node.js + Express + Socket.IO backend (PostgreSQL `18.6` with `86` tables across `server/sql/migrations/001`–`004` and non-owner `scos_app` RLS policies; local `node:sqlite` WAL fallback), RBAC across all 9 roles, OpenAPI 3.0 (`/api/v1/docs`), Prometheus (`/metrics`), PDFKit Rx, POS Receipts & GST Tax Invoices, and physical WAL PITR + logical backup verifiers (`src/scripts/verifyPitrRecovery.js`, `src/scripts/backupRestore.js`).
- **`web/`** — Next.js `15.5.29` App Router multi-portal web application (`74` compiled routes across all 9 roles, Kiosk, Lobby TV, and `/verify/[token]`) built with Pure CSS Design Tokens & CSS Modules (zero Tailwind CSS), supporting Emerald (`#00875F`) & Mint (`#BCEEDB` / `#F5F9F7`) Light/Dark themes and responsive viewports down to `320px`.
- **`patient_app/`** — Flutter patient mobile application codebase (Material 3 Emerald/Mint UI, `flutter_secure_storage`, single-flight `401` refresh rotation, bilingual EN/HI UI, Android Gradle Kotlin DSL scaffold `in.smartclinicos.patient`, iOS `Info.plist`, core + extended DPDP/teleconsult/QR screens, `test/widget_test.dart`, `integration_test/patient_journey_test.dart`; SDK run blocked by `BLK-001`).
- **`deploy/` & root compose** — `docker-compose.yml`, `server/Dockerfile`, `web/Dockerfile`, `deploy/nginx.conf`, `deploy/prometheus.yml`, `deploy/alerts.yml`, `deploy/pgbouncer.ini`, `deploy/backup.sh`, `deploy/restore.sh`, `deploy/aws/main.tf`, `.github/workflows/ci.yml`, `.env.example`.
- **`tests/`** — `phase1_to_4_regression.test.mjs`, `pg_rls_and_integrations.test.mjs`, `e2e_40_step_journey.test.mjs`, `load_test.mjs`, `load_sustained_tiers.mjs`, `security_test.mjs`, `static_security_and_ai_audit.mjs`, and Playwright UI/A11y verification suites (`visual-qa.mjs`, `wcag_and_routes_audit.mjs`, `full_ui_journey_qa.mjs`).
- **`docs/`** — Phase 1–5 reconciled reports (`docs/phase-1/`..`docs/phase-5/`), UI/UX specs (`docs/ui-ux/`), Phase 0–11 audit & RTM (`docs/audit/`), User Manuals across all 9 roles (`docs/USER_MANUALS.md`), Deployment Manual, Security Report, Performance Report, Blockers Register (`BLK-001`–`BLK-010`), Release Notes, and Final Project Report.

---

## Seeded Sandbox Accounts (Password: `SmartClinic@2026` | OTP: `123456` | MFA: `654321`)
| Role | Identifier | Portal Route |
|---|---|---|
| Patient | `patient@smartclinicos.in` / `9876543210` | `/patient` |
| Doctor | `doctor@smartclinicos.in` | `/doctor` |
| Receptionist | `receptionist@smartclinicos.in` | `/receptionist` |
| Clinic Owner | `owner@smartclinicos.in` | `/owner` |
| Branch Admin | `branchadmin@smartclinicos.in` | `/branch-admin` |
| Home Healthcare Provider | `provider@smartclinicos.in` | `/provider` |
| Finance Admin | `finance@smartclinicos.in` | `/finance` |
| Support Admin | `support@smartclinicos.in` | `/support-admin` |
| Super Admin | `admin@smartclinicos.in` | `/admin` |
| Lobby Self-Check-In Kiosk | Public (Clinic ID) | `/kiosk/cln_careplus` |

---

## Quick Start (Local Windows / Node 24+)
```powershell
# 1. Start API + Socket.IO on port 5050
cd d:\clinicO\server
npm install
$env:PORT='5050'; $env:FRONTEND_URL='http://localhost:3050'; node src/server.js

# 2. Build & Start Next.js Frontend on port 3050
cd d:\clinicO\web
npm install
npm run build
$env:NEXT_PUBLIC_API_URL='http://localhost:5050/api/v1'; $env:NEXT_PUBLIC_SOCKET_URL='http://localhost:5050'; npx next start -p 3050
```

## Automated Verification Commands
```powershell
# Server integration tests (6 suites)
cd d:\clinicO\server; npm test

# 40-Step E2E, Security, and Load/Concurrency tests
cd d:\clinicO
node --test tests\e2e_40_step_journey.test.mjs
node --test tests\security_test.mjs
node tests\load_test.mjs

# Playwright visual & accessibility QA (with servers running on 3050/5050)
cd d:\clinicO\tests; node visual-qa.mjs
```
