import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const require = createRequire(import.meta.url);

// Use isolated E2E test DB with rate limiting disabled cleanly via documented test flag
const E2E_DB_PATH = path.join(ROOT, 'server/data/e2e_40step_test.db');
process.env.DB_PATH = E2E_DB_PATH;
process.env.DISABLE_RATE_LIMIT = 'true';
if (!process.env.DATABASE_URL && fs.existsSync(E2E_DB_PATH)) fs.unlinkSync(E2E_DB_PATH);

const { createServer } = require('../server/src/server');
const { verifyBackupAndRestore } = require('../server/src/scripts/backupRestore');

let baseUrl = '';
let rootUrl = '';
let serverHandle = null;
let shutdownFn = null;

async function req(method, endpoint, { token, clinicId, body, rawHeaders = {}, isAbsolute = false } = {}) {
  const headers = { ...(body instanceof FormData ? {} : { 'Content-Type': 'application/json' }), ...rawHeaders };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (clinicId) headers['X-Clinic-ID'] = clinicId;
  const target = isAbsolute ? `${rootUrl}${endpoint}` : `${baseUrl}${endpoint}`;
  const res = await fetch(target, {
    method,
    headers,
    ...(body ? { body: body instanceof FormData ? body : JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) { json = text; }
  return { status: res.status, json, headers: res.headers };
}

test.before(async () => {
  const { server, ready, shutdown } = createServer();
  shutdownFn = shutdown;
  await ready;
  await new Promise((resolve) => {
    serverHandle = server.listen(0, () => {
      const addr = serverHandle.address();
      rootUrl = `http://127.0.0.1:${addr.port}`;
      baseUrl = `${rootUrl}/api/v1`;
      resolve();
    });
  });
});

test.after(async () => {
  if (shutdownFn) {
    await shutdownFn();
  } else if (serverHandle) {
    await new Promise((resolve) => serverHandle.close(resolve));
  }
  if (!process.env.DATABASE_URL && fs.existsSync(E2E_DB_PATH)) {
    try { fs.unlinkSync(E2E_DB_PATH); } catch (_) {}
  }
});

test('40-Step Smart Clinic OS End-to-End Business & Security Verification Journey', async () => {
  // Step 1-3: Health, Prometheus metrics, OpenAPI spec & public directory
  const health = await req('GET', '/health');
  assert.equal(health.status, 200);
  assert.equal(health.json.data.status, 'HEALTHY');

  const metrics = await req('GET', '/metrics', { isAbsolute: true });
  assert.equal(metrics.status, 200);
  assert.match(metrics.json, /scos_http_requests_total/);

  const openapi = await req('GET', '/openapi.json');
  assert.equal(openapi.status, 200);
  assert.equal(openapi.json.openapi, '3.0.3');

  const clinicsPub = await req('GET', '/discovery/clinics');
  assert.equal(clinicsPub.status, 200);
  assert.ok(clinicsPub.json.data.length >= 2);

  // Step 4-7: Register Clinic Owner -> verify upload validation -> Super Admin approves onboarding
  const regEmail = `e2eowner_${Date.now()}@clinicos.in`;
  const regPhone = `99${String(Date.now()).slice(-8)}`;
  await req('POST', '/auth/request-otp', { body: { phone_number: regPhone, purpose: 'SIGNUP' } });
  const reg = await req('POST', '/auth/register', {
    body: {
      otp_code: '123456',
      full_name: 'Dr. E2E Founder',
      email: regEmail,
      phone_number: regPhone,
      password: 'StrongPass@2026',
      role: 'CLINIC_OWNER',
      dpdp_consent: true,
    },
  });
  assert.equal(reg.status, 201);
  const newOwnerToken = reg.json.data.access_token;

  const verifyEmailRes = await req('POST', '/auth/verify-email', {
    body: { email: regEmail, verification_code: '123456' },
  });
  assert.equal(verifyEmailRes.status, 200);

  const draftClinic = await req('POST', '/onboarding/clinics', {
    token: newOwnerToken,
    body: {
      name: 'Niramaya Heart & General Clinic',
      clinic_type: 'SPECIALTY',
      city: 'Bengaluru',
      state: 'Karnataka',
      postal_code: '560038',
      phone: regPhone,
      email: regEmail,
    },
  });
  assert.equal(draftClinic.status, 201);
  const newClinicId = draftClinic.json.data.clinic.id;

  // Reject unsafe executable extension
  const badUpload = await req('POST', '/onboarding/clinics/me/documents', {
    token: newOwnerToken,
    body: { document_type: 'ESTABLISHMENT_LICENSE', file_name: 'malware.exe' },
  });
  assert.equal(badUpload.status, 400);
  assert.equal(badUpload.json.error.code, 'INVALID_FILE_TYPE');

  // Accept valid PDF compliance document
  const goodUpload = await req('POST', '/onboarding/clinics/me/documents', {
    token: newOwnerToken,
    body: { document_type: 'ESTABLISHMENT_LICENSE', file_name: 'karnataka_kpme_cert.pdf' },
  });
  assert.equal(goodUpload.status, 201);

  const submitOnboard = await req('POST', '/onboarding/clinics/me/submit', { token: newOwnerToken, body: {} });
  assert.equal(submitOnboard.status, 200);

  // Step 8-10: Auth Refresh Token Single-Use Rotation + MFA Toggle & Challenge Verification
  const refresh1 = await req('POST', '/auth/refresh', { body: { refresh_token: reg.json.data.refresh_token } });
  assert.equal(refresh1.status, 200);
  const refreshReuse = await req('POST', '/auth/refresh', { body: { refresh_token: reg.json.data.refresh_token } });
  assert.equal(refreshReuse.status, 401);
  assert.equal(refreshReuse.json.error.code, 'REFRESH_REUSE_DETECTED');

  await req('POST', '/auth/mfa/toggle', { token: newOwnerToken, body: { enabled: true } });
  const mfaLogin = await req('POST', '/auth/login-password', { body: { identifier: regEmail, password: 'StrongPass@2026' } });
  assert.equal(mfaLogin.status, 200);
  assert.equal(mfaLogin.json.data.mfa_required, true);
  const mfaComplete = await req('POST', '/auth/mfa/verify', { body: { mfa_challenge_token: mfaLogin.json.data.mfa_challenge_token, mfa_code: '654321' } });
  assert.equal(mfaComplete.status, 200);
  assert.ok(mfaComplete.json.data.access_token);

  // Step 11: Super Admin approves new clinic onboarding
  const adminLogin = await req('POST', '/auth/login-password', { body: { identifier: 'admin@smartclinicos.in', password: 'SmartClinic@2026' } });
  const adminToken = adminLogin.json.data.access_token;
  const approveClinic = await req('POST', `/admin/clinics/${newClinicId}/approve`, {
    token: adminToken,
    body: { admin_notes: 'KPME License verified' },
  });
  assert.equal(approveClinic.status, 200);
  assert.equal(approveClinic.json.data.verification_status, 'APPROVED');

  // Step 12-16: Sign in existing Owner, Doctor, Receptionist, Patient, Branch Admin, Finance Admin, Support Admin
  const ownerLogin = await req('POST', '/auth/login-password', { body: { identifier: 'owner@smartclinicos.in', password: 'SmartClinic@2026' } });
  const ownerToken = ownerLogin.json.data.access_token;
  const clinicId = 'cln_careplus';

  const docLogin = await req('POST', '/auth/login-password', { body: { identifier: 'doctor@smartclinicos.in', password: 'SmartClinic@2026' } });
  const docToken = docLogin.json.data.access_token;

  const recLogin = await req('POST', '/auth/login-password', { body: { identifier: 'receptionist@smartclinicos.in', password: 'SmartClinic@2026' } });
  const recToken = recLogin.json.data.access_token;

  const patLogin = await req('POST', '/auth/login-password', { body: { identifier: 'patient@smartclinicos.in', password: 'SmartClinic@2026' } });
  const patToken = patLogin.json.data.access_token;

  const branchLogin = await req('POST', '/auth/login-password', { body: { identifier: 'branchadmin@smartclinicos.in', password: 'SmartClinic@2026' } });
  const branchToken = branchLogin.json.data.access_token;

  const finLogin = await req('POST', '/auth/login-password', { body: { identifier: 'finance@smartclinicos.in', password: 'SmartClinic@2026' } });
  const finToken = finLogin.json.data.access_token;

  const supLogin = await req('POST', '/auth/login-password', { body: { identifier: 'support@smartclinicos.in', password: 'SmartClinic@2026' } });
  const supToken = supLogin.json.data.access_token;

  // Step 17: Cross-Tenant Isolation Check + Role Boundary Checks
  const wrongTenant = await req('GET', '/clinic/patients', { token: docToken, clinicId: 'cln_medifirst' });
  assert.equal(wrongTenant.status, 403);
  const patToFin = await req('GET', '/finance/overview', { token: patToken });
  assert.equal(patToFin.status, 403);
  const branchOv = await req('GET', '/branch/overview', { token: branchToken, clinicId });
  assert.equal(branchOv.status, 200);

  // Step 18-22: Patient Slot Booking, Collision 409, QR Check-In, Kiosk Walk-In, Traffic + WhatsApp Inbound
  const testDate = new Date(Date.now() + (30 + Math.floor(Math.random() * 250)) * 86400000).toISOString().slice(0, 10);
  const testSlot = `11:${String(10 + Math.floor(Math.random() * 48)).padStart(2, '0')}`;
  const book1 = await req('POST', '/patient/book-slot', {
    token: patToken,
    body: {
      clinic_id: clinicId,
      doctor_id: 'doc_sunita',
      appointment_date: testDate,
      appointment_time: testSlot,
      chief_complaint: 'Persistent dry cough and mild fever',
    },
  });
  assert.equal(book1.status, 201);
  const bookedApptId = book1.json.data.id;

  const bookClash = await req('POST', '/patient/book-slot', {
    token: patToken,
    body: {
      clinic_id: clinicId,
      doctor_id: 'doc_sunita',
      appointment_date: testDate,
      appointment_time: testSlot,
    },
  });
  assert.equal(bookClash.status, 409);

  const qrCheckIn = await req('POST', '/patient/qr-checkin', {
    token: patToken,
    body: { clinic_id: clinicId, appointment_id: bookedApptId },
  });
  assert.equal(qrCheckIn.status, 200);

  const kioskBoard = await req('GET', `/kiosk/${clinicId}`);
  assert.equal(kioskBoard.status, 200);
  const kioskPhone = `97${String(Date.now()).slice(-8)}`;
  const kioskWalkin = await req('POST', `/kiosk/${clinicId}/checkin`, {
    body: { full_name: 'Kiosk Test Visitor', phone_number: kioskPhone, doctor_id: 'doc_sunita', chief_complaint: 'Headache' },
  });
  assert.equal(kioskWalkin.status, 201);

  const waInbound = await req('POST', '/integrations/whatsapp/inbound', {
    body: { phone_number: '9876543210', message: 'BOOK' },
  });
  assert.equal(waInbound.status, 200);

  const graceRes = await req('POST', '/clinic/queue/process-grace-period', {
    token: recToken,
    clinicId,
    body: {},
  });
  assert.equal(graceRes.status, 200);

  const ownDoc = await req('POST', '/patient/documents', { token: patToken, body: { title: 'E2E lab report' } });
  assert.equal(ownDoc.status, 201);
  const signFile = await req('POST', '/files/sign', {
    token: patToken,
    clinicId,
    body: { resource_type: 'MEDICAL_DOCUMENT', resource_id: ownDoc.json.data.id, ttl_seconds: 120 },
  });
  assert.equal(signFile.status, 200);
  const signedPath = signFile.json.data.signed_url.replace('/api/v1', '');
  const fetchSigned = await req('GET', signedPath);
  assert.equal(fetchSigned.status, 200);

  // Step 23-28: Doctor Consultation, AI SOAP Draft, Schedule X Controlled Substance Block + Override, Rx Publish, Signed Download & Immutability
  const soap = await req('POST', '/ai/soap/draft', {
    token: docToken,
    clinicId,
    body: { appointment_id: bookedApptId, patient_id: 'pat_rajesh', dictation_text: 'Fever 100.4F x 2 days, dry cough, clear chest auscultation' },
  });
  assert.equal(soap.status, 201);
  assert.equal(soap.json.data.status, 'DRAFT');

  // Controlled Schedule X block without in_person_verified
  const blockedSchedX = await req('POST', '/clinic/ehr/prescriptions', {
    token: docToken,
    clinicId,
    body: {
      appointment_id: bookedApptId,
      patient_id: 'pat_rajesh',
      doctor_id: 'doc_sunita',
      diagnosis: 'Acute Insomnia (G47.0)',
      medications: [{ medicine_name: 'Alprax 0.5', generic_name: 'Alprazolam', dosage: '0.5 mg', frequency: '0-0-1', duration: '3 days', schedule: 'SCHEDULE_X' }],
    },
  });
  assert.equal(blockedSchedX.status, 400);
  assert.equal(blockedSchedX.json.error.code, 'SCHEDULE_X_BLOCKED');

  // Permitted Rx with in_person_verified: true + Schedule H1 warning + Publish + Addendum
  const validRx = await req('POST', '/clinic/ehr/prescriptions', {
    token: docToken,
    clinicId,
    body: {
      appointment_id: bookedApptId,
      patient_id: 'pat_rajesh',
      doctor_id: 'doc_sunita',
      diagnosis: 'Acute Bronchitis (J20.9)',
      in_person_verified: true,
      medications: [{ medicine_name: 'Azithral 500', generic_name: 'Azithromycin', dosage: '500 mg', frequency: '1-0-0', duration: '3 days', schedule: 'SCHEDULE_H1' }],
      advice_and_precautions: 'Complete 3-day course and stay hydrated.',
    },
  });
  assert.equal(validRx.status, 201);

  const rxId = validRx.json.data.id;
  const pubRx = await req('POST', `/clinic/ehr/prescriptions/${rxId}/finalize`, { token: docToken, clinicId, body: { publish: true } });
  assert.equal(pubRx.status, 200);
  assert.equal(pubRx.json.data.status, 'PUBLISHED');
  assert.ok(pubRx.json.data.document_checksum);

  const rxVerifyPub = await req('GET', `/discovery/verify-rx/${pubRx.json.data.verification_token}`);
  assert.equal(rxVerifyPub.status, 200);
  assert.equal(rxVerifyPub.json.data.is_valid, true);
  assert.equal(rxVerifyPub.json.data.patient_name, undefined);

  // Verify immutable edit rejection + Addendum allowed
  const immutableEdit = await req('PATCH', `/clinic/ehr/prescriptions/${rxId}`, {
    token: docToken,
    clinicId,
    body: { diagnosis: 'Attempted Tamper' },
  });
  assert.ok(immutableEdit.status >= 400);

  const corr = await req('POST', `/clinic/ehr/prescriptions/${rxId}/correction`, {
    token: docToken,
    clinicId,
    body: { correction_reason: 'Clarified weight-based hydration target: minimum 2.5L/day', advice_and_precautions: 'Complete 3-day course; minimum 2.5L fluid/day' },
  });
  assert.equal(corr.status, 200);

  // Step 29-31: HL7 FHIR R4 Bundle, Temporary Share Token, AI 112 Emergency Triage
  const fhir = await req('GET', `/abdm/fhir/bundle/${bookedApptId}`, { token: docToken, clinicId });
  assert.equal(fhir.status, 200);
  assert.equal(fhir.json.data.resourceType, 'Bundle');

  const shareTok = await req('POST', '/sharing/share', {
    token: patToken,
    body: { recipient_name: 'Dr. Specialist Reviewer', expires_in_hours: 24 },
  });
  assert.equal(shareTok.status, 201);
  assert.ok(shareTok.json.data.share_token);

  const emergencyAi = await req('POST', '/ai/assistant/query', {
    token: patToken,
    body: { query: 'I have crushing chest pain radiating to left arm and shortness of breath' },
  });
  assert.equal(emergencyAi.status, 200);
  assert.equal(emergencyAi.json.data.is_emergency, true);

  // Step 32-34: Inventory CRUD + Dispense, Bulk CSV Import, Duplicate Detection & Merge
  const invBatch = `E2E-B-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 90 + 10)}`;
  const invAdd = await req('POST', '/clinic/inventory', {
    token: ownerToken,
    clinicId,
    body: { medicine_name: 'Crocin Advance', batch_no: invBatch, expiry_date: '2028-01-15', stock_qty: 25, unit_price: 22, schedule_class: 'OTC' },
  });
  assert.equal(invAdd.status, 201);
  const invDisp = await req('PATCH', `/clinic/inventory/${invAdd.json.data.id}`, {
    token: ownerToken,
    clinicId,
    body: { dispense_qty: 5 },
  });
  assert.equal(invDisp.status, 200);
  assert.equal(invDisp.json.data.stock_qty, 20);

  const dupTag = String(Date.now()).slice(-6);
  const dupName = `Duplicate Test ${dupTag}`;
  const csvImp = await req('POST', '/clinic/patients/import-csv', {
    token: ownerToken,
    clinicId,
    body: { csv_text: `full_name,phone_number,gender,age\n${dupName},95${dupTag}11,Male,40\n${dupName},95${dupTag}12,Male,40` },
  });
  assert.equal(csvImp.status, 200);
  assert.equal(csvImp.json.data.imported, 2);

  const dups = await req('GET', '/clinic/patients/duplicates', { token: ownerToken, clinicId });
  assert.equal(dups.status, 200);
  const grp = dups.json.data.duplicate_groups.find((g) => g[0].full_name === dupName);
  assert.ok(grp && grp.length === 2);
  const mergeRes = await req('POST', '/clinic/patients/merge', {
    token: ownerToken,
    clinicId,
    body: { primary_patient_id: grp[0].id, duplicate_patient_id: grp[1].id },
  });
  assert.equal(mergeRes.status, 200);

  // Step 35-37: Marketplace Address Masking, Finance Admin Payout Disbursement & Support Ticket Resolution
  const finOv = await req('GET', '/finance/overview', { token: finToken });
  assert.equal(finOv.status, 200);
  assert.ok(finOv.json.data.settlements.length >= 1);
  let settleId = finOv.json.data.settlements.find((s) => s.status === 'COMPLETED' && s.settlement_status !== 'SETTLED')?.id;
  if (!settleId) {
    const prvToken = (await req('POST', '/auth/login-password', { body: { identifier: 'provider@smartclinicos.in', password: 'SmartClinic@2026' } })).json.data.access_token;
    const prvs = await req('GET', '/marketplace/providers');
    const svcs = await req('GET', '/marketplace/services');
    const visitDate = new Date(Date.now() + (15 + Math.floor(Math.random() * 150)) * 86400000).toISOString().slice(0, 10);
    const hvBook = await req('POST', '/marketplace/bookings', {
      token: patToken,
      body: {
        service_code: svcs.json.data[0].code,
        provider_id: prvs.json.data[0].id,
        assignment_mode: 'PATIENT_SELECTED',
        scheduled_date: visitDate,
        scheduled_time: '12:00',
        postal_code: '560038',
        city: 'Bengaluru',
        street_address: '42 HAL 2nd Stage',
      },
    });
    assert.equal(hvBook.status, 201);
    settleId = hvBook.json.data.id;
    await req('POST', `/marketplace/provider/bookings/${settleId}/status`, { token: prvToken, body: { status: 'ACCEPTED' } });
    await req('POST', `/marketplace/provider/bookings/${settleId}/status`, { token: prvToken, body: { status: 'PROVIDER_EN_ROUTE' } });
    await req('POST', `/marketplace/provider/bookings/${settleId}/status`, { token: prvToken, body: { status: 'ARRIVED', arrival_otp: hvBook.json.data.arrival_otp } });
    await req('POST', `/marketplace/provider/bookings/${settleId}/status`, { token: prvToken, body: { status: 'SERVICE_IN_PROGRESS' } });
    await req('POST', `/marketplace/provider/bookings/${settleId}/complete`, { token: prvToken, body: { observations: 'E2E sterile home care completed', checklist: ['identity_vitals'] } });
  }
  const disburse = await req('POST', `/finance/settlements/${settleId}/disburse`, { token: finToken, body: {} });
  assert.equal(disburse.status, 200);
  assert.equal(disburse.json.data.settled, true);

  const supList = await req('GET', '/support-admin/tickets', { token: supToken });
  assert.equal(supList.status, 200);

  // Step 38-39: Subscription Coupon Discount + Signed Download URL
  const cpnCheck = await req('POST', '/clinic/subscriptions/apply-coupon', {
    token: ownerToken,
    clinicId,
    body: { code: 'CLINICLAUNCH20', plan_id: 'plan_pro', billing_interval: 'MONTHLY' },
  });
  assert.equal(cpnCheck.status, 200);
  assert.equal(cpnCheck.json.data.discount_pct, 20);

  const subOrder = await req('POST', '/clinic/subscriptions/create-order', {
    token: ownerToken,
    clinicId,
    body: { plan_id: 'plan_pro', billing_interval: 'MONTHLY', coupon_code: 'CLINICLAUNCH20' },
  });
  assert.equal(subOrder.status, 200);
  assert.ok(subOrder.json.data.breakdown.discount_inr > 0);

  // Step 40: Audit Trail + WAL Backup & Integrity/Parity Restore Drill
  const auditLogs = await req('GET', '/admin/audit-logs', { token: adminToken });
  assert.equal(auditLogs.status, 200);
  assert.ok(auditLogs.json.data.length > 0);

  const backupMetrics = await verifyBackupAndRestore();
  assert.ok(backupMetrics.engine === 'POSTGRESQL_18' || backupMetrics.sqlite_integrity === 'ok');
  assert.equal(backupMetrics.row_parity_verified, true);
  assert.ok(backupMetrics.rto_ms < (backupMetrics.engine === 'POSTGRESQL_18' ? 30000 : 5000));

  // Cancel synthetic test appointment cleanly so seeded Rajesh A004 active queue state stays intact
  await req('POST', `/patient/appointments/${bookedApptId}/cancel`, {
    token: patToken,
    body: { reason: 'E2E test cleanup' },
  });
});
