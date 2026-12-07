# SMART CLINIC OS — COMPLETE ROLE-BY-ROLE USER MANUALS (ALL 9 ROLES + KIOSK)

> **Access URL (Web):** `http://localhost:3050`  
> **Seeded Sandbox Password (All Demo Accounts):** `SmartClinic@2026`  
> **Sandbox OTP / MFA Codes:** Mobile OTP `123456` | Privileged MFA `654321`

---

## 1. Patient Role (`/patient`)
- **Account:** `patient@smartclinicos.in` (Rajesh Varma) / Mobile `9876543210`
- **Core Workflows:**
  1. **Sign In:** Open `/login` (email/password or mobile + 6-digit OTP `123456`). Complete DPDP Act 2023 consent on first sign-up.
  2. **Discover & Book Appointment (`/patient/discover/doctors` -> `/patient/book/[doctorId]`):** Choose Clinic Branch, Doctor, Fixed Slot or Live Virtual Queue (`is_teleconsultation` optional).
  3. **Live Smart Queue & Traffic Intelligence (`/patient/queue`):** View live token (`A004`, etc.), consultation pace, road ETA, and early buffer (`Prepare to Leave` -> `Leave Now`). Displays WebSocket live badge or 10s polling fallback automatically. Tap **Scan Lobby QR / Self Check-In** on arrival.
  4. **Health Vault & Records (`/patient/records`):** Download finalized SHA-256 tamper-sealed prescription PDFs, upload lab PDFs/images (max 15 MB, `.pdf/.jpg/.png`), and generate time-limited external share links (`/sharing/share`).
  5. **AI Health Assistant (`/patient/assistant`):** Safe symptom/navigation guide; chest pain / stroke / severe bleeding triggers immediate **112 / 108** emergency escalation.
  6. **Home Healthcare & Teleconsult (`/marketplace`, `/patient/teleconsultation/[roomCode]`):** Book verified nurses/physios with full residential address masked until arrival/confirmation; join WebRTC teleconsultations.

## 2. Doctor Role (`/doctor`)
- **Account:** `doctor@smartclinicos.in` (Dr. Sunita Deshmukh)
- **Core Workflows:**
  1. **OPD Queue (`/doctor/queue`):** View waiting, called, and paused appointments; call next patient (`Call Next`) or notify reception delays.
  2. **Consultation & EHR (`/doctor/consultations/[appointmentId]`):** Record vitals, symptoms, and ICD-10 diagnosis (autosaved).
  3. **AI Clinical Copilot:** Enter dictation to generate structured **DRAFT** SOAP notes (doctor review & approval mandatory before saving clinical notes).
  4. **Digital Prescription (Schedule H / H1 / X Guard):** Add medications or apply curated kits (`Viral Fever`, `Gastritis`). Schedule X drugs (e.g., *Alprax 0.5*) are blocked on teleconsultations and require explicit in-person verification checkbox.
  5. **Sign & Publish Rx PDF:** Finalizing locks the prescription immutably with SHA-256 digest & non-PHI QR verify token (`/verify/[token]`); post-publish edits require creating an **Addendum / Correction**.

## 3. Receptionist Role (`/receptionist`)
- **Account:** `receptionist@smartclinicos.in` (Priya Nair)
- **Core Workflows:**
  1. **Rapid Walk-In Registration (`/receptionist/walk-in`):** Register walk-in patients, create/link SCHID, assign atomic sequential token (`A001`+), and collect OPD fee + PDF receipt.
  2. **Queue Board & Lobby TV (`/receptionist/queue`, `/receptionist/waiting-room`, `/display/[clinicId]`):** Mark arrived guests `CHECKED_IN`, call next, pause/resume doctor session, announce delay minutes, and process grace-period no-shows.

## 4. Clinic Owner Role (`/owner`)
- **Account:** `owner@smartclinicos.in` (Dr. Vikramaditya Kulkarni)
- **Core Workflows:**
  1. **Multi-Branch & Doctor Setup (`/owner/branches`, `/owner/doctors`):** Manage CarePlus branches, shifts, and staff RBAC roles (`/owner/ops/staff`).
  2. **Pharmacy & Inventory (`/owner/ops/inventory`):** Track medicine batch numbers, stock quantities, expiry warnings (< 45 days), Schedule class, and quick `-1 Unit` dispense.
  3. **Data Import, Export & Duplicate Merge (`/owner/ops/data`):** Export DPDP patient CSV, bulk import CSV rows, detect duplicate patient names/records, and merge into primary SCHID.
  4. **SaaS Subscription & GST Invoices (`/owner/subscription`):** Enter coupons (e.g. `CLINICLAUNCH20`), upgrade plans (Basic ₹1,999 / Pro ₹4,999 / Enterprise ₹12,999), configure GSTIN & Place of Supply (CGST+SGST vs IGST), and download Tax Invoice PDFs.

## 5. Branch Admin Role (`/branch-admin`)
- **Account:** `branchadmin@smartclinicos.in` (Raghavendra Rao)
- **Core Workflows:**
  1. **Scoped Branch Operations:** View single-branch live queue metrics, active branch doctors, inventory expiry/low-stock count, and call next patient cleanly without cross-branch exposure.

## 6. Home Healthcare Provider Role (`/provider`)
- **Account:** `provider@smartclinicos.in` (Sister Mary Varghese)
- **Core Workflows:**
  1. **Provider Onboarding & Requests (`/provider/register`, `/provider`):** Accept/decline assigned home visits.
  2. **Privacy-Preserving Visit Workflow (`/provider/bookings/[id]`):** Patient residential address remains masked (shows only locality & masked phone) until provider arrival/confirmation; complete visit checklist to release payout settlement.

## 7. Finance Admin Role (`/finance`)
- **Account:** `finance@smartclinicos.in` (Nandini Iyer)
- **Core Workflows:**
  1. **Financial Operations (`/finance`):** Track total SaaS revenue & 15% Marketplace Commission.
  2. **Settlement Disbursement:** Disburse Home Healthcare provider payouts (`85% Service Fee + 100% Travel Charge`, `SETTLED`).
  3. **Refunds & GST Invoices:** Process pending refund queues and audit platform GST tax invoices.

## 8. Customer Support Admin Role (`/support-admin`)
- **Account:** `support@smartclinicos.in` (Meera Iyer)
- **Core Workflows:**
  1. **Ticket Desk (`/support-admin`):** Assign (`IN_PROGRESS`) and resolve (`RESOLVED`) clinic & patient helpdesk tickets in Zero-PHI troubleshooting mode.
  2. **Public Leads:** Review incoming `DEMO_REQUEST` and `CONTACT` submissions.

## 9. Super Admin Role (`/admin`)
- **Account:** `admin@smartclinicos.in` (Arvind Krishnan)
- **Core Workflows:**
  1. **Tenant Verification (`/admin/clinics/pending`):** Review uploaded compliance documents, request corrections (`NEEDS_CORRECTION`), approve, suspend, or reactivate clinics.
  2. **Doctor & Provider Approvals (`/admin/doctors`, `/admin/providers`):** Verify NMC/council credentials.
  3. **Audit Logs, Feature Flags & Revenue (`/admin/revenue`, `/admin/ops/audit-logs`):** Inspect platform audit trails, integration statuses, and revenue analytics.

## 10. Self-Service Lobby Kiosk (`/kiosk/[clinicId]`)
- **URL:** `http://localhost:3050/kiosk/cln_careplus`
- **Workflow:** Touch-friendly waiting room interface where patients either check in with an existing booking reference or register a rapid walk-in under an active doctor, immediately receiving a printable token while viewing the live waiting room board.
