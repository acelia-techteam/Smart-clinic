# Smart Clinic OS — Master Implementation & Hardening Plan

**Document ID:** SCO-AUDIT-005  

## Execution Phases
1. **Audit & Reconciliation (Complete):** Consolidate Phase 0–11 specs, reconcile pricing/commissions/stack conflicts, build Gap Analysis & RTM.
2. **Phase 1–2 Hardening (RBAC, Auth, Security, OpenAPI):** Add all 9 roles (`BRANCH_ADMIN`, `FINANCE_ADMIN`, `SUPPORT_ADMIN`), refresh-token JTI rotation, privileged MFA challenge, redacted structured logging, sliding-window rate limits (`60/min` auth, `400/min` API), file validation, OpenAPI 3.0 `/openapi.json` & `/docs`.
3. **Phase 3–4–6–7–8–9–10 Gap Closure:** Schedule H/H1/X medication checks, QR self check-in, Self-Service Kiosk, WhatsApp booking simulator, CSV patient import & duplicate merge, Pharmacy inventory batch/expiry tracking, Coupons/discounts, Read-only EHR on past-due/suspended subscriptions, Graceful queue polling fallback.
4. **Phase 5 Flutter & Docs Completion:** Add Flutter widget/unit tests, extra mobile screens, iOS `Info.plist`, and complete all 6 empty Phase 5 docs honestly.
5. **Phase 11 DevOps, Load, 40-Step E2E & Deliverables:** Ship Dockerfiles, Compose, Nginx, Prometheus/Alertmanager, GitHub Actions CI, PostgreSQL 16 + RLS schema, backup/restore verification script, 40-step automated E2E business journey, load test (p50/p95/p99), Role User Manuals, Blocker Register, and Final Project Report.
