# Smart Clinic OS — UI Defect Resolution Report

**Document ID:** SCO-UI-AUDIT-002  
**Audit Cycle:** Post-Build Playwright Visual (`tests/visual-qa.mjs`) & Full Interactive UI Journey QA (`tests/full_ui_journey_qa.mjs` — Next.js `15.5.29`)

---

## Defects Identified & Resolved

| ID | Severity | Affected Screen / Component | Defect Description | Resolution & Verification |
| :--- | :--- | :--- | :--- | :--- |
| DEF-01 | High | `GET /api/v1/marketplace/*` & `/pricing` | Express `router.use(authenticate())` inside `clinic.routes.js` and `patient.routes.js` intercepted unauthenticated public requests to `/marketplace` and `/clinic/subscriptions/plans`, causing 401 errors. | Moved `/clinic/subscriptions/plans` to `public.routes.js` and scoped `authenticate()` strictly to `/clinic`, `/clinics`, `/clinic-intelligence`, `/patient`, and authenticated `/sharing` routes. Verified `0` 401/500 errors in re-run. |
| DEF-02 | Medium | `/receptionist/waiting-room` | Outer container used `<div>` instead of semantic `<main id="main-content">`. | Replaced outer element with `<main id="main-content">`. Verified `missing_main_landmarks: []` across all 72 visual checks. |
| DEF-03 | Medium | `/receptionist/queue` | Live Queue Desk defaulted to the first alphabetical doctor (`Dr. Arjun Mehta`, 0 waiting) and placed a second `<select>` inside the top header bar causing header button wrapping. | Updated initial doctor selection to pick the first doctor with active queue entries (`Dr. Sunita Deshmukh`) and moved the doctor selector into a clean page-level control bar. |
| DEF-04 | Low | `/doctor/consultations/[appointmentId]` | Patient header displayed `"None known"` allergies inside a red danger alert container. | Added check so red danger styling only triggers when an actual allergy exists; `"None known"` displays in calm mint styling. |
| DEF-05 | Low | `PortalShell` Header | `user.full_name.split(' ')[0]` truncated `"Dr. Sunita Deshmukh"` to `"Dr."`. | Updated display helper to keep `"Dr. <FirstName>"` / `"Sister <FirstName>"` intact. |
| DEF-06 | High | `Next.js 15` Async Route `params` & Fonts | `@next/font/google` threw webpack build error on `Plus Jakarta Sans` / `Manrope` in Next `15.5.29`, and dynamic `[...]` client routes accessed `params.id` synchronously. | Loaded Google Fonts stylesheet cleanly in `app/layout.jsx`, converted 18 dynamic client routes to `useParams()`, and converted `solutions/[slug]/page.jsx` to `async` `await params`. Verified `56/56` routes built cleanly. |
| DEF-07 | Medium | `/patient/book/[doctorId]` Date Picker | Date buttons used `toISOString()` UTC formatting (shifting IST morning dates by 1 day) and retained stale `selectedSlot` state when switching onto a doctor's closed day (`Sunday`). | Added timezone-safe `getLocalDateIso()` in `web/src/lib/clinicians.js`, reset `selectedSlot` on date change, and rendered an explicit `"No consultation slots available on this date"` notice when slots are empty. Verified via `full_ui_journey_qa.mjs` (`14/14` journeys passed). |
