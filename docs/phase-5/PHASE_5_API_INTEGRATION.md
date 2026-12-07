# PHASE 5 — API INTEGRATION SPECIFICATION (RECONCILED WITH EXPRESS + POSTGRESQL 18.6 BACKEND)

## 1. Overview & Reconciled Runtime Targets
- Early archive specifications in `document.zip` referenced Flask on port `5000`. The live production backend runs on **Node.js Express + Socket.IO + PostgreSQL 18.6 (FORCE RLS)** at isolated port **`5050`**.
- **Base URLs:**
  - Android Emulator default: `http://10.0.2.2:5050/api/v1` (Socket: `http://10.0.2.2:5050`)
  - ADB Physical Device (`adb reverse tcp:5050 tcp:5050`): `http://127.0.0.1:5050/api/v1`
  - Production / Staging: Pass HTTPS URLs via `--dart-define=API_BASE_URL=... --dart-define=SOCKET_URL=...`
- **Response Envelope:** All API responses wrap payloads as `{ "success": true, "data": <payload> }` or `{ "success": false, "error": { "code", "message" } }`. `ApiClient` unwraps `body['data']` and automatically performs single-flight `POST /auth/refresh` rotation on HTTP `401`.

## 2. Verified Mobile Endpoints Consumed by `patient_app`

| Flow | Method & Path | Payload / Query | Screen / Service |
|---|---|---|---|
| OTP Request | `POST /auth/request-otp` | `{ phone_number }` | `SplashWelcomeScreen` |
| OTP Verify | `POST /auth/verify-otp` | `{ phone_number, otp_code }` | `SplashWelcomeScreen` |
| Patient Register | `POST /auth/register` | `{ full_name, phone_number, password, role: "PATIENT", dpdp_consent }` | `SplashWelcomeScreen` |
| Token Refresh / Logout | `POST /auth/refresh`, `POST /auth/logout` | `{ refresh_token }` | `ApiClient` |
| Doctor Discovery | `GET /discovery/doctors` | `?search=&specialty=` (returns flat array including `consultation_fee`, `teleconsult_fee`, `patients_waiting`) | `DoctorDiscoveryScreen` |
| Available Slots | `GET /discovery/slots` | `?doctor_id=&date=YYYY-MM-DD` (returns `[{ time, is_available, reason }]`) | `DoctorDiscoveryScreen` |
| Fixed / Teleconsult Booking | `POST /patient/book-slot` | `{ clinic_id, doctor_id, appointment_date, appointment_time, is_teleconsultation, chief_complaint }` | `DoctorDiscoveryScreen` |
| Walk-in Live Queue | `POST /patient/join-live` | `{ clinic_id, doctor_id, chief_complaint }` | `DoctorDiscoveryScreen` |
| List / Cancel Appointments | `GET /patient/appointments?filter=ALL\|UPCOMING\|COMPLETED\|CANCELLED`, `POST /patient/appointments/:id/cancel` | `{ reason }` | `AppointmentsScreen` |
| Active Queue Ticket | `GET /patient/queue-ticket` | `null` or ticket object (`token_number`, `active_token`, `patients_ahead`, `is_paused`, `doctor_delay_minutes`, `queue_progress_pct`) | `PatientHomeScreen`, `LiveQueueTrackerScreen` |
| Socket.IO Live Updates | Emit `join:clinic`, listen `queue:updated` | `{ clinicId, doctorId }`, handshake `auth: { token }` | `LiveQueueTrackerScreen` |
| Traffic Departure ETA | `GET /patient/traffic/departure-recommendation/:appointmentId` | `?location_consent=true\|false` (returns `status_code`, `recommended_departure_time`, `route.source` = `'GOOGLE_ROUTES_API'` or fallback) | `LiveQueueTrackerScreen` |
| Lobby QR Check-In | `POST /patient/qr-checkin` | `{ clinic_id }` | `QrSelfCheckInScreen` |
| EHR Prescriptions & Verify | `GET /patient/prescriptions`, `GET /discovery/verify-rx/:token` | `medications[]`, `document_checksum`, `verification_token` | `HealthRecordsScreen` |
| Documents & Timeline | `GET /patient/documents`, `GET /patient/timeline` | Patient PHI scoped by `req.user.id` | `HealthRecordsScreen` |
| Family Profiles (<18 Rule) | `GET /patient/dependents`, `POST /patient/dependents` | `{ full_name, relationship, date_of_birth, guardian_consent_signed, guardian_name }` | `FamilyProfilesScreen` |
| Temporary Record Share | `POST /sharing/share`, `GET /sharing/shares/my`, `DELETE /sharing/share/:id` | `{ recipient_name, expires_in_hours }` (`24`/`48`/`168`) | `RecordSharingScreen` |
| Home Healthcare Catalog & Bookings | `GET /marketplace/services`, `GET /marketplace/bookings`, `POST /marketplace/bookings`, `POST /marketplace/bookings/:id/cancel` | Uses canonical field `base_price`, displays 4-digit `arrival_otp` | `HomeCareMarketplaceScreen` |
| Teleconsult Waiting Room | `GET /patient/appointments` (filtered), `POST /teleconsultation/rooms`, `POST /teleconsultation/rooms/:roomCode/join` | Returns `participant_role`, `participant_token` (masked in UI), `ice_servers` | `TeleconsultWaitingRoomScreen` |
| AI Assistant Query | `POST /ai/assistant/query` | `{ query }` (enforces `is_emergency` `112 / 108` red-flag banner & zero diagnosis) | `AiAssistantScreen` |
| Notifications & Preferences | `GET /notifications`, `POST /notifications/:id/read`, `POST /notifications/read-all`, `GET/PUT /patient/notifications/preferences`, `POST /notifications/devices` | `{ whatsapp_opt_in, sms_opt_in, push_opt_in }` | `NotificationsCenterScreen`, `ApiClient` |
| DPDP Consent, Export & Erasure | `POST /auth/consent`, `GET /patient/account/export`, `DELETE /patient/account` | `{ dpdp_consent_accepted }` | `DpdpConsentSettingsScreen` |
