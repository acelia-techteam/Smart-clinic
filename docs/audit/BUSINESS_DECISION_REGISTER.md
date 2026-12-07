# Smart Clinic OS — Canonical Decision Log (`DEC-001` to `DEC-008` & Business Decisions)

**Document ID:** SCO-AUDIT-007  

---

## 1. Architecture & Clinical Decisions (`DEC-001` – `DEC-008`)

| Decision ID | Decision Topic | Spec / Review Choice | Current Repository Implementation | Final Status |
| :--- | :--- | :--- | :--- | :--- |
| **DEC-001** | Prescription legal signature | Class 3 DSC token or Aadhaar e-Sign | `ehrService.js` generates SHA-256 tamper digest + QR now and strictly blocks production publishing (`403 ESIGN_APPROVAL_REQUIRED`) when `PRODUCTION_REQUIRE_ESIGN=true` without `AADHAAR_ESIGN_PROVIDER`. | **`OPEN` (`BLK-008`: External CCA ESP needed)** |
| **DEC-002** | Walk-in vs Fixed Slot ratio | 60% slot / 40% walk-in balance guideline | Unified hybrid queue (`appointments` + `queue_entries`) arbitrates slots and walk-ins via per-clinic/doctor `queue_policies` (`walk_in_ratio_pct: 40`, `slot_ratio_pct: 60`, `allow_walk_ins`, `allow_live_queue`, `max_daily_capacity`, `avg_consultation_minutes`, `grace_period_minutes`) configurable via `GET/PUT /clinic/queue/policies` and `/owner/ops/fees`. | **`RESOLVED` (Schema, API & UI implemented)** |
| **DEC-003** | Patient convenience fee | Clinic chooses absorbed vs ₹10 patient fee | `BIZ-03` adopts **`₹0` default** stored per doctor policy (`queue_policies.patient_convenience_fee_inr`), clinic-absorbed via SaaS and configurable via `PUT /clinic/queue/policies`. | **`RESOLVED` (Implemented in schema & API)** |
| **DEC-004** | Home care payment release | Release ONLY after Patient Arrival OTP + Provider Clinical Checklist | `marketplaceService.js` enforces 4-digit `arrival_otp` strictly on transition to `ARRIVED`; `marketplace.routes.js` & `provider/bookings/[id]` enforce prior OTP arrival + non-empty `checklist` before scheduling `T1_SCHEDULED` payout. | **`RESOLVED` (Implemented in backend & UI)** |
| **DEC-005** | Minor (`< 18` yrs) DPDP consent | Guardian identity & explicit consent mandatory | `patient.routes.js` (`/patient/dependents`) computes age `< 18`, enforces `guardian_consent_signed` (`400 GUARDIAN_CONSENT_REQUIRED`), and persists `guardian_name` & consent timestamp via `/patient/family`. | **`RESOLVED` (DPDP DPO formal sign-off in `BLK-007`)** |
| **DEC-006** | Google Maps API cost control | Geospatial cell caching + 10-min TTL + daily cap | `trafficService.js` implements 3-decimal coordinate cache (`~110m` cell), `10-min` TTL, daily cap `GOOGLE_MAPS_DAILY_QUOTA_CAP`, circuit breaker (`CLOSED->OPEN`), and DPDP GPS consent opt-in. | **`RESOLVED` (`BLK-004` Live API key pending)** |
| **DEC-007** | Schedule H / H1 / X drugs | Block Schedule X; confirmation popup for H/H1 | `ehrService.js` blocks `SCHEDULE_X` via teleconsultation or unverified in-person visits (`400 SCHEDULE_X_BLOCKED`); Doctor Rx Studio displays interactive Schedule H / H1 Confirmation Modal before publishing. | **`RESOLVED` (Implemented in backend & UI)** |
| **DEC-008** | ABDM certification path | Sandbox federation first, then NHA certification | Sandbox endpoints (`/abdm/verify-abha`, `/abdm/consents`, `/abdm/fhir/bundle/:id`) operational and clearly labeled `FHIR_EXPORT_ONLY_UNREGISTERED` / `SANDBOX`; never claims live NHA production compliance. | **`PARTIAL` (`BLK-005`: NHA HFR/HPR & M1–M3 pending)** |

---

## 2. Commercial & Clinical Governance Business Decisions

| Topic | Legacy Conflict | Final Canonical Decision | Approval Status |
| :--- | :--- | :--- | :--- |
| **Subscription Plan Pricing (`BIZ-01`)** | Phase 0 `₹1,499 / ₹3,999 / ₹2,999` vs Phase 8 `₹0 / ₹1,999 / ₹4,999 / ₹12,999` | Use **Phase 8 pricing**: Trial `₹0` (14d, 1 branch, 1 doc, 100 appts), Basic `₹1,999/mo`, Pro `₹4,999/mo`, Enterprise `₹12,999/mo` (+18% GST, 20% annual discount). | **`RECONCILED` (Commercial owner sign-off)** |
| **Home Healthcare Commission (`BIZ-02`)** | Phase 0 `8–12%` ("no commission") vs Phase 9 `15%` | Use **`15%` platform commission** on Service Fee; provider earns `85% Service Fee + 100% Travel Fee` (`platform_settings`). | **`RECONCILED`** |
| **AI Differential Diagnosis Policy** | `generateSoapDraft` returned differential suggestions vs Zero-AI-Diagnosis safety rule | Gated strictly behind `ENABLE_AI_DIFFERENTIAL_SUGGESTIONS` (**default `false`** in `env.js`); SOAP structuring + missing-vitals check remain `DRAFT`-only pending physician approval. | **`RESOLVED IN CODE` (CMO sign-off `BLK-007` to re-enable)** |
