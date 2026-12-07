# Smart Clinic OS — End-to-End User Journey Map

**Document ID:** SCO-UI-DOC-002  
**Version:** 1.0.0  
**Scope:** Complete end-to-end journeys for all 6 core personas from first touchpoint to logout.

---

## Journey 1: Patient — Registration, Discovery, Booking, Smart Queue & Traffic Intelligence, EHR, Logout

1. **Discovery & Entry (`/`, `/doctors`, `/clinics`, `/patient/splash`):**
   - Patient visits homepage or doctor directory, filters by city/specialty/live-queue availability, views doctor profile (`/doctors/[id]`) with verified NMC badge, fees, and live wait indicator.
2. **Authentication & DPDP Consent (`/login?mode=mobile` → `/auth/otp` → `/auth/consent`):**
   - Enters 10-digit Indian mobile (`+91`), receives 6-digit OTP (30s resend timer, 120s TTL), accepts DPDP Act 2023 consent notice, sets up profile + up to 8 family dependents (with guardian consent for minors < 18).
3. **Hybrid Booking (`/patient/book/[doctorId]`):**
   - Selects patient/dependent, chooses **Fixed Slot**, **Live Virtual Queue**, or **Teleconsultation**, picks date/slot (break windows disabled), reviews transparent fee breakdown, confirms via payment checkout (`/patient/book/success` or `/patient/book/failed` with retry).
4. **Signature Smart Queue & Traffic Intelligence (`/patient/queue`):**
   - Views sequential token (`A004`), active consultation token (`A001`), patients ahead, EWT range & confidence badge (`HIGH`/`MEDIUM`/`LOW`), and live vs fallback traffic tag.
   - Tracks 14 explicit lifecycle states (`CONFIRMED` → `WAITING_AT_HOME` → `PREPARE_TO_LEAVE` → `LEAVE_NOW` → `TRAVELLING` → `ARRIVED_AT_CLINIC` → `CHECKED_IN` → `NEXT_IN_QUEUE` → `IN_CONSULTATION` → `COMPLETED`, plus `DOCTOR_DELAYED`, `QUEUE_PAUSED`, `MISSED`, `CANCELLED`).
   - Receives real-time Socket.IO updates without page refresh when doctor calls next or broadcasts a delay (`+20m`), shifting `recommended_departure_at` dynamically.
5. **Post-Visit EHR & Sharing (`/patient/records`, `/patient/prescriptions/[id]`):**
   - Views published prescription with SHA-256 checksum & QR verification token, downloads vector PDF, uploads lab reports (15 MB max), creates/revokes time-bound sharing links, or chats with AI Healthcare Assistant (with instant 112/108 red-flag interruption).
6. **Logout (`/auth/logout`):**
   - Confirms logout, calls `POST /api/v1/auth/logout` (blacklists JWT JTI), clears session tokens.

---

## Journey 2: Receptionist — Morning Desk Setup, Walk-In Registration, Live Queue & Payment Collection

1. **Shift Start (`/login` → `/receptionist`):**
   - Logs in with email/phone + password (`receptionist@clinicos.in`), confirms branch in header switcher, checks doctor availability (`/receptionist/doctors`) and today's appointments (`/receptionist/appointments`).
2. **Rapid Walk-In (< 30s) (`/receptionist/walk-in`):**
   - Types patient phone for instant auto-lookup or enters Name, Age, Gender, Phone, Doctor, Chief Complaint.
   - Submits `POST /api/v1/clinic/queue/walk-in` → issues atomic sequential token (`A005`) and opens printable thermal token modal.
3. **Queue Operations & Waiting-Room TV (`/receptionist/queue`, `/receptionist/waiting-room`):**
   - Checks in scheduled arrivals (`CHECKED_IN`), puts patients on hold for diagnostics (`ON_HOLD`), flags priority with mandatory clinical reason, or broadcasts doctor delay.
   - Waiting-room TV mode shows clean high-contrast current token, next 3 tokens, doctor status, and zero PHI/PII.
4. **Fee Collection & Receipt (`/receptionist/payments/collect` → `/receptionist/receipts/[id]`):**
   - Collects Cash/UPI/Card fee, records UTR/reference, prints `RCP-YYYYMM-NNNN-<id>` receipt.
   - Strictly blocked (403 + masked UI) from viewing clinical diagnoses, consultation notes, or allergies.

---

## Journey 3: Doctor — Queue Control, 60-Second Consultation & Prescription Publishing, AI Drafts & Teleconsult

1. **OPD Start (`/login` → `/doctor` → `/doctor/queue`):**
   - Reviews today's caseload, clicks **Call Next** (`POST /api/v1/clinic/queue/call-next`), admits patient (`start` → `IN_CONSULTATION`).
2. **Distraction-Free Consultation Cockpit (`/doctor/consultations/[appointmentId]`):**
   - Left column: Patient summary, red-bordered allergy & chronic condition alerts, historical timeline & lab reports.
   - Center column: Vital signs (`BP`, `Pulse`, `Temp`, `SpO2`), chief complaints, autosaving clinical notes (draft recovery + dirty-state guard), ICD-10 diagnosis (`PROVISIONAL` / `CONFIRMED`).
   - Right column: 60-second Prescription Editor with Indian drug search, dosage/frequency/duration/food timing, favorite kits, or AI SOAP draft generator (`status: DRAFT` requiring explicit Doctor Approve click).
3. **Finalize & Publish Rx (`/doctor/prescriptions/[id]/preview`):**
   - Reviews preview, publishes (`POST .../finalize` with `{ publish: true }`), generates SHA-256 hash + QR verification token, completes consultation (`complete` → `COMPLETED`), sets follow-up date.
4. **Teleconsultation (`/doctor/teleconsultation/[roomCode]`):**
   - Performs pre-call camera/mic check, admits patient from waiting room (`IN_CALL`), conducts call with inline SOAP + Rx tools, ends call with confirmation modal.

---

## Journey 4: Clinic Owner — Onboarding, Multi-Branch Setup, Staff/Doctor Management, Subscription & Revenue

1. **Clinic Onboarding (`/onboarding`):**
   - Completes 5-step stepper (Owner Account → Clinic Profile → Branch Address & Geo → Compliance Document Upload → Review & Submit), resumes draft anytime, tracks `SUBMITTED` → `UNDER_REVIEW` → `APPROVED` (or resolves `NEEDS_CORRECTION`).
2. **Multi-Branch & Team Setup (`/owner/branches`, `/owner/doctors`, `/owner/staff`):**
   - Switches branches instantaneously in top bar, adds branches & operating hours, onboards doctors with MCRN + schedules + break windows, invites receptionists and configures RBAC permissions.
3. **Revenue, Analytics & SaaS Billing (`/owner/revenue`, `/owner/analytics`, `/owner/subscription`):**
   - Tracks dual financials (OPD consultation collections minus SaaS expense = net margin), views 7-day forecast & congestion heatmap, upgrades plan (`BASIC` → `PRO` → `ENTERPRISE`) via Razorpay checkout with 18% GST (`CGST+SGST` or `IGST`), downloads `INV-YYYYMM-XXXX` PDF invoices.

---

## Journey 5: Home Healthcare Provider — Verification, Gig Acceptance, Arrival OTP, Service Notes & Payouts

1. **Onboarding & Verification (`/provider/register` → `/provider/credentials` → `/provider/verification`):**
   - Registers specialty (Nurse, Physiotherapist, Doctor, Phlebotomist), uploads Council Registration & ID documents, configures service areas (postal codes), pricing overrides, and shift hours (`09:00–18:00`, 6 visits/day cap, 30-min travel buffer).
2. **Booking Fulfillment (`/provider` → `/provider/requests` → `/provider/bookings/[id]`):**
   - Sees masked patient address prior to acceptance (`[Address Protected] Bengaluru - 560038`), accepts request (`ACCEPTED` unlocks full address), marks `PROVIDER_EN_ROUTE`, confirms `ARRIVED` with patient OTP, records `SERVICE_IN_PROGRESS` → `COMPLETED` with vitals & checklist.
3. **Earnings & Settlements (`/provider/earnings`, `/provider/settlements`):**
   - Views 85% service fee + travel pass-through net payout, 15% platform fee transparency, and T+1 settlement ledger.

---

## Journey 6: Super Admin — Platform Governance, Verification Audit, Revenue & Security

1. **Governance Cockpit (`/admin`):**
   - Monitors platform KPIs (Total Clinics, Pending Verifications, Active Doctors, MRR/ARR, System Health).
2. **Clinic, Doctor & Provider Verification (`/admin/clinics/pending`, `/admin/doctors`, `/admin/providers`):**
   - Inspects uploaded licenses in secure document viewer, transitions `SUBMITTED` → `UNDER_REVIEW` → `APPROVED` / `NEEDS_CORRECTION` / `REJECTED` (with mandatory audit reason).
3. **Platform Operations (`/admin/subscriptions`, `/admin/revenue`, `/admin/integrations`, `/admin/audit-logs`, `/admin/feature-flags`):**
   - Exports revenue CSV, executes audited manual subscription adjustments, toggles integration kill-switches (ABDM, Maps, Razorpay, Labs, Pharmacies), inspects immutable `audit_logs` and security monitoring.
