# Smart Clinic OS — UI Acceptance Criteria & Traceability Matrix

**Document ID:** SCO-UI-DOC-008  
**Version:** 1.0.0  

---

## 1. Mandatory Functional & Design Gates

1. **Zero Dead UI Policy:**
   - Every sidebar link, header button, card action, CTA, tab, filter, search bar, pagination button, export button, and modal submit button performs a real backend operation or navigates to a real authorized route.
   - Zero hardcoded fake production metrics or fabricated customer testimonials/logos. All seeded metrics come from live database queries labeled clearly as seeded clinic/platform operational records.
2. **Complete State Coverage:**
   - Every data-driven screen supports: `Loading` (skeleton), `Empty` (actionable empty state), `Error` (retry button + helpful copy), `Success` (toast/confirmation), and `Permission Denied / Session Expired` handling.
3. **Role-Based Security in UI & API:**
   - Receptionist views never display clinical diagnosis notes, prescriptions, or allergy details (enforced both by API field filtering and UI).
   - Doctor Rx publishing requires verified MCRN and transitions `DRAFT` -> `FINALIZED`/`PUBLISHED` with SHA-256 hash & QR verify URL.
   - AI SOAP drafts and lab extractions explicitly show `"AI-Generated Draft — Requires Doctor Approval"` and cannot persist without explicit approval.
   - Home provider views mask patient street address until booking status is `ACCEPTED` or later.
   - Suspended/Past-Due clinic subscriptions keep EHR read-only while blocking new queue operations.
4. **Smart Queue & Traffic Intelligence Verification:**
   - Displays all 12 core metrics (token, active token, ahead count, wait range, expected consultation time, queue progress, doctor availability, travel time, departure time, arrival buffer, last updated, live vs fallback traffic source).
   - Supports all 14 documented status states with accessible text alternatives.
   - Updates live across portals via Socket.IO without full-page refresh.
5. **Responsive & Theme Parity:**
   - Verified via headless browser automation (Playwright) across `375px` (mobile), `768px` (tablet), and `1440px` (desktop), checking `scrollWidth <= innerWidth` (zero horizontal overflow), zero console/network 500 errors, and Light + Dark theme contrast.
6. **Core Web Vitals & Performance:**
   - Static/SSR optimization, code splitting per portal route, debounced search, paginated API tables.

---

## 2. Traceability Matrix (Phases 0–11 -> UI Modules)

| Phase | Core Requirements | Target UI Portals & Pages |
| :--- | :--- | :--- |
| **P0** | Mint/Teal Design System, DPDP Notice, 6 Personas, SCHID, 8 Family Dependents | Design Tokens, Public Legal/Privacy, Auth Consent, Patient Family |
| **P1** | OTP + Password Auth, JWT Rotation, RBAC Matrix, Audit Logs | Login, OTP, Register, Admin Users/Roles/Audit Logs |
| **P2** | 5-Step Clinic Onboarding, Verification FSM, Branches, Doctor MCRN & Schedules | `/onboarding`, `/admin/clinics/*`, `/admin/doctors/*`, `/owner/branches/*` |
| **P3** | Patient Directory, Walk-in Registration, Consultation Notes, Append-only POS Receipts | `/receptionist/*`, `/doctor/consultations/*`, `/owner/payments` |
| **P4** | Hybrid Queue FSM (8 states), Atomic Tokens (`A001`), Priority Override, Socket.IO TV Display | `/receptionist/queue`, `/receptionist/waiting-room`, `/doctor/queue`, `/patient/queue` |
| **P5** | Flutter Android Patient App, Discovery, Booking, FCM Channels | `patient_app/` + `/patient/*` web parity |
| **P6** | EHR Prescriptions (`DRAFT`->`PUBLISHED`->`CORRECTED`/`VOIDED`), SHA-256 QR, 15MB Lab Docs, Consent | `/doctor/prescriptions/*`, `/patient/records`, `/doctors/verify-rx` |
| **P7** | Dynamic EWT Confidence, Departure Buffer, Maps + Haversine Fallback, Automation Settings, Delay Alerts | `/patient/queue`, `/owner/notifications`, `/doctor/queue` delay modal |
| **P8** | SaaS Plans (Basic/Pro/Enterprise), 18% GST (`CGST+SGST`/`IGST`), Razorpay Checkout/Webhooks, Invoices, MRR/ARR | `/pricing`, `/owner/subscription`, `/owner/revenue`, `/admin/revenue`, `/admin/subscriptions` |
| **P9** | Home Healthcare Marketplace (6 categories, 7 services), Provider Verification, Masked Address, 15% Commission, T+1 Payouts | `/marketplace/*`, `/patient/marketplace/*`, `/provider/*`, `/admin/providers`, `/admin/settlements` |
| **P10** | ABDM/ABHA FHIR Export, AI SOAP & Lab Extraction (Draft-Only), 112/108 Triage, WebRTC Teleconsult, Lab/Pharmacy Orders, Record Sharing | `/doctor/ai-assistant`, `/doctor/teleconsultation/*`, `/patient/assistant`, `/patient/records/share`, `/admin/integrations`, `/owner/analytics` |
| **P11** | Health & Prometheus Metrics, Security Audit, Backup/DR, Support Tickets, Feature Flags | `/admin/system-health`, `/admin/security`, `/admin/feature-flags`, `/admin/support`, `/error/*` |
