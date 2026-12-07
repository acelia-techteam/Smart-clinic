# Smart Clinic OS — Security Risk Register

**Document ID:** SCO-AUDIT-006  

| Risk ID | Threat / Vulnerability | Severity | Mitigation Control | Verification Status |
| :--- | :--- | :--- | :--- | :--- |
| SEC-01 | Cross-tenant clinic data leakage | Critical | Strict `X-Clinic-ID` membership validation in `requireTenant` + PostgreSQL RLS policy DDL (`app.current_clinic_id`) | `VERIFIED WORKING` (API & 40-step tests) |
| SEC-02 | Receptionist accessing confidential clinical notes/allergies | High | Role-based DB projection stripping `allergies`, `chronic_conditions`, `past_medical_history` + `403` on `/notes` & `/prescriptions` | `VERIFIED WORKING` |
| SEC-03 | Home care provider viewing unbooked patient home address | High | `maskAddressForRole()` masks `street_address` until status reaches `ACCEPTED` | `VERIFIED WORKING` |
| SEC-04 | Unverified/forged Razorpay webhook replay or payment spoofing | Critical | Raw-body `HMAC-SHA256` verification + unique `payment_webhook_events.event_id` idempotency + server-authoritative pricing | `VERIFIED WORKING` |
| SEC-05 | Stolen refresh token reuse or unauthenticated privileged ops | High | Single-use refresh-token JTI rotation + JWT blacklist + privileged MFA verification | `VERIFIED WORKING` |
| SEC-06 | Brute force OTP/password guessing & API flooding | High | 30s OTP cooldown, max 3 OTP attempts, sliding-window rate limiter (`60/min` auth, `400/min` API) | `VERIFIED WORKING` |
| SEC-07 | Sensitive PHI/secret leakage in server logs | Medium | Structured logger with automatic redaction of `password`, `otp`, `authorization`, `token`, `secret` keys | `VERIFIED WORKING` |
| SEC-08 | WebRTC NAT traversal failure behind hospital symmetric firewalls | Medium | Google STUN configured; managed TURN (`Coturn` / `Twilio NTS`) requires production credentials | `BLOCKED BY EXTERNAL DEPENDENCY` |
| SEC-09 | File upload malware scanning in clinic/patient vault | Medium | Extension, MIME, size cap (10/15 MB), and magic-byte header validation enforced; ClamAV daemon requires container/host deployment | `PARTIALLY IMPLEMENTED` |
| SEC-10 | Schedule X controlled substance digital prescribing | High | Hard server block on Schedule X drugs unless physical clinic validation flag present; Schedule H/H1 confirmation warning | `VERIFIED WORKING` |
