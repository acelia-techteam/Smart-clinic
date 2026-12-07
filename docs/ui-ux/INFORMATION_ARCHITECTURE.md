# Smart Clinic OS — Information Architecture

**Document ID:** SCO-UI-DOC-003  
**Version:** 1.0.0  

---

## 1. Global Application Topology

```text
Smart Clinic OS Web & Mobile Ecosystem
├── Public Marketing & Discovery (Unauthenticated)
│   ├── Brand & Solutions (/, /about, /product, /solutions/*)
│   ├── Directory & Booking Entry (/doctors, /doctors/[id], /clinics, /clinics/[id], /marketplace)
│   ├── Commercial & Trust (/pricing, /request-demo, /contact, /faq, /help, /blog/*, /security, /legal/*)
│   └── Auth & Onboarding (/login, /register, /auth/*, /onboarding)
│
├── Role-Isolated Authenticated Portals (Next.js App Shell)
│   ├── Super Admin Portal (/admin/*)         — Role: SUPER_ADMIN
│   ├── Clinic Owner Portal (/owner/*)        — Role: CLINIC_OWNER (Multi-branch scope)
│   ├── Receptionist Portal (/receptionist/*) — Role: RECEPTIONIST (Zero PHI clinical notes)
│   ├── Doctor Portal (/doctor/*)             — Role: DOCTOR (Full clinical workspace)
│   ├── Patient Web App (/patient/*)          — Role: PATIENT (Personal + Family + Marketplace)
│   └── Provider Portal (/provider/*)         — Role: HOME_PROVIDER (Home Care Ops & Payouts)
│
├── Dedicated Full-Screen Operational Views
│   ├── Waiting-Room TV Display (/display/[clinicId], /receptionist/waiting-room)
│   └── Teleconsultation Video Rooms (/doctor/teleconsultation/[code], /patient/teleconsultation/[code])
│
└── Flutter Android Patient App (patient_app/)
    └── 5-Tab Bottom Navigation: Home | Appointments | Live Queue / Book | Health Records | Profile
```

---

## 2. Navigation Hierarchy Per Role

### 2.1 Desktop App Shell Structure (Admin, Owner, Receptionist, Doctor, Provider)
- **Left Collapsible Sidebar (260px expanded / 76px collapsed):**
  - Brand Mark (`Smart Clinic OS` + Portal Badge)
  - Role-specific grouped navigation items (max 2 levels)
  - Quick portal/branch context footer + Help link
- **Top Sticky Header (64px):**
  - Sidebar collapse toggle + Mobile drawer trigger
  - Breadcrumb trail & Page Title
  - Branch Switcher (Owner, Receptionist, Doctor)
  - Global Search (`Ctrl+K` command/search bar)
  - Theme Toggle (Light / Dark / System) & Language Switcher (`EN` / `हिन्दी`)
  - Notification Bell (unread badge + slide-over panel)
  - User Profile Menu (Profile, Security, Role Switcher for Demo/Multi-role, Logout)

### 2.2 Role Sidebar Maps
- **Super Admin (`/admin`):**
  - *Overview:* Dashboard, Platform Analytics, System Health
  - *Verification & Directory:* Pending Approvals, Clinics, Doctors, Home Providers, Users & Roles
  - *Revenue & Billing:* Revenue Analytics, Subscriptions, Plans, Payments, Commissions, Settlements, Refunds
  - *Platform & Governance:* Integrations, Feature Flags, Notifications, Support Tickets, Audit Logs, Security Monitoring, Platform Settings
- **Clinic Owner (`/owner`):**
  - *Operations:* Overview, Live Queue, Appointment Calendar, Patient Directory
  - *Facility & Team:* Branches, Doctors, Doctor Schedules, Staff & Permissions, Fee Settings
  - *Financials & Plan:* Revenue Dashboard, Financial Reports, Invoices, Payment History, Expenses, Subscription & Upgrade
  - *Intelligence & Settings:* Business Analytics, Patient Feedback, Notification Automation, Clinic Branding, Data Import/Export, Support, Clinic Settings
- **Receptionist (`/receptionist`):**
  - *Front Desk:* Dashboard, Walk-In Registration, Live Queue Desk, Patient Check-In, Today's Appointments, Book Appointment
  - *Patients & Doctors:* Patient Search, Register Patient, Doctor Availability
  - *Billing & Display:* Collect Payment, Receipt History, Waiting-Room TV Display, Notifications, Settings
- **Doctor (`/doctor`):**
  - *OPD & Clinical:* Dashboard, Patient Queue, Today's Schedule, Prescriptions, Follow-Ups, Referrals
  - *Diagnostics & Virtual:* Lab Reports, Diagnostic Documents, Teleconsultation, AI Clinical Assistant
  - *Preferences:* Availability & Breaks, Doctor Profile, Notifications, Account Security
- **Home Provider (`/provider`):**
  - *Work & Visits:* Dashboard, Incoming Requests, Accepted Bookings, Verification Status
  - *Catalog & Schedule:* Services & Pricing, Availability Calendar, Service Areas
  - *Payouts & Profile:* Earnings & Commissions, Settlements & Payouts, Reviews, Support, Profile

### 2.3 Patient Navigation Architecture (Web & Flutter Mobile)
- **Mobile (< 768px) Bottom Navigation (5 primary tabs):**
  1. `Home` (`/patient`)
  2. `Appointments` (`/patient/appointments`)
  3. `Queue / Book` (`/patient/queue` — highlighted Teal central pill)
  4. `Records` (`/patient/records`)
  5. `Profile` (`/patient/profile`)
- **Desktop (>= 1024px):** Clean left rail adding quick links to `Discover Doctors`, `Smart Queue`, `Home Healthcare`, `AI Assistant`, `Family Profiles`, and `Settings`.

---

## 3. Route Protection & Deep-Linking Matrix

| Route Prefix | Allowed Roles | Unauthenticated Redirect | Unauthorized (`403`) Action |
| :--- | :--- | :--- | :--- |
| `/admin/*` | `SUPER_ADMIN` | `/login?next=/admin` | Render `/auth/access-denied` |
| `/owner/*` | `CLINIC_OWNER` | `/login?next=/owner` | Render `/auth/access-denied` |
| `/receptionist/*` | `RECEPTIONIST`, `CLINIC_OWNER` | `/login?next=/receptionist` | Render `/auth/access-denied` |
| `/doctor/*` | `DOCTOR` | `/login?next=/doctor` | Render `/auth/access-denied` |
| `/patient/*` | `PATIENT` | `/login?role=patient` | Render `/auth/access-denied` |
| `/provider/*` | `HOME_PROVIDER` | `/login?role=provider` | Render `/auth/access-denied` |
| `/onboarding/*` | `CLINIC_OWNER`, `HOME_PROVIDER` | `/login?next=/onboarding` | Render `/auth/access-denied` |
| `/display/[clinicId]` | Public non-PII TV token / Staff | N/A (masked tokens only) | N/A |
