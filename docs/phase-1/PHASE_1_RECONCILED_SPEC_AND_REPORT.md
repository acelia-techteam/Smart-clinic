# PHASE 1 — RECONCILED ARCHITECTURE, AUTH, RBAC & MULTI-TENANCY REPORT

## 1. Stack Reconciliation
Legacy archive specs in `document.zip` (`phase-1/*`) targeted Python/Flask. All Phase 1 capabilities now run on **Node.js + Express + Socket.IO + PostgreSQL 18.6 (`ENABLE ROW LEVEL SECURITY` / non-owner `scos_app`) + Next.js `15.5.29`** on isolated workspace ports (`3050` Web / `5050` API / `5433` PG).

## 2. Verified Phase 1 Capabilities & Hardening
- **Dual Authentication & Privileged MFA (`server/src/routes/auth.routes.js`):**
  - `POST /api/v1/auth/request-otp`, `/auth/verify-otp` (30s cooldown `429 OTP_COOLDOWN`, 120s expiry, max 3 attempts `429 OTP_MAX_ATTEMPTS`, salted SHA-256 OTP hashes; demo OTP `'123456'` strictly gated by `env.IS_DEMO_ENV`, real SMS gateway integration when keys provided).
  - `POST /api/v1/auth/login-password` (`bcrypt`), `/auth/mfa/verify`, `/auth/mfa/toggle` (privileged MFA challenge JWT; `'654321'` demo code strictly gated by `env.IS_DEMO_ENV`).
  - `POST /api/v1/auth/register` (enforces explicit `dpdp_consent`).
  - `POST /api/v1/auth/change-password` requires matching `current_password` whenever `password_hash` exists (`INVALID_CURRENT_PASSWORD`).
  - `POST /api/v1/auth/forgot-password` (non-enumerating OTP generation for active non-suspended accounts), `/auth/reset-password`, `/auth/request-email-otp`, `/auth/verify-email`, `/auth/activate`.
- **Single-Use Refresh Rotation & Blacklist (`server/src/middleware/auth.js`, `web/src/lib/api.js`):**
  - `POST /api/v1/auth/refresh` blacklists consumed refresh JTIs and blocks replay (`401 REFRESH_REUSE_DETECTED`).
  - `POST /api/v1/auth/logout` blacklists both active access JTI and optional `refresh_token` JTI.
  - Rejects inactive (`!is_active`) and suspended (`is_suspended`) accounts across `/verify-otp`, `/login-password`, `/mfa/verify`, `/refresh`, and `authenticate()`.
  - Query-string `?token=` auth is disabled (Bearer header required).
  - Web client ([api.js](file:///d:/clinicO/web/src/lib/api.js)) performs automatic single-flight `401` refresh rotation cleanly.
- **9-Role RBAC & Tenant Isolation:**
  - All 9 roles (`SUPER_ADMIN`, `CLINIC_OWNER`, `BRANCH_ADMIN`, `DOCTOR`, `RECEPTIONIST`, `PATIENT`, `HOME_PROVIDER`, `FINANCE_ADMIN`, `SUPPORT_ADMIN`) seeded in `server/src/db/seed.js` with `clinic_memberships`, `role_permissions`, `clearRolePermCache()` invalidation (`PUT /admin/roles/:id/permissions`), and strict URL `:clinicId` precedence over `X-Clinic-ID`.
  - CORS origin validation enforces `env.ALLOWED_ORIGINS` in non-demo production across Express and Socket.IO ([server.js](file:///d:/clinicO/server/src/server.js)).
- **Web Portals & Audit Trail:**
  - Interactive [auth/[screen]/page.jsx](file:///d:/clinicO/web/src/app/auth/[screen]/page.jsx) lists all 9 roles and wires live `/auth/otp`, `/auth/mfa`, `/auth/verify-email`, `/auth/activate`, `/auth/forgot-password`, and `/auth/reset-password` flows.
  - Immutable `audit_logs` migrated across all 80 source tables into PG `18.6` (`audit_logs` viewable in `/admin/ops/audit-logs`).
