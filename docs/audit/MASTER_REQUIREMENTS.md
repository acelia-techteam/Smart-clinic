# Smart Clinic OS — Master Consolidated Requirements Specification

**Document ID:** SCO-AUDIT-001  
**Source Corpus:** Phase 0 through Phase 11 (`document.zip` — 133 files inspected) + Master Development Prompt  
**Status:** Reconciled Baseline  

---

## 1. Functional Domains Consolidated

| Domain ID | Phase Origin | Requirement Summary | Criticality |
| :--- | :--- | :--- | :--- |
| **REQ-01** | P0, P1 | Multi-tenant RBAC supporting 9 roles (`SUPER_ADMIN`, `CLINIC_OWNER`, `BRANCH_ADMIN`, `DOCTOR`, `RECEPTIONIST`, `PATIENT`, `HOME_PROVIDER`, `FINANCE_ADMIN`, `SUPPORT_ADMIN`) with backend & DB tenant enforcement | Release-Blocking |
| **REQ-02** | P1 | Dual Auth: Email/Mobile+Password (`bcrypt`) + Mobile OTP (120s TTL, 30s cooldown, max 3 attempts), JWT access + refresh-token rotation + JTI blacklist logout, privileged MFA | Release-Blocking |
| **REQ-03** | P2 | 5-step resumable Clinic Onboarding, CEA/GST compliance upload, Super Admin verification FSM (`DRAFT`->`SUBMITTED`->`UNDER_REVIEW`->`APPROVED`/`NEEDS_CORRECTION`/`REJECTED`/`SUSPENDED`), Doctor MCRN verification | Release-Blocking |
| **REQ-04** | P3 | Clinic Operations: Multi-branch schedules, Patient directory with strict Receptionist zero-PHI isolation, duplicate phone detection, CSV import/merge, POS receipts (`RCP-YYYYMM-NNNN-<id>`), adjustments/refunds | Release-Blocking |
| **REQ-05** | P4 | Hybrid OPD Queue: Fixed-slot (`SELECT FOR UPDATE` / transaction lock), Live Queue, Walk-in (`< 20s`), Teleconsult, Emergency priority override (audit reason), Atomic tokens (`A001`), 8-state Queue FSM, Socket.IO + polling fallback, Waiting-Room TV (`Zero PHI`), Lobby Kiosk | Release-Blocking |
| **REQ-06** | P5 | Flutter Patient Mobile App (Material 3 Mint & Teal, EN/HI i18n, Android/iOS source, FCM channels, QR check-in, Health Vault, Home Care, AI Triage, unit/widget tests) | Release-Blocking (Source + Tests; APK blocked without local Flutter SDK) |
| **REQ-07** | P6 | EHR & Digital Prescriptions: Allergies/Vitals/Observations/ICD-10, Draft vs Finalized/Published/Corrected/Voided Rx lifecycle, Schedule H/H1/X safeguards, A4 vector PDF, SHA-256 checksum + QR verify (Non-PHI), 15MB Diagnostic Docs, Follow-ups, Referrals | Release-Blocking |
| **REQ-08** | P7 | Smart Traffic Intelligence: Dynamic EWT + confidence (`HIGH`/`MEDIUM`/`LOW`), Departure Time = Turn ETA - Transit - Buffer, Google Routes v2 + Haversine 1.35x fallback, 10-min 3-decimal SHA-256 cache, 14 journey states, Delay alerts, Automation logs & idempotency | Release-Blocking |
| **REQ-09** | P8 | SaaS Billing & Analytics: Trial/Basic/Pro/Enterprise + Coupons/Discounts, Plan entitlement caps (`403 PLAN_LIMIT_EXCEEDED`), Razorpay order/HMAC signature/idempotent webhooks, 18% GST (`CGST+SGST` vs `IGST`), `INV-YYYYMM-XXXX` PDF, Read-only EHR on Past-Due/Suspended, Dual Clinic Margin & Super Admin MRR/ARR | Release-Blocking |
| **REQ-10** | P9 | Home Healthcare Marketplace: 6 categories, 7 services, Provider council verification, 30m travel buffer, Score-based assignment, Address masking (`[Address Protected]`) until `ACCEPTED`, 4-digit Arrival OTP, Clinical visit notes, 15% commission + 85%+travel payout, T+1 settlements, Verified reviews | Release-Blocking |
| **REQ-11** | P10 | Ecosystem & AI Safety: Assistive Draft-Only SOAP notes (mandatory doctor approval), Lab Report Extraction + verification, Patient Assistant with 112/108 red-flag interruption, WebRTC Teleconsultation rooms + HMAC tokens, ABDM/ABHA Sandbox + HL7 FHIR R4 Bundle, Lab/Pharmacy adapters & inventory batch/expiry tracking | Release-Blocking (Sandbox adapters clearly labeled) |
| **REQ-12** | P11 | Production Readiness & DevOps: Docker Compose (`api`, `web`, `postgres`, `redis`, `nginx`, `prometheus`, `grafana`), GitHub Actions CI, OpenAPI 3.0 `/docs`, Rate Limiting, Redacted Logger, Backup/Restore verification script, 40-Step E2E & Load tests | Release-Blocking |
