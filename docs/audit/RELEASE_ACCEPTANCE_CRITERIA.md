# Smart Clinic OS — Release Acceptance Criteria

**Document ID:** SCO-AUDIT-008  

Release status may ONLY be declared ready for controlled pilot/staging when all technical gates below pass with zero unresolved critical/high defects, AND commercial/legal external blockers are explicitly resolved prior to public healthcare launch:

1. All 9 user roles (`SUPER_ADMIN`, `CLINIC_OWNER`, `BRANCH_ADMIN`, `DOCTOR`, `RECEPTIONIST`, `PATIENT`, `HOME_PROVIDER`, `FINANCE_ADMIN`, `SUPPORT_ADMIN`) enforced on backend endpoints and frontend shells.
2. Refresh-token rotation, privileged MFA challenge, rate limiting, and sensitive log redaction verified via automated security tests.
3. 40-Step Mandatory End-to-End Business Journey (`tests/e2e_40_step_journey.test.mjs`) passes end-to-end against live backend + database + backup restore.
4. Sustained Concurrency & Load Test (`tests/load_test.mjs`) verifies zero duplicate queue tokens, zero double-booked slots, and records true p50/p95/p99 latency and error rate.
5. Next.js production build (`next build`) compiles all routes with zero errors, and Playwright E2E/Visual QA passes across desktop, tablet, and mobile with zero 5xx errors or overflows.
6. External dependency blockers (live Razorpay merchant keys, Google Maps API key, NHA ABDM production keys, live SMS/WhatsApp DLT templates, Coturn TURN server, Flutter APK compilation on SDK host, legal/DPO/clinical sign-off) are tracked transparently in the Blocker Register — never misrepresented as live production approvals.
