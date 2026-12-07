# Smart Clinic OS — Complete Page & Screen Inventory

**Document ID:** SCO-UI-DOC-001  
**Version:** 1.1.0 *(Reconciled against Live Repository & `next build` Tree)*  
**Scope:** Full Web Application (Next.js App Router), Mobile Patient Application (Flutter Android), Waiting-Room TV Display, and Error/System Pages.  
**Traceability:** Maps all requirements from Phase 0 through Phase 11 (`SCO-P0` through `PHASE_11`) and Master UI/UX Specification Sections 4–20.

> [!NOTE]
> **Actual Codebase Reconciliation (`2026-12-06`):**  
> - **Web (`d:\clinicO\web\src\app`):** Built cleanly via `npx next build` (`73` explicit `page.jsx` App Router page files + `/_not-found` = `74` Next.js app build entries: `56` static + dynamic routes). Spec sub-views across multi-module portals consolidate cleanly onto dynamic Next.js route handlers (`/admin/ops/[section]`, `/owner/ops/[section]`, `/doctor/ops/[section]`, `/receptionist/ops/[section]`, `/provider/ops/[section]`, `/auth/[screen]`, `/solutions/[slug]`, `/error/[code]`). Playwright verified `70` route/viewport audits (`wcag_and_routes_audit.mjs`: 0 accessibility/contrast/overflow/runtime defects), `72` visual checks (`visual-qa.mjs`), and `14` interactive journeys (`full_ui_journey_qa.mjs`).  
> - **Flutter Mobile (`d:\clinicO\patient_app\lib`):** Implemented across `7` Dart modules (`main.dart`, `theme/app_theme.dart`, `services/api_client.dart`, `services/notification_service.dart`, `screens/main_shell.dart`, `screens/core_screens.dart`, `screens/extra_screens.dart`) plus `test/widget_test.dart` and `integration_test/patient_journey_test.dart` (SDK build/emulator runs blocked on missing host toolchain `BLK-001`).

---

## 1. Public Marketing Website (28 Pages)

| ID | Page Name | Web Route | Access | Key Backend / Data Binding | Phase Mapping |
| :--- | :--- | :--- | :--- | :--- | :--- |
| PUB-01 | Homepage | `/` | Public | Live stats summary, featured verified clinics/doctors, CTA to `/register` & `/request-demo` | P0, P11 |
| PUB-02 | About Us | `/about` | Public | Mission, Indian outpatient healthcare context, ABDM/DPDP commitment | P0, P10 |
| PUB-03 | Product Overview | `/product` | Public | Interactive module previews (Queue, EHR, Rx Studio, Traffic, Marketplace) | P0–P10 |
| PUB-04 | Clinic Management Software | `/solutions/clinic-management` | Public | Multi-branch, staff RBAC, POS billing, analytics capabilities | P2, P3, P8 |
| PUB-05 | Smart Queue Management | `/solutions/smart-queue` | Public | Hybrid slot + walk-in token engine, Socket.IO real-time EWT | P4, P7 |
| PUB-06 | Traffic Intelligence | `/solutions/traffic-intelligence` | Public | Google Maps Routes + Haversine fallback, 15m arrival buffer demo | P7 |
| PUB-07 | Electronic Health Records | `/solutions/ehr` | Public | DPDP-compliant longitudinal EHR, 15 MB encrypted vault, consent sharing | P6, P10 |
| PUB-08 | Digital Prescriptions | `/solutions/prescriptions` | Public | 60s Rx studio, SHA-256 tamper-evident PDF, QR verification | P6 |
| PUB-09 | Home Healthcare Services | `/solutions/home-healthcare` | Public | Verified providers, 6 care categories, escrow & clinical checklists | P9 |
| PUB-10 | Teleconsultation | `/solutions/teleconsultation` | Public | WebRTC video rooms, waiting room, pre-call check, NMC guidelines | P10 |
| PUB-11 | AI Healthcare Features | `/solutions/ai-healthcare` | Public | Assistive SOAP drafts (doctor-approved), lab extraction, 112/108 triage | P10 |
| PUB-12 | Pricing | `/pricing` | Public | `GET /api/v1/clinic/subscriptions/plans` (Starter/Basic, Pro, Enterprise, Monthly/Annual + 18% GST) | P8 |
| PUB-13 | Doctor Directory | `/doctors` | Public | `GET /api/v1/discovery/doctors` (search, specialty, clinic filter, live queue badge) | P4, P5 |
| PUB-14 | Doctor Profile | `/doctors/[id]` | Public | `GET /api/v1/discovery/doctors/:id` + `/slots` (MCRN, schedule, fees, next slot) | P2, P4 |
| PUB-15 | Clinic Directory | `/clinics` | Public | `GET /api/v1/discovery/clinics` (city, specialty, verified badge, live queue status) | P4, P5 |
| PUB-16 | Clinic Profile | `/clinics/[id]` | Public | `GET /api/v1/discovery/clinics/:id` (branches, doctors, timings, map coordinates) | P2, P4 |
| PUB-17 | Request a Demo | `/request-demo` | Public | `POST /api/v1/public/demo-requests` (lead capture persisted to SQLite/Postgres) | P0 |
| PUB-18 | Contact Us | `/contact` | Public | `POST /api/v1/public/contact` (support/sales inquiry persisted to backend) | P0 |
| PUB-19 | Frequently Asked Questions | `/faq` | Public | Searchable categorized FAQ accordion (Clinics, Patients, Privacy, Pricing) | P0 |
| PUB-20 | Help Center | `/help` | Public | Role-based documentation guides, troubleshooting, and ticket link | P11 |
| PUB-21 | Blog | `/blog` | Public | `GET /api/v1/public/blog` (outpatient workflows, ABDM, clinic digitization articles) | P0 |
| PUB-22 | Blog Details | `/blog/[slug]` | Public | `GET /api/v1/public/blog/:slug` (full article, reading time, related posts) | P0 |
| PUB-23 | Privacy Policy | `/legal/privacy` | Public | DPDP Act 2023 notice, purpose limitation, DPO contact, retention schedule | P0, P6, P11 |
| PUB-24 | Terms and Conditions | `/legal/terms` | Public | SaaS terms, NMC compliance boundaries, marketplace terms | P0, P8, P9 |
| PUB-25 | Refund & Cancellation Policy | `/legal/refund-cancellation` | Public | Appointment, Home Healthcare escrow, and SaaS subscription refund policies | P8, P9 |
| PUB-26 | Security & Trust Center | `/security` | Public | TLS 1.3, AES-256, SHA-256 Rx verification, RBAC isolation, audit compliance | P1, P6, P11 |
| PUB-27 | Public Login Entry | `/login` | Public | Split-screen login (Email/Phone+Password, Mobile OTP, Demo quick-switch) | P1 |
| PUB-28 | Public Registration Entry | `/register` | Public | Role-guided registration (Patient, Clinic Owner, Home Healthcare Provider) | P1, P2, P9 |

---

## 2. Authentication & Onboarding Experience (21 Screens/States)

| ID | Screen / State | Web Route | Flutter Screen | Backend Endpoint | Phase |
| :--- | :--- | :--- | :--- | :--- | :--- |
| AUTH-01 | Welcome Screen | `/auth/welcome` | `WelcomeScreen` | Public | P1, P5 |
| AUTH-02 | Role Selection | `/auth/role-select` | `RoleSelectScreen` | Public | P1 |
| AUTH-03 | Unified Login | `/login` | `LoginScreen` | `/auth/login-password`, `/auth/request-otp` | P1 |
| AUTH-04 | Email Login Tab | `/login?mode=email` | — | `POST /api/v1/auth/login-password` | P1 |
| AUTH-05 | Mobile Number Login Tab | `/login?mode=mobile` | `MobileLoginScreen` | `POST /api/v1/auth/request-otp` | P1, P5 |
| AUTH-06 | Password Login Form | `/login?mode=password` | — | `POST /api/v1/auth/login-password` | P1 |
| AUTH-07 | OTP Verification | `/auth/otp` | `OtpVerificationScreen` | `POST /api/v1/auth/verify-otp` | P1, P5 |
| AUTH-08 | Forgot Password | `/auth/forgot-password` | — | `POST /api/v1/auth/forgot-password` | P1 |
| AUTH-09 | Reset Password | `/auth/reset-password` | — | `POST /api/v1/auth/reset-password` | P1 |
| AUTH-10 | Multi-Factor Authentication | `/auth/mfa` | — | `POST /api/v1/auth/mfa/verify` | P1 |
| AUTH-11 | Registration | `/register` | `PatientRegisterScreen` | `POST /api/v1/auth/register` | P1, P2 |
| AUTH-12 | Email Verification | `/auth/verify-email` | — | `POST /api/v1/auth/verify-email` | P1 |
| AUTH-13 | Account Activation | `/auth/activate` | — | `POST /api/v1/auth/activate` | P1 |
| AUTH-14 | Account Recovery | `/auth/recover` | — | `POST /api/v1/auth/recover` | P1 |
| AUTH-15 | Session Expired | `/auth/session-expired` | `SessionExpiredSheet` | `POST /api/v1/auth/refresh` | P1 |
| AUTH-16 | Account Suspended | `/auth/suspended` | `AccountSuspendedView` | Auth status check | P2 |
| AUTH-17 | Access Denied | `/auth/access-denied` | `AccessDeniedView` | RBAC 403 handler | P1, P3 |
| AUTH-18 | Terms & Privacy Consent | `/auth/consent` | `DpdpConsentScreen` | `POST /api/v1/auth/consent` | P0, P6 |
| AUTH-19 | Successful Registration | `/auth/success` | `RegistrationSuccessView` | Post-verify redirect | P1 |
| AUTH-20 | Logout Confirmation | `/auth/logout` (Modal + Route) | `LogoutDialog` | `POST /api/v1/auth/logout` | P1 |
| AUTH-21 | Role-Specific Onboarding Wizard | `/onboarding` | `PatientOnboardingScreen` | `/onboarding/clinics/*`, `/patient/profile-setup` | P2, P9 |

---

## 3. Super Admin Portal (29 Views under `/admin`)

| ID | Page Name | Route | Backend Endpoint | Phase |
| :--- | :--- | :--- | :--- | :--- |
| ADM-01 | Overview Dashboard | `/admin` | `GET /api/v1/admin/dashboard/overview` | P2 |
| ADM-02 | Platform Analytics | `/admin/analytics` | `GET /api/v1/admin/dashboard/clinic-trends` | P2, P8 |
| ADM-03 | Clinic Directory | `/admin/clinics` | `GET /api/v1/admin/clinics` | P2 |
| ADM-04 | Clinic Details | `/admin/clinics/[id]` | `GET /api/v1/admin/clinics/:id` | P2 |
| ADM-05 | Pending Clinic Approvals | `/admin/clinics/pending` | `GET /api/v1/admin/clinics?status=SUBMITTED,UNDER_REVIEW` | P2 |
| ADM-06 | Clinic Verification Workspace | `/admin/clinics/[id]/verify` | `POST /api/v1/admin/clinics/:id/{review,approve,request-correction,reject,suspend,reactivate}` | P2 |
| ADM-07 | Doctor Directory | `/admin/doctors` | `GET /api/v1/admin/doctors` | P2 |
| ADM-08 | Doctor Verification | `/admin/doctors/[id]` | `GET /api/v1/admin/doctors/:id`, `POST .../approve`, `.../reject` | P2 |
| ADM-09 | Healthcare Provider Verification | `/admin/providers` | `GET /api/v1/marketplace/admin/providers`, `POST .../verify` | P9 |
| ADM-10 | User Management | `/admin/users` | `GET /api/v1/admin/users`, `PATCH /api/v1/admin/users/:id` | P1, P2 |
| ADM-11 | Role & Permission Management | `/admin/roles` | `GET /api/v1/admin/roles`, `PUT /api/v1/admin/roles/:id/permissions` | P1 |
| ADM-12 | Subscription Management | `/admin/subscriptions` | `GET /api/v1/admin/subscriptions`, `POST .../manual-adjustment` | P8 |
| ADM-13 | Subscription Plan Configuration | `/admin/plans` | `GET /api/v1/clinic/subscriptions/plans`, `PUT /api/v1/admin/plans/:id` | P8 |
| ADM-14 | Payment Management | `/admin/payments` | `GET /api/v1/admin/payments` | P8 |
| ADM-15 | Revenue Analytics | `/admin/revenue` | `GET /api/v1/admin/revenue/analytics`, `/export` | P8 |
| ADM-16 | Marketplace Commissions | `/admin/commissions` | `GET /api/v1/marketplace/admin/overview` | P9 |
| ADM-17 | Provider Settlements | `/admin/settlements` | `GET /api/v1/admin/settlements`, `POST .../disburse` | P9 |
| ADM-18 | Refund Management | `/admin/refunds` | `GET /api/v1/admin/refunds`, `POST .../process` | P8, P9 |
| ADM-19 | Support Tickets | `/admin/support` | `GET /api/v1/admin/support-tickets`, `PATCH .../:id` | P11 |
| ADM-20 | Notification Management | `/admin/notifications` | `GET /api/v1/admin/notifications`, `POST .../broadcast` | P7 |
| ADM-21 | Integration Management | `/admin/integrations` | `GET /api/v1/admin/integrations`, `POST .../:id/{toggle,sync}` | P10 |
| ADM-22 | Audit Logs | `/admin/audit-logs` | `GET /api/v1/audit-logs` | P1, P11 |
| ADM-23 | Security Monitoring | `/admin/security` | `GET /api/v1/admin/security/events` | P11 |
| ADM-24 | System Health | `/admin/system-health` | `GET /api/v1/health`, `GET /metrics` | P11 |
| ADM-25 | Feature Flags | `/admin/feature-flags` | `GET /api/v1/admin/feature-flags`, `PATCH .../:key` | P10, P11 |
| ADM-26 | Platform Settings | `/admin/settings` | `GET / PUT /api/v1/admin/settings` | P2, P11 |
| ADM-27 | Administrator Profile | `/admin/profile` | `GET / PATCH /api/v1/users/me` | P1 |
| ADM-28 | Account Security | `/admin/security-settings` | `POST /api/v1/auth/change-password`, active sessions | P1 |
| ADM-29 | Global Admin Search Modal | Global (`Ctrl+K`) | `GET /api/v1/admin/search` | P2 |

---

## 4. Clinic Owner Portal (30 Views under `/owner`)

| ID | Page Name | Route | Backend Endpoint | Phase |
| :--- | :--- | :--- | :--- | :--- |
| OWN-01 | Overview Dashboard | `/owner` | `GET /api/v1/clinic/dashboard/overview` | P3, P8 |
| OWN-02 | Branch Management | `/owner/branches` | `GET /api/v1/clinics/:id/branches` | P2 |
| OWN-03 | Add Branch | `/owner/branches/new` | `POST /api/v1/clinics/:id/branches` | P2 |
| OWN-04 | Branch Details | `/owner/branches/[branchId]` | `GET / PATCH /api/v1/clinics/:id/branches/:bId` + schedules | P2 |
| OWN-05 | Doctor Management | `/owner/doctors` | `GET /api/v1/clinics/:id/doctors` | P2 |
| OWN-06 | Add Doctor | `/owner/doctors/new` | `POST /api/v1/clinics/:id/doctors` + credentials | P2 |
| OWN-07 | Doctor Profile | `/owner/doctors/[doctorId]` | `GET /api/v1/clinics/:id/doctors/:dId` | P2 |
| OWN-08 | Staff Management | `/owner/staff` | `GET /api/v1/clinics/:id/members` | P1, P2 |
| OWN-09 | Add Staff | `/owner/staff/new` | `POST /api/v1/clinics/:id/members` | P1, P2 |
| OWN-10 | Staff Permissions | `/owner/staff/permissions` | `PATCH /api/v1/clinics/:id/members/:mId` | P1 |
| OWN-11 | Patient Directory | `/owner/patients` | `GET /api/v1/clinic/patients` | P3 |
| OWN-12 | Appointment Calendar | `/owner/appointments` | `GET /api/v1/clinic/appointments` | P3, P4 |
| OWN-13 | Live Queue Overview | `/owner/queue` | `GET /api/v1/clinic/queue/live` | P4, P7 |
| OWN-14 | Doctor Schedules | `/owner/schedules` | `GET / PUT /api/v1/clinics/:id/doctors/:dId/schedules` | P2, P4 |
| OWN-15 | Consultation Fee Settings | `/owner/fees` | `PATCH /api/v1/clinics/:id/doctors/:dId` | P2, P3 |
| OWN-16 | Revenue Dashboard | `/owner/revenue` | `GET /api/v1/clinic/analytics` | P8 |
| OWN-17 | Financial Reports | `/owner/reports` | `GET /api/v1/clinic/billing/analytics` | P8 |
| OWN-18 | Expenses | `/owner/expenses` | `GET / POST /api/v1/clinic/expenses` | P8 |
| OWN-19 | Invoices | `/owner/invoices` | `GET /api/v1/clinic/subscriptions/invoices` | P8 |
| OWN-20 | Payment History | `/owner/payments` | `GET /api/v1/clinic/payments` | P3, P8 |
| OWN-21 | Subscription Details | `/owner/subscription` | `GET /api/v1/clinic/subscriptions/current` | P8 |
| OWN-22 | Upgrade Subscription | `/owner/subscription/upgrade` | `POST /api/v1/clinic/subscriptions/{create-order,verify-payment}` | P8 |
| OWN-23 | Notification Settings | `/owner/notifications` | `GET / PUT /api/v1/clinic/automation/settings` | P7 |
| OWN-24 | Clinic Branding | `/owner/branding` | `PATCH /api/v1/clinic/profile` (logo, accent, header) | P2, P6 |
| OWN-25 | Patient Feedback | `/owner/feedback` | `GET /api/v1/clinic/reviews` | P9 |
| OWN-26 | Business Analytics | `/owner/analytics` | `GET /api/v1/clinic-intelligence/{forecast,staffing,heatmap,no-shows}` | P10 |
| OWN-27 | Data Import & Export | `/owner/data` | `GET / POST /api/v1/clinic/data/{export,import}` | P8, P11 |
| OWN-28 | Support Center | `/owner/support` | `GET / POST /api/v1/clinic/support-tickets` | P11 |
| OWN-29 | Clinic Settings | `/owner/settings` | `GET / PATCH /api/v1/clinic/profile`, billing GSTIN profile | P3, P8 |
| OWN-30 | Owner Profile | `/owner/profile` | `GET / PATCH /api/v1/users/me` | P1 |

---

## 5. Receptionist Portal (20 Views under `/receptionist`)

| ID | Page Name | Route | Backend Endpoint | Phase |
| :--- | :--- | :--- | :--- | :--- |
| REC-01 | Reception Dashboard | `/receptionist` | `GET /api/v1/clinic/dashboard/receptionist` | P3 |
| REC-02 | Today's Appointments | `/receptionist/appointments` | `GET /api/v1/clinic/appointments?date=today` | P3, P4 |
| REC-03 | Patient Registration | `/receptionist/patients/new` | `POST /api/v1/clinic/patients` | P3 |
| REC-04 | Patient Search | `/receptionist/patients` | `GET /api/v1/clinic/patients?query=` | P3 |
| REC-05 | Patient Profile (Demographics Only) | `/receptionist/patients/[id]` | `GET /api/v1/clinic/patients/:id` (clinical notes masked) | P3, P6 |
| REC-06 | Book Appointment | `/receptionist/appointments/new` | `POST /api/v1/clinic/queue/book-slot` | P4 |
| REC-07 | Appointment Details | `/receptionist/appointments/[id]` | `GET /api/v1/clinic/appointments/:id` | P3 |
| REC-08 | Reschedule Appointment | `/receptionist/appointments/[id]/reschedule` | `PATCH /api/v1/clinic/appointments/:id` | P3, P4 |
| REC-09 | Cancel Appointment | `/receptionist/appointments/[id]/cancel` | `POST /api/v1/clinic/appointments/:id/cancel` | P3, P4 |
| REC-10 | Walk-In Registration | `/receptionist/walk-in` | `POST /api/v1/clinic/queue/walk-in` | P3, P4 |
| REC-11 | Generate Token | `/receptionist/tokens` | `POST /api/v1/clinic/queue/walk-in` / printable token modal | P4 |
| REC-12 | Live Queue Desk | `/receptionist/queue` | `GET /api/v1/clinic/queue/live` + call-next, hold, resume, cancel, priority, pause | P4, P7 |
| REC-13 | Patient Check-In | `/receptionist/check-in` | `POST /api/v1/clinic/appointments/:id/check-in` | P3, P4 |
| REC-14 | Doctor Availability | `/receptionist/doctors` | `GET /api/v1/clinics/:id/doctors` + schedules + active queue state | P2, P4 |
| REC-15 | Payment Collection | `/receptionist/payments/collect` | `POST /api/v1/clinic/payments` | P3 |
| REC-16 | Generate Receipt | `/receptionist/receipts/[id]` | `GET /api/v1/clinic/payments/:id/receipt` | P3 |
| REC-17 | Receipt History | `/receptionist/receipts` | `GET /api/v1/clinic/payments` | P3 |
| REC-18 | Waiting-Room TV Display | `/receptionist/waiting-room` (and `/display/[clinicId]`) | Live Socket.IO room + `GET /api/v1/clinic/queue/live` (zero PII) | P4, P7 |
| REC-19 | Notification Center | `/receptionist/notifications` | `GET /api/v1/notifications`, `POST /api/v1/clinic/queue/delay-alert` | P7 |
| REC-20 | Receptionist Settings | `/receptionist/settings` | Thermal slip defaults, keyboard shortcuts, profile | P3 |

---

## 6. Doctor Portal (21 Views under `/doctor`)

| ID | Page Name | Route | Backend Endpoint | Phase |
| :--- | :--- | :--- | :--- | :--- |
| DOC-01 | Doctor Dashboard | `/doctor` | `GET /api/v1/clinic/dashboard/doctor` | P3, P4 |
| DOC-02 | Today's Schedule | `/doctor/schedule` | `GET /api/v1/clinic/appointments?doctor_id=me` | P3, P4 |
| DOC-03 | Patient Queue | `/doctor/queue` | `GET /api/v1/clinic/queue/live` + call-next, start, complete, skip, recall, pause | P4, P7 |
| DOC-04 | Consultation Workspace | `/doctor/consultations/[appointmentId]` | Unified clinical cockpit (summary, alerts, vitals, notes, Rx, AI draft, follow-up) | P3, P6, P10 |
| DOC-05 | Patient Medical History | `/doctor/patients/[id]/history` | `GET /api/v1/clinic/patients/:id/medical-summary` + timeline | P3, P6 |
| DOC-06 | Vital Signs | `/doctor/consultations/[appointmentId]/vitals` | Vitals section + `PUT /api/v1/clinic/appointments/:id/notes` | P3, P6 |
| DOC-07 | Clinical Notes | `/doctor/consultations/[appointmentId]/notes` | Autosaved `PUT /api/v1/clinic/appointments/:id/notes` | P3 |
| DOC-08 | Diagnosis Documentation | `/doctor/consultations/[appointmentId]/diagnosis` | ICD-10 diagnosis picker & provisional/confirmed state | P3, P6 |
| DOC-09 | Prescription Editor | `/doctor/prescriptions/editor/[appointmentId]` | `POST/PATCH /api/v1/clinic/ehr/prescriptions` (Indian meds + kits) | P6 |
| DOC-10 | Prescription Preview | `/doctor/prescriptions/[id]/preview` | `POST .../finalize`, `GET .../pdf`, SHA-256 & QR preview | P6 |
| DOC-11 | Prescription History | `/doctor/prescriptions` | `GET /api/v1/clinic/ehr/prescriptions` + correction/void actions | P6 |
| DOC-12 | Laboratory Reports | `/doctor/labs` | `GET / POST /api/v1/lab-integration/{catalog,orders}` + AI extraction verification | P10 |
| DOC-13 | Diagnostic Documents | `/doctor/documents` | `GET / POST /api/v1/clinic/ehr/documents` | P6 |
| DOC-14 | Referral Management | `/doctor/referrals` | `GET / POST /api/v1/clinic/ehr/referrals` | P6 |
| DOC-15 | Follow-Up Scheduling | `/doctor/follow-ups` | `GET / POST /api/v1/clinic/ehr/follow-ups` | P6 |
| DOC-16 | AI Clinical Assistant | `/doctor/ai-assistant` | `POST /api/v1/ai/soap/{draft,approve}`, `POST /api/v1/ai/lab-report/extract` | P10 |
| DOC-17 | Teleconsultation Room | `/doctor/teleconsultation/[roomCode]` | `GET/POST /api/v1/teleconsultation/rooms`, WebRTC + Socket.IO + inline Rx | P10 |
| DOC-18 | Availability Settings | `/doctor/availability` | `GET / PUT /api/v1/clinics/:id/doctors/:dId/schedules` + break windows | P2, P4 |
| DOC-19 | Doctor Profile | `/doctor/profile` | `GET / PATCH /api/v1/clinics/:id/doctors/:dId` (MCRN, credentials) | P2 |
| DOC-20 | Notifications | `/doctor/notifications` | `GET /api/v1/notifications` | P7 |
| DOC-21 | Account Security | `/doctor/security` | Password change, active sessions, 2FA settings | P1 |

---

## 7. Patient Web Application (`/patient`) & Mobile Flutter App (`patient_app/`)

| ID | Screen Name | Web Route | Flutter Screen | Backend Endpoint | Phase |
| :--- | :--- | :--- | :--- | :--- | :--- |
| PAT-01 | Splash Screen | `/patient/splash` | `SplashScreen` | Session restore | P5 |
| PAT-02 | Welcome & Onboarding | `/patient/onboarding` | `OnboardingScreen` | Public | P5 |
| PAT-03 | Language Selection | `/patient/language` | `LanguageSelectionScreen` | Local + user preference | P5 |
| PAT-04 | Patient Login | `/login?role=patient` | `LoginScreen` | `/auth/request-otp` | P1, P5 |
| PAT-05 | OTP Verification | `/auth/otp` | `OtpVerifyScreen` | `/auth/verify-otp` | P1, P5 |
| PAT-06 | Patient Registration | `/register?role=patient` | `PatientRegisterScreen` | `/patient/profile-setup` | P0, P5 |
| PAT-07 | Home Dashboard | `/patient` | `HomeDashboardScreen` | Active ticket, next appt, quick search, shortcuts | P5, P7 |
| PAT-08 | Location Selection | `/patient/location` (Modal + Page) | `LocationPickerSheet` | City/geo selector | P5, P7 |
| PAT-09 | Doctor Discovery | `/patient/discover/doctors` | `DoctorDiscoveryScreen` | `GET /api/v1/discovery/doctors` | P4, P5 |
| PAT-10 | Clinic Discovery | `/patient/discover/clinics` | `ClinicDiscoveryScreen` | `GET /api/v1/discovery/clinics` | P4, P5 |
| PAT-11 | Specialty Selection | `/patient/discover/specialties` | `SpecialtyGridScreen` | `GET /api/v1/discovery/specialties` | P5 |
| PAT-12 | Search Results | `/patient/search` | `SearchResultsScreen` | `/discovery/{clinics,doctors}` | P4, P5 |
| PAT-13 | Search Filters | `/patient/search` (Drawer/Sheet) | `FilterBottomSheet` | Query params (`specialty`, `city`, `live_queue`) | P5 |
| PAT-14 | Doctor Profile | `/patient/doctors/[id]` | `DoctorDetailScreen` | `/discovery/doctors/:id` | P4, P5 |
| PAT-15 | Clinic Profile | `/patient/clinics/[id]` | `ClinicDetailScreen` | `/discovery/clinics/:id` | P4, P5 |
| PAT-16 | Booking Flow: Type Selection | `/patient/book/[doctorId]?step=type` | `BookingTypeScreen` | Fixed Slot vs Live Queue vs Teleconsult | P4, P10 |
| PAT-17 | Booking Flow: Date Selection | `/patient/book/[doctorId]?step=date` | `BookingDateScreen` | Calendar availability | P4 |
| PAT-18 | Booking Flow: Time-Slot Selection | `/patient/book/[doctorId]?step=slot` | `BookingSlotScreen` | `GET /api/v1/discovery/slots` | P4 |
| PAT-19 | Booking Flow: Confirmation | `/patient/book/[doctorId]?step=confirm` | `BookingConfirmScreen` | Patient/dependent + fee summary | P4 |
| PAT-20 | Booking Flow: Payment | `/patient/book/[doctorId]?step=pay` | `BookingPaymentScreen` | `POST /api/v1/patient/book-slot` / Razorpay order | P3, P8 |
| PAT-21 | Payment Success | `/patient/book/success` | `PaymentSuccessScreen` | Receipt & token display | P8 |
| PAT-22 | Payment Failure | `/patient/book/failed` | `PaymentFailureScreen` | Retry action & support | P8 |
| PAT-23 | Appointment Details | `/patient/appointments/[id]` | `AppointmentDetailScreen` | `GET /api/v1/patient/appointments/:id` | P4, P5 |
| PAT-24 | Live Queue & Traffic Intelligence | `/patient/queue` | `LiveQueueTrackerScreen` | `/patient/queue-ticket`, `/patient/traffic/departure-recommendation/:id`, Socket.IO | P4, P7 |
| PAT-25 | Smart Departure & Travel View | `/patient/queue#departure` | `DepartureAdvisoryCard` | Google Routes + Haversine fallback, 15m buffer | P7 |
| PAT-26 | Doctor Delay Notification View | `/patient/queue` (Alert State) | `DelayAlertBanner` | `delay_event_logs` + Socket.IO | P7 |
| PAT-27 | Appointment Rescheduling | `/patient/appointments/[id]/reschedule` | `RescheduleSheet` | `POST /api/v1/patient/appointments/:id/reschedule` | P4 |
| PAT-28 | Appointment Cancellation | `/patient/appointments/[id]/cancel` | `CancelBookingSheet` | `POST /api/v1/patient/appointments/:id/cancel` | P4 |
| PAT-29 | Appointment History | `/patient/appointments` | `AppointmentsScreen` | `GET /api/v1/patient/appointments` | P5 |
| PAT-30 | Medical Records Vault | `/patient/records` | `HealthRecordsScreen` | `/patient/prescriptions`, `/documents`, `/timeline` | P6 |
| PAT-31 | Prescription List | `/patient/records?tab=prescriptions` | `PrescriptionsTab` | `GET /api/v1/patient/prescriptions` | P6 |
| PAT-32 | Prescription Details | `/patient/prescriptions/[id]` | `PrescriptionDetailScreen` | Meds, SHA-256 hash, QR, PDF download | P6 |
| PAT-33 | Laboratory Reports | `/patient/records?tab=labs` | `LabReportsTab` | `GET /api/v1/patient/documents` | P6, P10 |
| PAT-34 | Medical Document Upload | `/patient/records/upload` | `UploadDocumentSheet` | `POST /api/v1/patient/documents` | P6 |
| PAT-35 | Secure Record Sharing | `/patient/records/share` | `RecordSharingScreen` | `POST/GET/DELETE /api/v1/sharing/*` | P6, P10 |
| PAT-36 | Family Profiles | `/patient/family` | `FamilyProfilesScreen` | `GET/POST /api/v1/patient/dependents` (max 8) | P0 |
| PAT-37 | Guardian Consent | `/patient/family/consent` | `GuardianConsentScreen` | Minor DPDP parental consent | P0 |
| PAT-38 | Home Healthcare Marketplace | `/patient/marketplace` | `MarketplaceHomeScreen` | `GET /api/v1/marketplace/{categories,services,providers}` | P9 |
| PAT-39 | Marketplace Provider Profile | `/patient/marketplace/providers/[id]` | `ProviderProfileScreen` | `GET /api/v1/marketplace/providers/:id` | P9 |
| PAT-40 | Service Booking & Checkout | `/patient/marketplace/book/[serviceId]` | `BookHomeServiceScreen` | `POST /api/v1/marketplace/bookings` | P9 |
| PAT-41 | Home Booking Tracking | `/patient/marketplace/bookings/[id]` | `TrackHomeVisitScreen` | `GET /api/v1/marketplace/bookings/:id` | P9 |
| PAT-42 | Teleconsultation Room | `/patient/teleconsultation/[roomCode]` | `TeleconsultRoomScreen` | `/teleconsultation/rooms/:code/join` + WebRTC | P10 |
| PAT-43 | AI Healthcare Assistant | `/patient/assistant` | `AiAssistantScreen` | `POST /api/v1/ai/assistant/query` (112/108 triage) | P10 |
| PAT-44 | Notification Center | `/patient/notifications` | `NotificationCenterScreen` | `GET /api/v1/notifications` | P7 |
| PAT-45 | Help & Support | `/patient/support` | `SupportScreen` | `GET/POST /api/v1/patient/support-tickets` | P11 |
| PAT-46 | Feedback & Reviews | `/patient/reviews` | `ReviewsScreen` | `POST /api/v1/marketplace/review` | P9 |
| PAT-47 | Patient Profile | `/patient/profile` | `ProfileScreen` | `GET/PATCH /api/v1/users/me` + ABHA link | P1, P10 |
| PAT-48 | Language, Privacy, Consent & Deletion | `/patient/settings` | `SettingsScreen` | Language, DPDP consents, `DELETE /api/v1/patient/account` | P0, P11 |

---

## 8. Home Healthcare Marketplace & Healthcare Provider Portal (22 Provider Views + Marketplace)

| ID | Page Name | Route | Backend Endpoint | Phase |
| :--- | :--- | :--- | :--- | :--- |
| MKT-01 | Marketplace Homepage | `/marketplace` (and `/patient/marketplace`) | Categories, verified providers, transparent pricing | P9 |
| MKT-02 | Service Categories | `/marketplace/categories` | `GET /api/v1/marketplace/categories` | P9 |
| MKT-03 | Service & Provider Search | `/marketplace/search` | `GET /api/v1/marketplace/services` & `/providers` | P9 |
| MKT-04 | Provider Profile & Verification | `/marketplace/providers/[id]` | `GET /api/v1/marketplace/providers/:id` | P9 |
| MKT-05 | Service Details & Checkout | `/marketplace/services/[id]` | `GET /api/v1/marketplace/availability`, `POST /bookings` | P9 |
| MKT-06 | Booking History, Refunds, Disputes | `/patient/marketplace/bookings` | Bookings list, cancel, refund status, complaint submit | P9 |
| PRV-01 | Provider Registration | `/provider/register` | `POST /api/v1/marketplace/provider/register` | P9 |
| PRV-02 | Credential Upload | `/provider/credentials` | `POST /api/v1/marketplace/provider/credentials` | P9 |
| PRV-03 | Verification Status | `/provider/verification` | `GET /api/v1/marketplace/provider/dashboard` | P9 |
| PRV-04 | Provider Dashboard | `/provider` | `GET /api/v1/marketplace/provider/dashboard` | P9 |
| PRV-05 | Service Management | `/provider/services` | `GET / PUT /api/v1/marketplace/provider/services` | P9 |
| PRV-06 | Pricing Management | `/provider/pricing` | Custom price overrides within policy | P9 |
| PRV-07 | Availability Calendar | `/provider/availability` | `GET / PUT /api/v1/marketplace/provider/availability` | P9 |
| PRV-08 | Service Area Management | `/provider/service-areas` | Postal codes & radius (30m buffer) | P9 |
| PRV-09 | Incoming Booking Requests | `/provider/requests` | `REQUESTED` / `ASSIGNED` gigs (masked addresses) | P9 |
| PRV-10 | Accepted Bookings | `/provider/bookings` | `ACCEPTED` / `CONFIRMED` gigs | P9 |
| PRV-11 | Booking Details | `/provider/bookings/[id]` | `GET /api/v1/marketplace/bookings/:id` (unmasked after ACCEPT) | P9 |
| PRV-12 | Travel Status Update | `/provider/bookings/[id]#travel` | `POST .../status` (`PROVIDER_EN_ROUTE`) | P9 |
| PRV-13 | Patient Arrival Confirmation | `/provider/bookings/[id]#arrival` | `POST .../status` (`ARRIVED`, 4-digit OTP) | P9 |
| PRV-14 | Service Completion & Notes | `/provider/bookings/[id]#complete` | `POST .../complete` (vitals + clinical checklist) | P9 |
| PRV-15 | Earnings & Commission Details | `/provider/earnings` | Net payout (85% + travel) & 15% fee ledger | P9 |
| PRV-16 | Settlement History & Payouts | `/provider/settlements` | T+1 payouts & UPI/Bank settings | P9 |
| PRV-17 | Reviews & Support & Profile | `/provider/reviews`, `/provider/support`, `/provider/profile` | Ratings, tickets, profile | P9 |

---

## 9. System & Error Pages (9 Required Pages)

| ID | Error / System State | Web Route | Recovery Actions |
| :--- | :--- | :--- | :--- |
| SYS-01 | 400 Bad Request | `/error/400` | Clear field guidance, reset form, back to previous page |
| SYS-02 | 401 Unauthorized | `/error/401` | Redirect to `/login` preserving return URL |
| SYS-03 | 403 Access Denied | `/error/403` | Role explanation, switch portal, contact clinic admin |
| SYS-04 | 404 Page Not Found | `/error/404` & `not-found.tsx` | Search bar, role dashboard shortcut, homepage link |
| SYS-05 | 429 Too Many Requests | `/error/429` | Live cooldown countdown timer, retry button |
| SYS-06 | 500 Internal Server Error | `/error/500` & `error.tsx` | Request ID copy, retry action, support link |
| SYS-07 | 503 Service Unavailable | `/error/503` | System health status link, auto-retry indicator |
| SYS-08 | Offline Mode | `/offline` | Cached queue/schedule banner, reconnect listener |
| SYS-09 | Maintenance Mode | `/maintenance` | Scheduled maintenance window & emergency helpline note |
