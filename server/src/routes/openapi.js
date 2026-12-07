const express = require('express');

const router = express.Router();

const OPENAPI_SPEC = {
  openapi: '3.0.3',
  info: {
    title: 'Smart Clinic OS API',
    version: '1.1.0',
    description: 'Multi-tenant outpatient healthcare SaaS API supporting 9 RBAC roles, hybrid live queue & traffic intelligence, EHR, digital prescriptions, GST subscriptions, home healthcare marketplace, teleconsultation, and AI safety workflows.',
  },
  servers: [{ url: '/api/v1', description: 'API v1 Base' }],
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      clinicHeader: { type: 'apiKey', in: 'header', name: 'X-Clinic-ID' },
    },
  },
  paths: {
    '/health': { get: { tags: ['System'], summary: 'Health & database connectivity status', responses: { 200: { description: 'Healthy' } } } },
    '/auth/request-otp': { post: { tags: ['Auth'], summary: 'Request 6-digit mobile OTP (30s cooldown)' } },
    '/auth/verify-otp': { post: { tags: ['Auth'], summary: 'Verify OTP and issue JWT access + refresh pair' } },
    '/auth/register': { post: { tags: ['Auth'], summary: 'Register PATIENT, CLINIC_OWNER, or HOME_PROVIDER with DPDP consent' } },
    '/auth/login-password': { post: { tags: ['Auth'], summary: 'Staff/Admin password login with optional MFA challenge' } },
    '/auth/mfa/verify': { post: { tags: ['Auth'], summary: 'Complete privileged MFA verification challenge' } },
    '/auth/refresh': { post: { tags: ['Auth'], summary: 'Single-use refresh token rotation' } },
    '/auth/logout': { post: { tags: ['Auth'], security: [{ bearerAuth: [] }], summary: 'Blacklist access and optional refresh JWT JTIs' } },
    '/auth/me': { get: { tags: ['Auth'], security: [{ bearerAuth: [] }], summary: 'Current user profile, memberships & profiles' }, patch: { tags: ['Auth'], security: [{ bearerAuth: [] }], summary: 'Update profile preferences' } },
    '/auth/change-password': { post: { tags: ['Auth'], security: [{ bearerAuth: [] }], summary: 'Verify current password and update credentials' } },
    '/auth/forgot-password': { post: { tags: ['Auth'], summary: 'Non-enumerating password reset OTP challenge' } },
    '/auth/reset-password': { post: { tags: ['Auth'], summary: 'Reset password using verified mobile OTP' } },
    '/auth/request-email-otp': { post: { tags: ['Auth'], summary: 'Dispatch email verification challenge code' } },
    '/auth/verify-email': { post: { tags: ['Auth'], summary: 'Verify email using verification code' } },
    '/auth/activate': { post: { tags: ['Auth'], summary: 'Activate invited account with OTP code' } },
    '/onboarding/clinics': { post: { tags: ['Onboarding'], security: [{ bearerAuth: [] }], summary: 'Create clinic onboarding draft & trial subscription' } },
    '/onboarding/clinics/me': { get: { tags: ['Onboarding'], security: [{ bearerAuth: [] }], summary: 'Fetch clinic onboarding dossier' }, patch: { tags: ['Onboarding'], security: [{ bearerAuth: [] }], summary: 'Save profile & main branch address' } },
    '/onboarding/clinics/me/documents': { post: { tags: ['Onboarding'], security: [{ bearerAuth: [] }], summary: 'Upload magic-byte validated compliance document' } },
    '/onboarding/clinics/me/documents/{docId}': { delete: { tags: ['Onboarding'], security: [{ bearerAuth: [] }], summary: 'Delete draft compliance document' } },
    '/onboarding/clinics/me/submit': { post: { tags: ['Onboarding'], security: [{ bearerAuth: [] }], summary: 'Submit clinic dossier for Super Admin review' } },
    '/admin/clinics': { get: { tags: ['Super Admin'], security: [{ bearerAuth: [] }], summary: 'List and filter platform clinics' } },
    '/admin/clinics/{id}': { get: { tags: ['Super Admin'], security: [{ bearerAuth: [] }], summary: 'Full clinic dossier with documents, branches, doctors & audit history' } },
    '/admin/clinics/{id}/approve': { post: { tags: ['Super Admin'], security: [{ bearerAuth: [] }], summary: 'Approve clinic verification & activate tenant' } },
    '/admin/doctors': { get: { tags: ['Super Admin'], security: [{ bearerAuth: [] }], summary: 'List doctors awaiting/holding verification' } },
    '/admin/doctors/{id}': { get: { tags: ['Super Admin'], security: [{ bearerAuth: [] }], summary: 'Doctor MCRN dossier, uploaded credentials & history' } },
    '/admin/doctors/{id}/approve': { post: { tags: ['Super Admin'], security: [{ bearerAuth: [] }], summary: 'Approve verified MCRN practitioner' } },
    '/admin/roles/{id}/permissions': { put: { tags: ['Super Admin'], security: [{ bearerAuth: [] }], summary: 'Update role permissions and clear permission cache' } },
    '/clinics/{clinicId}/branches': { get: { tags: ['Clinic'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'List clinic branches & 7-day schedules' }, post: { tags: ['Clinic'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'Create clinic branch enforcing plan caps' } },
    '/clinics/{clinicId}/branches/{bId}/schedules': { put: { tags: ['Clinic'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'Configure branch operating hours & breaks' } },
    '/clinics/{clinicId}/doctors': { get: { tags: ['Clinic'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'List clinic doctors & schedules' }, post: { tags: ['Clinic'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'Onboard doctor enforcing plan caps' } },
    '/clinics/{clinicId}/doctors/{dId}/schedules': { put: { tags: ['Clinic'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'Configure doctor OPD timings & break windows' } },
    '/clinics/{clinicId}/doctors/{dId}/credentials': { get: { tags: ['Clinic'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'List uploaded MCRN credentials' }, post: { tags: ['Clinic'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'Upload doctor registration credential PDF/image' } },
    '/clinics/{clinicId}/members': { get: { tags: ['Clinic'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'List clinic staff & roles' }, post: { tags: ['Clinic'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'Invite Receptionist or Branch Admin' } },
    '/branch/overview': { get: { tags: ['Branch Admin'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'Branch-scoped doctors, appointments, staff & inventory alerts' } },
    '/clinic/patients': { get: { tags: ['Patients'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'Search patients (PHI stripped for non-clinical roles)' }, post: { tags: ['Patients'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'Register clinic patient & generate SCHID' } },
    '/clinic/patients/{id}': { get: { tags: ['Patients'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'Patient record dossier (PHI restricted for desk roles)' }, patch: { tags: ['Patients'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'Update patient demographics' } },
    '/clinic/appointments': { get: { tags: ['Appointments'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'List appointments (branch/PHI scoped)' }, post: { tags: ['Appointments'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'Book clinic fixed slot' } },
    '/clinic/payments': { get: { tags: ['Billing'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'List payment receipts' }, post: { tags: ['Billing'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'Record OPD payment & atomic receipt number' } },
    '/clinic/payments/{id}/receipt': { get: { tags: ['Billing'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'Digital receipt JSON with refund adjustments' } },
    '/clinic/payments/{id}/receipt/pdf': { get: { tags: ['Billing'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'Downloadable A5 PDF payment receipt' } },
    '/discovery/clinics': { get: { tags: ['Discovery'], summary: 'Public verified clinics directory' } },
    '/discovery/doctors': { get: { tags: ['Discovery'], summary: 'Public verified doctors with live queue snapshot' } },
    '/discovery/slots': { get: { tags: ['Discovery'], summary: 'Doctor slot availability excluding breaks & bookings' } },
    '/discovery/display/{clinicId}': { get: { tags: ['Discovery'], summary: 'Zero-PHI public Waiting Room TV queue feed' } },
    '/discovery/verify-rx/{token}': { get: { tags: ['Discovery'], summary: 'Non-PHI QR prescription integrity check' } },
    '/kiosk/{clinicId}': { get: { tags: ['Kiosk'], summary: 'Public lobby kiosk doctors & live queue summary' } },
    '/kiosk/{clinicId}/checkin': { post: { tags: ['Kiosk'], summary: 'Self check-in by booking ref or walk-in mobile number' } },
    '/clinic/queue/walk-in': { post: { tags: ['Queue'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'Register walk-in & issue atomic sequential token' } },
    '/clinic/queue/live': { get: { tags: ['Queue'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'Live doctor OPD queue & EWT confidence' } },
    '/clinic/queue/call-next': { post: { tags: ['Queue'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'Call next waiting patient' } },
    '/clinic/queue/entries/{id}/call-next': { post: { tags: ['Queue'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'Call entry/next patient in queue session' } },
    '/clinic/queue/entries/{id}/no-show': { post: { tags: ['Queue'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'Mark CALLED/SKIPPED/WAITING entry as NO_SHOW' } },
    '/clinic/queue/process-grace-period': { post: { tags: ['Queue'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'Transition overdue CALLED tokens to NO_SHOW per queue policy' } },
    '/clinic/queue/policies': { get: { tags: ['Queue'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'List per-doctor queue policies (DEC-002/DEC-003)' }, put: { tags: ['Queue'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'Update walk-in ratio, capacity & convenience fee' } },
    '/clinic/queue/delay-alert': { post: { tags: ['Queue'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'Broadcast doctor OPD delay & recalculate departure alerts' } },
    '/clinic/ehr/prescriptions': { post: { tags: ['EHR'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'Create DRAFT digital prescription with Schedule H/H1/X checks' } },
    '/clinic/ehr/prescriptions/{id}/finalize': { post: { tags: ['EHR'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'Finalize & publish prescription PDF + SHA-256 digest' } },
    '/clinic/ehr/documents': { get: { tags: ['EHR'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'List patient medical documents' }, post: { tags: ['EHR'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'Upload verified diagnostic PDF/image report' } },
    '/clinic/payments/{id}/receipt/pdf': { get: { tags: ['Billing'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'Download OPD payment receipt PDF' } },
    '/clinic/queue/policies': { get: { tags: ['Queue'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'Fetch clinic doctor queue policies (60/40 ratio & convenience fee)' }, put: { tags: ['Queue'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'Update queue policy ratios & limits' } },
    '/clinic/automation/settings': { get: { tags: ['Automation'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'Get clinic smart automation rules' }, put: { tags: ['Automation'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'Update reminder & traffic alert settings' } },
    '/clinic/automation/logs': { get: { tags: ['Automation'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'List last 50 idempotent clinic automation logs' } },
    '/clinic/automation/run-reminders': { post: { tags: ['Automation'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'Trigger idempotent batch appointment reminder sweep' } },
    '/clinic/inventory': { get: { tags: ['Inventory'], summary: 'List clinic pharmacy batches & expiry status' }, post: { tags: ['Inventory'], summary: 'Add medicine batch & expiry tracking' } },
    '/patient/queue-ticket': { get: { tags: ['Patient'], security: [{ bearerAuth: [] }], summary: 'Active live queue ticket' } },
    '/patient/traffic/departure-recommendation/{appointmentId}': { get: { tags: ['Traffic'], security: [{ bearerAuth: [] }], summary: 'Google Routes / Haversine fallback departure calculation' } },
    '/patient/qr-checkin': { post: { tags: ['Patient'], security: [{ bearerAuth: [] }], summary: 'QR self check-in at clinic' } },
    '/clinic/subscriptions/apply-coupon': { post: { tags: ['Billing'], security: [{ bearerAuth: [], clinicHeader: [] }], summary: 'Validate subscription discount coupon' } },
    '/webhooks/razorpay': { post: { tags: ['Billing'], summary: 'Idempotent HMAC-SHA256 verified Razorpay webhook' } },
    '/marketplace/bookings': { post: { tags: ['Marketplace'], security: [{ bearerAuth: [] }], summary: 'Book home healthcare visit with escrow & address masking' } },
    '/ai/soap/draft': { post: { tags: ['AI'], security: [{ bearerAuth: [] }], summary: 'Generate draft-only SOAP note requiring physician approval' } },
    '/ai/assistant/query': { post: { tags: ['AI'], security: [{ bearerAuth: [] }], summary: 'Patient assistant with 112/108 red-flag emergency triage' } },
    '/teleconsultation/rooms': { post: { tags: ['Teleconsult'], security: [{ bearerAuth: [] }], summary: 'Provision WebRTC room & HMAC participant tokens' } },
    '/abdm/consents': { get: { tags: ['ABDM'], security: [{ bearerAuth: [] }], summary: 'List tenant/patient scoped ABDM consents' }, post: { tags: ['ABDM'], security: [{ bearerAuth: [] }], summary: 'Create patient-authorized ABDM consent' } },
    '/abdm/consents/{id}/revoke': { post: { tags: ['ABDM'], security: [{ bearerAuth: [] }], summary: 'Revoke ABDM health data consent' } },
    '/abdm/fhir/bundle/{appointmentId}': { get: { tags: ['ABDM'], security: [{ bearerAuth: [] }], summary: 'Export HL7 FHIR R4 consultation Bundle' } },
    '/pharmacy-integration/stock-check': { post: { tags: ['Pharmacy'], security: [{ bearerAuth: [] }], summary: 'Check real-time clinic inventory availability' } },
    '/pharmacy-integration/orders': { get: { tags: ['Pharmacy'], security: [{ bearerAuth: [] }], summary: 'List authorized pharmacy fulfillment orders' }, post: { tags: ['Pharmacy'], security: [{ bearerAuth: [] }], summary: 'Create pharmacy fulfillment order' } },
    '/finance/overview': { get: { tags: ['Finance Admin'], security: [{ bearerAuth: [] }], summary: 'SaaS revenue, GST & marketplace settlements overview' } },
    '/support-admin/tickets': { get: { tags: ['Support Admin'], security: [{ bearerAuth: [] }], summary: 'Customer support ticket management' } },
  },
};

router.get('/openapi.json', (_req, res) => {
  res.json(OPENAPI_SPEC);
});

router.get('/docs', (_req, res) => {
  res.type('text/html').send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Smart Clinic OS — OpenAPI 3.0 Docs</title>
  <style>
    body { font-family: system-ui, sans-serif; margin: 40px auto; max-width: 960px; padding: 0 20px; background: #F8FAFC; color: #0F172A; }
    h1 { color: #115E59; }
    .card { background: #FFF; border: 1px solid #E2E8F0; border-radius: 12px; padding: 14px 18px; margin-bottom: 10px; }
    code { background: #CCFBF1; color: #115E59; padding: 2px 6px; border-radius: 6px; font-weight: 700; }
  </style>
</head>
<body>
  <h1>Smart Clinic OS API v1.1.0 (OpenAPI 3.0)</h1>
  <p>Machine-readable JSON specification available at <a href="/api/v1/openapi.json">/api/v1/openapi.json</a>.</p>
  ${Object.entries(OPENAPI_SPEC.paths).map(([p, methods]) => Object.entries(methods).map(([m, info]) => `<div class="card"><code>${m.toUpperCase()}</code> <strong>/api/v1${p}</strong> — ${info.summary || ''}</div>`).join('')).join('')}
</body>
</html>`);
});

module.exports = router;
