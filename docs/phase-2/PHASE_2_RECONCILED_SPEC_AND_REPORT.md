# PHASE 2 — RECONCILED CLINIC ONBOARDING, VERIFICATION & CREDENTIALS REPORT

## 1. Stack Reconciliation
Legacy archive specs (`document.zip/phase-2/*`) referenced Python/Flask. Phase 2 workflows run on the live Node.js + PostgreSQL 18.6 backend (`onboarding.routes.js`, `admin.routes.js`, `clinic.routes.js`) and Next.js App Router web portals (`/onboarding`, `/admin/clinics/*`, `/admin/doctors`, `/owner/branches`, `/owner/doctors`).

## 2. Verified Phase 2 Capabilities & Hardening
- **5-Step Resumable Clinic Onboarding Wizard (`/onboarding` & `server/src/routes/onboarding.routes.js`):**
  - `POST /api/v1/onboarding/clinics` strictly restricted to `CLINIC_OWNER` and `SUPER_ADMIN` (`requireRole`).
  - `GET/PATCH /api/v1/onboarding/clinics/me` syncs Clinic Profile & Main Branch physical address (`Clinic Profile -> Address & Location -> Compliance Docs -> Review & Submit -> Verification Status`).
  - `POST /api/v1/onboarding/clinics/me/documents` enforces 10 MB limit, allowed MIME types (`.pdf`, `.jpg`, `.jpeg`, `.png` — unsafe `application/octet-stream` removed), EICAR check, and actual binary magic-byte header validation (`%PDF-`, PNG `\x89PNG`, JPEG `\xFF\xD8\xFF`) in [rateLimit.js](file:///d:/clinicO/server/src/middleware/rateLimit.js).
  - `DELETE /api/v1/onboarding/clinics/me/documents/:docId` lets clinic owners delete incorrect draft files cleanly.
  - `POST /api/v1/onboarding/clinics/me/submit` checks required clinic metadata, forbids re-submitting `APPROVED` tenants, and resolves open `clinic_correction_requests` on submission.
- **Super Admin Verification FSM & Doctor MCRN Governance (`server/src/routes/admin.routes.js`, `/admin/doctors`):**
  - `transitionClinic()` enforces explicit source-to-target clinic state machine transitions (`ALLOWED_CLINIC_FSM`) with `clinic_verification_history` and `clinic_correction_requests` audit records.
  - Doctor credential verification supports `GET /api/v1/admin/doctors/:id` (showing `doctor_credentials` & verification history) and full workflow actions (`review`, `request-correction`, `approve`, `reject`, `suspend`) wired into [admin/doctors/page.jsx](file:///d:/clinicO/web/src/app/admin/doctors/page.jsx).
- **Branches, Doctor Onboarding & Staff Invites (`server/src/routes/clinic.routes.js`, `/owner/*`):**
  - Plan caps enforced via `checkPlanEntitlement()` on branch creation, doctor onboarding, and staff invites.
  - Branch management ([owner/branches/page.jsx](file:///d:/clinicO/web/src/app/owner/branches/page.jsx)) supports creating, editing details, toggling open/closed status, and editing 7-day shift schedules (`PUT /clinics/:id/branches/:bId/schedules`).
  - Doctor management ([owner/doctors/page.jsx](file:///d:/clinicO/web/src/app/owner/doctors/page.jsx)) supports `primary_branch_id`, `registration_council`, `teleconsult_fee`, 7-day OPD schedules/breaks (`PUT /clinics/:id/doctors/:dId/schedules`), and uploading MCRN credentials (`POST /clinics/:id/doctors/:dId/credentials`).
  - Permission boundaries tightened: `RECEPTIONIST` is blocked from mutating doctor fees or schedules.
