# SMART CLINIC OS — CLINICAL, LEGAL, PRIVACY & REGULATORY APPROVALS CHECKLIST

Before any commercial production rollout or controlled hospital/clinic pilot in India, the following statutory, regulatory, and clinical governance sign-offs must be formally executed by authorized human officers and legal counsel. Automated software verification **cannot** substitute for human legal/clinical approvals.

---

## 1. Digital Personal Data Protection (DPDP) Act 2023 & Data Governance
- **Technical Controls Implemented & Verified on PostgreSQL 18.6:** Explicit registration & consent capture (`dpdp_consent_accepted`, `dpdp_consent_at`), parental/guardian consent enforcement on minor dependents (`guardian_consent_signed` < 18 yrs), explicit location-sharing consent toggle (`/patient/queue`), revocable external share links (`/sharing/share`), DPDP right-to-erasure anonymization (`DELETE /patient/account`), JSON/CSV data portability export, zero-PHI TV/QR verification endpoints, PII-redacted structured logs (`logger.js`), Redis PHI cache rejection (`assertNoPhiInCachePayload`), and PostgreSQL 18.6 `ENABLE ROW LEVEL SECURITY` (`scos_app` non-owner role with `NOBYPASSRLS`).
- **Required Human / Legal Sign-Offs (`APPROVAL REQUIRED`):**
  1. Appointment of Data Protection Officer (DPO) and publication of DPO contact details inside [Privacy Policy](file:///d:/clinicO/web/src/app/legal/privacy/page.jsx).
  2. Bilingual (English + applicable regional language) legal review of Notice & Consent copy per DPDP Rules.
  3. Data Retention Schedule legal sign-off (reconciling DPDP erasure requests with **Indian Medical Council (Professional Conduct, Etiquette and Ethics) Regulations** 3–7 year OPD/IPD medical record retention).
  4. Data Processing Agreements (DPAs) with cloud host (`ap-south-1` India residency), PostgreSQL/Redis operator, Razorpay, Google Maps, SMS/WhatsApp BSP, and diagnostic/pharmacy partners.

---

## 2. Clinical Practice, Telemedicine & Controlled Substances (India)
- **Technical Controls Implemented:** NMC/State Council registration tracking (`doctor_profiles`, `healthcare_provider_profiles`), Draft vs Finalized immutable Rx versioning with mandatory addendum reasons, Schedule H1 warnings & **Schedule X blocking** (`Alprax 0.5`) on teleconsultations and without explicit `in_person_verified` confirmation, mandatory human-review banners on AI SOAP drafts, 112/108 emergency interruption alerts, and strict `PRODUCTION_REQUIRE_ESIGN` guard (`403 ESIGN_APPROVAL_REQUIRED`).
- **Required Clinical Governance Sign-Offs (`APPROVAL REQUIRED`):**
  1. Chief Medical Officer / Clinical Advisory Board sign-off on Schedule H/H1/X rule lists aligned with **Telemedicine Practice Guidelines (2020)**.
  2. Formal clinical safety validation of AI emergency triage patterns (`EMERGENCY_PATTERNS`) to rule out false-negative missed emergencies.
  3. Legally binding electronic signature integration (**Aadhaar e-Sign / CCA India Licensed Certifying Authority DSC**) to upgrade from the current SHA-256 tamper digest (`BLK-008`).

---

## 3. National Health Infrastructure (ABDM / NHA)
- **Technical Controls Implemented:** ABDM consent grant/expiry/revocation lifecycle (`/abdm/consents`) and HL7 FHIR R4 Bundle generator (`/abdm/fhir/bundle/:appointmentId`).
- **Required Regulatory Registrations (`BLOCKED BY EXTERNAL DEPENDENCY`):**
  1. NHA ABDM Health Facility Registry (HFR) & Healthcare Professionals Registry (HPR) integration registration (`BLK-005`).
  2. Completion of ABDM Milestone 1–3 Sandbox Functional Testing and WASA security clearance by an empanelled CERT-In auditor prior to production credentials.

---

## 4. Payments, GST, Telecom & Security Audits
- **Financial & Tax (`APPROVAL REQUIRED` / `BLOCKED`):** Razorpay Live Merchant KYC + Route split onboarding, partial/full refund verification, CA sign-off on SaaS GST SAC `998313` & marketplace TCS/GST rules (`BLK-003`).
- **Telecom Regulatory (`BLOCKED BY EXTERNAL DEPENDENCY`):** TRAI DLT Principal Entity + Sender ID + OTP/Queue template approvals (`dlt_templates`); Meta WhatsApp Business Account approval (`BLK-006`).
- **Independent Penetration Test (`APPROVAL REQUIRED`):** Third-party CERT-In / CREST grey-box VAPT against cloud staging WAF/container stack (`BLK-007`).
