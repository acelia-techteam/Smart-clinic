# PHASE 4 — RECONCILED HYBRID BOOKING, LIVE QUEUE FSM, KIOSK & SOCKET.IO REPORT

## 1. Stack Reconciliation
Reconciled from Flask archive specs to Node.js + Express + Socket.IO + PostgreSQL 18.6 (`queueService.js`, `clinic.routes.js`, `gapAndRoles.routes.js`, `public.routes.js`) and Next.js real-time queue/kiosk/TV pages.

## 2. Verified Phase 4 Capabilities & Hardening
- **8-State Queue FSM & Atomic Sequential Tokens (`queueService.js`):**
  - States: `WAITING`, `CALLED`, `IN_CONSULTATION`, `SKIPPED`, `ON_HOLD`, `COMPLETED`, `CANCELLED`, `NO_SHOW` with immutable audit history (`queue_state_history`) and unique per-session token index `uq_queue_entry_token_per_session` (`A001`, `A002`, reset daily per doctor).
  - Concurrent bookings/walk-ins protected via `acquireLock` + PG transaction `INSERT ... ON CONFLICT DO UPDATE RETURNING` in `issueNextToken()`.
  - Added `POST /clinic/queue/entries/:id/call-next`, `POST /clinic/queue/entries/:id/no-show`, `Skip` & `Recall` desk controls, and `Grace Sweep` (`POST /clinic/queue/process-grace-period` now transitioning via `transitionQueueEntry` and broadcasting via Socket.IO).
- **Policy Enforcement (`DEC-002` & `DEC-003` via Migration `004`):**
  - `queue_policies` stores `walk_in_ratio_pct` (default `40`), `slot_ratio_pct` (default `60`), `allow_walk_ins`, `allow_live_queue`, `max_daily_capacity`, `grace_period_minutes`, and `patient_convenience_fee_inr` (default `0`).
  - Exposed `GET/PUT /api/v1/clinic/queue/policies` (editable in `/owner/ops/fees`) and enforced walk-in / live-queue / capacity / subscription checks across `handleWalkIn`, `/patient/book-slot`, `/patient/join-live`, `/kiosk/:clinicId/checkin`, and `/patient/qr-checkin`.
- **Self-Service Lobby Kiosk & Zero-PHI TV Display:**
  - `GET /api/v1/kiosk/:clinicId` returns doctors plus live sanitized `live_queue` tokens for the waiting board.
  - `POST /api/v1/kiosk/:clinicId/checkin` checks in pre-booked appointments using `booking_ref` or `phone_number`, issues an atomic token if missing without creating duplicate walk-ins, and registers new guests cleanly when `booking_ref` is absent.
  - Added unauthenticated Zero-PHI `GET /api/v1/discovery/display/:clinicId` consumed by `/display/[clinicId]` and `/receptionist/waiting-room`, reading `useParams().clinicId` dynamically with `join:display` Socket.IO room updates and 15s polling fallback.
- **Realtime Socket.IO & Patient IDOR Prevention:**
  - `server.js` authenticates WebSocket handshakes and authorizes `join:clinic` / `teleconsult:join`; Receptionist, Doctor, and Branch Admin queue consoles subscribe inside `socket.on('connect', ...)` with 15s polling fallback.
  - `patient.routes.js` and `gapAndRoles.routes.js` enforce strict `isPatientOwnedRecord()` ownership checks on appointment detail, reschedule, cancel, traffic updates, QR check-in, Rx PDF, and document downloads (`403 FORBIDDEN`).
