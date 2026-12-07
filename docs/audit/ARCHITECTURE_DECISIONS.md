# Smart Clinic OS — Architecture Decisions Record (ADR)

**Document ID:** SCO-AUDIT-004  

---

## ADR-001: Unified Node.js + Express Backend Over Python Flask (Reconciling P1–P6 vs P7–P11)
- **Context:** Phase 1–6 documents described a Python 3.12 / Flask backend, whereas Phase 0 and Phase 7–11 documents standardized on Node.js + Express + Socket.IO. Additionally, the host runtime provides Node.js v24.14.0 (`node:sqlite` built-in) and lacks Python 3.12.
- **Decision:** Standardize on Node.js + Express + Socket.IO (`d:\clinicO\server`) implementing all Phase 1–11 API contracts.
- **Reversibility:** Modular service layers (`queueService`, `ehrService`, `billingService`, `marketplaceService`, `trafficService`, `aiAndTeleService`) maintain clean HTTP contracts and can swap DB drivers (`pg` / Prisma) without changing API routes.

## ADR-002: Embedded SQLite WAL (Dev/Local) + PostgreSQL 16 RLS Schema (Staging/Prod)
- **Context:** PostgreSQL and Docker are not installed on the local verification workstation.
- **Decision:** Run `node:sqlite` (`DatabaseSync`, WAL mode, `PRAGMA foreign_keys = ON`, `BEGIN IMMEDIATE` transactions) for self-contained local execution and automated E2E verification, while shipping the complete PostgreSQL 16 + PostGIS + Row-Level Security (`app.current_clinic_id`) migration schema in [postgres_rls_schema.sql](file:///d:/clinicO/server/sql/postgres_rls_schema.sql) and `docker-compose.yml`.

## ADR-003: Pure CSS Tokens & CSS Modules Over Tailwind CSS
- **Context:** Phase 0 `08_UI_UX_DESIGN_SYSTEM.md` and Phase 11 explicitly forbid Tailwind CSS and mandate Pure CSS custom properties (`tokens.css`) + CSS Modules. Master Prompt Section 5 instructs preserving existing architecture where appropriate.
- **Decision:** Retain Pure CSS Tokens (`#0D9488`, `#115E59`, `#CCFBF1`, `#F8FAFC`, `#0F172A`) and CSS Modules across all Next.js 14 App Router portals.

## ADR-004: Dedicated Non-Conflicting Local Ports (`3050` Web / `5050` API)
- **Context:** Default ports `3000` and `5000` are reserved for another project on the operator's workstation.
- **Decision:** Configure Web on `:3050` and API/Socket.IO on `:5050` with `.env` overrides.

## ADR-005: Electronic Signature Legal Boundary (`DEC-001` & Section 13)
- **Context:** SHA-256 checksums prove tamper detection after issuance, not legally binding non-repudiation under the Information Technology Act 2000.
- **Decision:** Keep SHA-256 + QR verification for document integrity while labeling the cryptographic seal as an integrity digest and reserving Class 3 DSC / Aadhaar e-Sign integration behind an explicit `APPROVAL REQUIRED` / external credential gate.
