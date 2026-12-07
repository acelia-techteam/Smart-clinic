# SMART CLINIC OS — CLINIC PILOT USER ACCEPTANCE TESTING (UAT) REPORT

**Execution Status:** **`NOT IMPLEMENTED` / `BLOCKED BY EXTERNAL DEPENDENCY`** *(Human pilot clinic engagement has NOT occurred; zero clinic feedback has been fabricated.)*  
**Technical Readiness Prerequisite:** Engineering pre-flight checks pass across live PostgreSQL 18.6 (`5433`) -> Express (`5050`) -> Next.js `15.5.29` (`3050`) via Playwright (`visual-qa.mjs` `72/72`, `full_ui_journey_qa.mjs` `14/14`, `e2e_40_step_journey.test.mjs`).

---

## 1. Pilot UAT Structured Test Script (Ready for Real Clinic Execution)

Before pilot go-live, at least 1–2 multi-doctor clinics must sign off all 6 workflows on an authenticated staging environment (`IS_DEMO_ENV=false`, live sandbox keys configured):

| Scenario ID | Clinic Role | Acceptance Workflow | Target Route(s) | Automated Pre-Flight Status | Real Clinic Sign-Off |
|---|---|---|---|---|---|
| **UAT-01** | Receptionist | Register walk-in patient (`+91...`), collect ₹500 UPI consultation fee, print/open GST receipt, and call token onto waiting-room TV | `/receptionist/walk-in`, `/receptionist/queue`, `/display/[clinicId]` | Pre-verified via Playwright + PG 18.6 | **PENDING PILOT CLINIC** |
| **UAT-02** | Patient | Discover clinic/doctor, book tomorrow's slot, accept DPDP GPS consent on `/patient/queue`, check recommended departure time & trigger self QR check-in | `/doctors`, `/patient/book/[doctorId]`, `/patient/queue` | Pre-verified via Playwright + PG 18.6 | **PENDING PILOT CLINIC** |
| **UAT-03** | Doctor | Review patient allergies/vitals, author SOAP note, verify Schedule X block without in-person confirmation (`Alprax 0.5`), author finalized Rx & QR check | `/doctor/consultations/[id]`, `/doctor/prescriptions` | Pre-verified (Aadhaar e-Sign `BLK-008` open) | **PENDING PILOT CLINIC** |
| **UAT-04** | Clinic Owner | Check multi-branch dashboard, verify pharmacy low-stock batch alerts, import sample patient CSV, apply coupon & test `Cancel at Period End` | `/owner`, `/owner/ops/inventory`, `/owner/ops/data`, `/owner/subscription` | Pre-verified via Playwright + PG 18.6 | **PENDING PILOT CLINIC** |
| **UAT-05** | Home Care Nurse / Patient | Request home nursing visit, confirm masked patient street address prior to provider acceptance, accept & verify full address visibility | `/marketplace`, `/provider`, `/provider/bookings/[id]` | Pre-verified via `api.test.js` + PG 18.6 | **PENDING PILOT CLINIC** |
| **UAT-06** | Finance / Support / Super Admin | Process partial fee adjustment/refund, check split ledger reconciliation (`gross - refunded === net`), inspect audit log & resolve support ticket | `/finance`, `/support-admin`, `/admin` | Pre-verified via `pg_rls_and_integrations.test.mjs` | **PENDING PILOT CLINIC** |

## 2. Go-Live Pilot Entry Criteria
1. Provision authorized Razorpay Sandbox/Live keys, Google Routes key, TRAI DLT SMS & WhatsApp templates (`BLK-003`–`BLK-006`).
2. Complete CMO & DPO clinical/privacy review (`CLINICAL_LEGAL_REGULATORY_APPROVALS.md`).
3. Log every real clinician/staff UX friction note directly into this report and verify zero Severity-1/2 clinical or billing regressions before commercial launch.
