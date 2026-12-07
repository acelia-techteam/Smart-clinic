# PHASE 3 — RECONCILED CLINIC WEB PORTALS, PATIENT CRM, APPOINTMENTS & POS BILLING REPORT

## 1. Stack Reconciliation
Reconciled from legacy Flask archive specs to Node.js + PostgreSQL 18.6 + PDFKit (`clinic.routes.js`, `patient.routes.js`, `ehrService.js`, `billingService.js`) and Next.js `15.5.29` portals (`/owner`, `/doctor`, `/receptionist`, `/branch-admin`).

## 2. Verified Phase 3 Capabilities & Hardening
- **Zero-PHI Desk Isolation & Scoped `BRANCH_ADMIN` Governance:**
  - `GET /clinic/patients`, `GET /clinic/patients/:id`, `GET /clinic/appointments`, `GET /clinic/appointments/:id`, `GET /clinic/queue/live`, and `GET /branch/overview` strip clinical PHI (`allergies`, `chronic_conditions`, `past_medical_history`, `chief_complaint`, consultation notes/prescriptions) for both `RECEPTIONIST` and `BRANCH_ADMIN`.
  - `BRANCH_ADMIN` (`usr_branch_1`) queries in `/clinic/dashboard/overview`, `/clinic/appointments`, `/clinic/queue/live`, `/clinic/payments`, and `/branch/overview` scope strictly to `req.branchId`.
  - Added `PATCH /api/v1/clinic/patients/:id` and interactive demographics editor modal in `/receptionist/ops/patients` (with Gender & Emergency Contact fields).
- **Appointments, Rescheduling & Clinic Schedule Controls:**
  - Unique partial index `uq_appointments_active_slot` blocks double-booked fixed slots with `409 SLOT_CONFLICT`.
  - `/receptionist/ops/appointments` supports Check-In, Reschedule (`PATCH /clinic/appointments/:id`), and Cancel.
  - `/doctor/ops/availability` and `/owner/doctors` expose full 7-day OPD start/end & lunch break schedule editors (`PUT /clinics/:id/doctors/:dId/schedules`), and `/patient/book/[doctorId]` preserves `?slot=HH:MM` query pre-selection.
- **POS Offline Billing, `RCP-...` Receipts, PDF Receipts & Refunds:**
  - Receipt numbering follows canonical `RCP-YYYYMM-NNNN-<12hex>` (`clinic.routes.js:681,1233`) with unique index `uq_payment_ref_nonnull` blocking duplicate UTR/references (`409 DUPLICATE_PAYMENT_REFERENCE`).
  - Added `generatePaymentReceiptPdf()` (`ehrService.js`) powering `GET /api/v1/clinic/payments/:id/receipt/pdf` and downloadable PDF slips in both Receptionist Receipt Modal and Owner Payments Ledger.
  - `/receptionist/ops/payments` reads `?patient_id=...&appointment_id=...&amount=...` query parameters cleanly and handles errors safely.
  - Owner Payments (`/owner/ops/payments`) supports payment refunds via `POST /clinic/payments/:id/adjustments` (`400` over-refund protection verified).
- **Clinical & Public Verification:**
  - Doctor Rx & SOAP notes stay exclusively gated by `consultation.view`/`create`; added public Non-PHI Rx checksum page `/verify/[token]` backed by `GET /discovery/verify-rx/:token`.
