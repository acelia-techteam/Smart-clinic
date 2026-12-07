# Smart Clinic OS — Complete Gap Analysis Report

**Document ID:** SCO-AUDIT-002  
**Audit Scope:** Full reconciliation across `document.zip` (Phases 0–11), Master Development Prompt (Sections 1–29), and active repository (`d:\clinicO`).

---

## 1. Documentation & Architecture Gaps Identified in Source Corpus (`document.zip`)

| Gap ID | Category | Finding in Original Phase 0–11 Docs | Resolution Strategy |
| :--- | :--- | :--- | :--- |
| GAP-DOC-01 | Empty Phase 5 Docs | 6 files in `phase-5/` (`PHASE_5_ANDROID_SETUP.md`, `PHASE_5_BUILD_AND_RELEASE_GUIDE.md`, `PHASE_5_FLUTTER_ARCHITECTURE.md`, `PHASE_5_IMPLEMENTATION_REPORT.md`, `PHASE_5_SECURITY_REVIEW.md`, `PHASE_5_TEST_REPORT.md`) were **0 bytes**. | Author complete Phase 5 documentation in `docs/phase-5/` grounded in `d:\clinicO\patient_app` source and note local Flutter SDK absence in Blocker Register. |
| GAP-DOC-02 | Backend Stack Conflict | Phases 1–3/4/6 specified **Python 3.12 / Flask / SQLAlchemy / Alembic**, while Phase 0 & Phases 7–11 specified **Node.js / Express / Socket.IO / PostgreSQL / Redis**. | Standardize on **Node.js + Express + Socket.IO** per Master Prompt Section 5 & Phase 7–11, running on `node:sqlite` locally with full PostgreSQL 16 + RLS DDL migration (`server/sql/postgres_rls_schema.sql`). |
| GAP-DOC-03 | Subscription Pricing Conflict | Phase 0 `01_PRODUCT_VISION.md` stated Starter `₹1,499` & Pro `₹3,999`; Phase 8 specified Trial `₹0`, Basic `₹1,999`, Pro `₹4,999`, Enterprise `₹12,999` (+ 18% GST). | Adopt **Phase 8** authoritative SaaS pricing (`₹0 / ₹1,999 / ₹4,999 / ₹12,999` + 18% GST, annual ~17% off) and log historical P0 figures in `BUSINESS_DECISION_REGISTER.md`. |
| GAP-DOC-04 | Marketplace Commission & Travel | Phase 0 `01_PRODUCT_VISION.md` listed `8–12%` commission; Phase 9 standardized **15% commission** and **85% provider share** (with `PHASE_9_PAYMENT_AND_COMMISSION.md` passing 100% travel charge to provider). | Adopt **Phase 9** `15%` platform commission + `(85% Service Fee + 100% Travel Charge)` provider payout; configurable via `platform_settings`. |
| GAP-DOC-05 | Patient Convenience Fee | Phase 0 proposed optional `₹10–₹25` patient fee (`DEC-003`), while Phase 4/5/8 omitted patient platform charges. | Set patient convenience fee to **₹0 (Clinic SaaS-absorbed)** by default with configurable clinic policy support. |
| GAP-DOC-06 | Styling Framework | Master Prompt Section 5 mentions Tailwind CSS, whereas Phase 0 `08_UI_UX_DESIGN_SYSTEM.md` & Phase 11 explicitly standardized Pure CSS + CSS Modules. | Preserve the verified Pure CSS Tokens + CSS Modules implementation (53 compiled Next.js routes, zero runtime CSS overhead) per Master Prompt Section 5 ("preserve existing architecture where technically appropriate"). |

---

## 2. Implementation & Functional Gaps Identified in `d:\clinicO` (Pre-Hardening)

| Gap ID | Severity | Missing / Incomplete Capability | Action Plan |
| :--- | :--- | :--- | :--- |
| GAP-IMP-01 | **High** | Only 6 of 9 required roles implemented (`BRANCH_ADMIN`, `FINANCE_ADMIN`, `SUPPORT_ADMIN` missing). | Add all 9 roles to DB seed, RBAC middleware, auth login shortcuts, and dedicated portals (`/branch-admin`, `/finance`, `/support-admin`). |
| GAP-IMP-02 | **High** | Refresh-token rotation & privileged MFA verification flow incomplete. | Implement single-use refresh JTI rotation on `POST /auth/refresh` + MFA code challenge flow on `POST /auth/login-password` & `/auth/mfa/verify` for `mfa_enabled=1` accounts. |
| GAP-IMP-03 | **High** | Missing OpenAPI 3.0 `/api/v1/openapi.json` + `/api/v1/docs` endpoint, rate limiting (`60/min` auth, `400/min` API), and PII/secret redacting structured logger. | Implement `logger.js`, `rateLimit.js`, and `openapi.js` served at `/api/v1/openapi.json` & `/api/v1/docs`. |
| GAP-IMP-04 | **High** | Missing Schedule H/H1/X controlled substance safeguards & legal DSC/e-Sign disclaimer on prescriptions. | Add controlled substance classification check in `ehrService.js` + Rx editor modal warning & legal signature boundary notice. |
| GAP-IMP-05 | **High** | Past-Due/Suspended clinic read-only EHR enforcement was only checked on branch/doctor/appt counts, not consistently across walk-in/live queue/booking endpoints + missing coupon/discount support. | Enforce `SUBSCRIPTION_INACTIVE` block on walk-ins/bookings while preserving `GET` EHR read-only access; add `coupons` table + `apply-coupon` endpoint. |
| GAP-IMP-06 | **Medium** | Gap-resolution features missing: QR self check-in endpoint, Lobby Kiosk page (`/kiosk/[clinicId]`), WhatsApp booking webhook, CSV patient import + duplicate merge, Pharmacy inventory batch/expiry tracking, Late-arrival grace period processor, Polling fallback indicator. | Implement all backend tables/routes and Next.js UIs for every Section 18 gap-resolution item. |
| GAP-IMP-07 | **Medium** | DevOps & Production infrastructure missing (`Dockerfile`s, `docker-compose.yml`, `nginx.conf`, `prometheus.yml`, `alerts.yml`, `postgres_rls_schema.sql`, `.github/workflows/ci.yml`, `backupRestore.js`, `.env.example`). | Create complete Docker, Nginx, Prometheus, GitHub Actions, PostgreSQL RLS DDL, and automated backup/restore verification script. |
| GAP-IMP-08 | **Medium** | Missing Flutter unit/widget tests (`patient_app/test/`), iOS `Info.plist`, and extra Flutter screens (`record_sharing_screen.dart`, `teleconsult_screen.dart`, `qr_checkin_screen.dart`). | Write Flutter widget/unit tests and missing screens in `patient_app/`. |
| GAP-IMP-09 | **High** | Mandatory 40-Step Automated E2E Business Journey and Sustained Load Test (p50/p95/p99) not yet executed. | Write and run `tests/e2e_40_step_journey.test.mjs` and `tests/load_test.mjs` against live servers and document truthful metrics. |
