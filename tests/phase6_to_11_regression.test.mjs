import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const require = createRequire(import.meta.url);

const TEST_DB_PATH = path.join(ROOT, 'server/data/phase6_to_11_regression.db');
process.env.DB_PATH = TEST_DB_PATH;
process.env.DISABLE_RATE_LIMIT = 'true';
if (!process.env.DATABASE_URL && fs.existsSync(TEST_DB_PATH)) {
  fs.unlinkSync(TEST_DB_PATH);
}

const { createServer } = require('../server/src/server');

let rootUrl = '';
let baseUrl = '';
let shutdownFn = null;

async function req(method, endpoint, { token, clinicId, body, headers = {}, isAbsolute = false } = {}) {
  const isForm = body instanceof FormData;
  const hdrs = { ...(isForm ? {} : { 'Content-Type': 'application/json' }), ...headers };
  if (token) hdrs.Authorization = `Bearer ${token}`;
  if (clinicId) hdrs['x-clinic-id'] = clinicId;

  const target = isAbsolute ? `${rootUrl}${endpoint}` : `${baseUrl}${endpoint}`;
  const res = await fetch(target, {
    method,
    headers: hdrs,
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
  });
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/pdf')) {
    const ab = await res.arrayBuffer();
    return { status: res.status, buffer: Buffer.from(ab), contentType: ct };
  }
  const text = await res.text();
  let json = {};
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json, text, contentType: ct };
}

test.before(async () => {
  const { server, ready, shutdown } = createServer();
  shutdownFn = shutdown;
  await ready;
  await new Promise((resolve) => {
    server.listen(0, () => {
      const addr = server.address();
      rootUrl = `http://127.0.0.1:${addr.port}`;
      baseUrl = `${rootUrl}/api/v1`;
      resolve();
    });
  });
});

test.after(async () => {
  if (shutdownFn) await shutdownFn();
  if (fs.existsSync(TEST_DB_PATH)) {
    try { fs.unlinkSync(TEST_DB_PATH); } catch {}
  }
});

test('Phase 6-7: Cross-Tenant EHR Guards, Rx State Guards, Doc Download, Reminders & Automation Logs', async () => {
  const docToken = (await req('POST', '/auth/login-password', { body: { email: 'doctor@smartclinicos.in', password: 'SmartClinic@2026' } })).json.data.access_token;
  const ownerToken = (await req('POST', '/auth/login-password', { body: { email: 'owner@smartclinicos.in', password: 'SmartClinic@2026' } })).json.data.access_token;
  const pat1Token = (await req('POST', '/auth/login-password', { body: { email: 'patient@smartclinicos.in', password: 'SmartClinic@2026' } })).json.data.access_token;

  // Cross-tenant patient_id rejected on Rx, Document, Follow-up, Referral & Lab Order
  assert.equal((await req('POST', '/clinic/ehr/prescriptions', { token: docToken, clinicId: 'cln_careplus', body: { patient_id: 'pat_other_clinic_99', diagnosis: 'Viral URI' } })).status, 404);
  const crossDocFd = new FormData();
  crossDocFd.append('patient_id', 'pat_other_clinic_99');
  crossDocFd.append('title', 'Other Tenant Scan');
  crossDocFd.append('file', new Blob(['%PDF-1.4\n1 0 obj\n<<>>\nendobj\n'], { type: 'application/pdf' }), 'scan.pdf');
  assert.equal((await req('POST', '/clinic/ehr/documents', { token: docToken, clinicId: 'cln_careplus', body: crossDocFd })).status, 404);
  assert.equal((await req('POST', '/clinic/ehr/follow-ups', { token: docToken, clinicId: 'cln_careplus', body: { patient_id: 'pat_other_clinic_99', scheduled_date: '2026-12-30', reason: 'Review' } })).status, 404);
  assert.equal((await req('POST', '/clinic/ehr/referrals', { token: docToken, clinicId: 'cln_careplus', body: { patient_id: 'pat_other_clinic_99', referred_to_specialty: 'Cardiology', clinical_reason: 'ECG eval' } })).status, 404);
  assert.equal((await req('POST', '/lab-integration/orders', { token: docToken, clinicId: 'cln_careplus', body: { patient_id: 'pat_other_clinic_99', lab_code: 'LALPATH', tests: [{ name: 'CBC' }] } })).status, 404);

  // Create future slot appointment for Rx/Document lifecycle test without disturbing seeded A004
  const slotDate = new Date(Date.now() + (60 + Math.floor(Math.random() * 120)) * 86400000).toISOString().slice(0, 10);
  const slotTime = `14:${String(10 + Math.floor(Math.random() * 45)).padStart(2, '0')}`;
  const book = await req('POST', '/patient/book-slot', {
    token: pat1Token,
    body: { clinic_id: 'cln_careplus', doctor_id: 'doc_sunita', appointment_date: slotDate, appointment_time: slotTime, chief_complaint: 'Phase 6-11 test encounter' },
  });
  assert.equal(book.status, 201);
  const apptId = book.json.data.id;
  const patId = book.json.data.patient_id;

  const draftRx = await req('POST', '/clinic/ehr/prescriptions', {
    token: docToken,
    clinicId: 'cln_careplus',
    body: {
      appointment_id: apptId,
      patient_id: patId,
      diagnosis: 'Upper Respiratory Illness',
      medications: [{ medicine_name: 'Dolo 650', generic_name: 'Paracetamol', dosage: '650 mg', frequency: '1-0-1', duration: '3 days' }],
    },
  });
  assert.equal(draftRx.status, 201);
  const rxId = draftRx.json.data.id;

  // Cannot issue correction on DRAFT Rx
  assert.equal((await req('POST', `/clinic/ehr/prescriptions/${rxId}/correction`, { token: docToken, clinicId: 'cln_careplus', body: { correction_reason: 'Premature draft correction' } })).status, 400);

  // Finalize Rx -> appointment detail hydrates medications cleanly -> Void -> double Void blocked
  assert.equal((await req('POST', `/clinic/ehr/prescriptions/${rxId}/finalize`, { token: docToken, clinicId: 'cln_careplus', body: { publish: true } })).status, 200);
  const detail = await req('GET', `/clinic/appointments/${apptId}`, { token: docToken, clinicId: 'cln_careplus' });
  assert.equal(detail.status, 200);
  assert.equal(detail.json.data.prescription.medications.length, 1);

  assert.equal((await req('POST', `/clinic/ehr/prescriptions/${rxId}/void`, { token: docToken, clinicId: 'cln_careplus', body: { void_reason: 'Patient allergy update' } })).status, 200);
  assert.equal((await req('POST', `/clinic/ehr/prescriptions/${rxId}/void`, { token: docToken, clinicId: 'cln_careplus', body: { void_reason: 'Duplicate void' } })).status, 400);

  // Upload clinical PDF & download it
  const validFd = new FormData();
  validFd.append('patient_id', patId);
  validFd.append('title', 'Phase6_CBC_Report');
  validFd.append('document_type', 'LAB_REPORT');
  validFd.append('file', new Blob(['%PDF-1.4\n1 0 obj\n<<>>\nendobj\n'], { type: 'application/pdf' }), 'cbc.pdf');
  const upDoc = await req('POST', '/clinic/ehr/documents', { token: docToken, clinicId: 'cln_careplus', body: validFd });
  assert.equal(upDoc.status, 201);
  const dlDoc = await req('GET', `/clinic/ehr/documents/${upDoc.json.data.id}/download`, { token: docToken, clinicId: 'cln_careplus' });
  assert.equal(dlDoc.status, 200);
  assert.equal(dlDoc.buffer.subarray(0, 5).toString('ascii'), '%PDF-');

  // Phase 7 Automation sweep + clinic logs
  const sweep = await req('POST', '/clinic/automation/run-reminders', { token: ownerToken, clinicId: 'cln_careplus', body: {} });
  assert.equal(sweep.status, 200);
  assert.ok(typeof sweep.json.data.scanned === 'number');
  const logs = await req('GET', '/clinic/automation/logs', { token: ownerToken, clinicId: 'cln_careplus' });
  assert.equal(logs.status, 200);
  assert.ok(Array.isArray(logs.json.data));

  // Cleanup test appointment cleanly
  await req('POST', `/patient/appointments/${apptId}/cancel`, { token: pat1Token, body: { reason: 'Phase 6-11 test cleanup' } });
});

test('Phase 8-9: OTP Home Provider Onboarding, Finance Disburse Guard & Marketplace Cross-User IDORs', async () => {
  const pat1Token = (await req('POST', '/auth/login-password', { body: { email: 'patient@smartclinicos.in', password: 'SmartClinic@2026' } })).json.data.access_token;
  const pat2Token = (await req('POST', '/auth/login-password', { body: { email: 'meera.iyer@example.in', password: 'SmartClinic@2026' } })).json.data.access_token;
  const prvToken = (await req('POST', '/auth/login-password', { body: { email: 'provider@smartclinicos.in', password: 'SmartClinic@2026' } })).json.data.access_token;
  const finToken = (await req('POST', '/auth/login-password', { body: { email: 'finance@smartclinicos.in', password: 'SmartClinic@2026' } })).json.data.access_token;
  const adminToken = (await req('POST', '/auth/login-password', { body: { email: 'admin@smartclinicos.in', password: 'SmartClinic@2026' } })).json.data.access_token;

  // OTP signup with role=HOME_PROVIDER provisions provider dashboard cleanly
  const otpPhone = `94${String(Date.now()).slice(-8)}`;
  assert.equal((await req('POST', '/auth/request-otp', { body: { phone_number: otpPhone } })).status, 200);
  const otpPrv = await req('POST', '/auth/verify-otp', {
    body: { phone_number: otpPhone, otp_code: '123456', full_name: 'Nurse OTP New', role: 'HOME_PROVIDER' },
  });
  assert.equal(otpPrv.status, 200);
  assert.equal((await req('GET', '/marketplace/provider/dashboard', { token: otpPrv.json.data.access_token })).status, 200);

  // Pick a provider from marketplace
  const prvs = await req('GET', '/marketplace/providers');
  assert.equal(prvs.status, 200);
  const prvId = prvs.json.data[0].id;
  const svcs = await req('GET', '/marketplace/services');
  const svcCode = svcs.json.data[0].code;

  const visitDate = new Date(Date.now() + (30 + Math.floor(Math.random() * 90)) * 86400000).toISOString().slice(0, 10);
  const bk = await req('POST', '/marketplace/bookings', {
    token: pat1Token,
    body: {
      service_code: svcCode,
      provider_id: prvId,
      assignment_mode: 'PATIENT_SELECTED',
      scheduled_date: visitDate,
      scheduled_time: '15:30',
      postal_code: '560038',
      city: 'Bengaluru',
      street_address: '88 Indiranagar 100ft Rd',
    },
  });
  assert.equal(bk.status, 201);
  const bId = bk.json.data.id;
  const arrivalOtp = bk.json.data.arrival_otp;

  // Cross-user IDOR blocks on marketplace bookings
  assert.equal((await req('GET', `/marketplace/bookings/${bId}`, { token: pat2Token })).status, 403);
  assert.equal((await req('POST', `/marketplace/bookings/${bId}/cancel`, { token: pat2Token, body: { reason: 'IDOR cancel' } })).status, 403);
  assert.equal((await req('POST', '/marketplace/review', { token: pat2Token, body: { booking_id: bId, rating: 5 } })).status, 403);
  assert.equal((await req('POST', '/marketplace/complaints', { token: pat2Token, body: { booking_id: bId, subject: 'IDOR', description: 'Fake complaint' } })).status, 403);
  assert.equal((await req('POST', `/marketplace/provider/bookings/${bId}/status`, { token: pat2Token, body: { status: 'ACCEPTED' } })).status, 403);
  assert.equal((await req('POST', `/marketplace/provider/bookings/${bId}/complete`, { token: otpPrv.json.data.access_token, body: { observations: 'Spoofed', checklist: ['vitals'] } })).status, 403);

  // Finance/Admin disburse & refund guards before completion/cancellation
  assert.equal((await req('POST', `/finance/settlements/${bId}/disburse`, { token: finToken, body: {} })).status, 400);
  assert.equal((await req('POST', `/admin/settlements/${bId}/disburse`, { token: adminToken, body: {} })).status, 400);
  assert.equal((await req('POST', `/finance/refunds/${bId}/process`, { token: finToken, body: {} })).status, 400);

  // Complete visit properly with OTP & checklist -> Disburse T+1 -> Duplicate disburse blocked (409)
  assert.equal((await req('POST', `/marketplace/provider/bookings/${bId}/status`, { token: prvToken, body: { status: 'ACCEPTED' } })).status, 200);
  assert.equal((await req('POST', `/marketplace/provider/bookings/${bId}/status`, { token: prvToken, body: { status: 'PROVIDER_EN_ROUTE' } })).status, 200);
  assert.equal((await req('POST', `/marketplace/provider/bookings/${bId}/status`, { token: prvToken, body: { status: 'ARRIVED', arrival_otp: arrivalOtp } })).status, 200);
  assert.equal((await req('POST', `/marketplace/provider/bookings/${bId}/status`, { token: prvToken, body: { status: 'SERVICE_IN_PROGRESS' } })).status, 200);
  assert.equal((await req('POST', `/marketplace/provider/bookings/${bId}/complete`, { token: prvToken, body: { observations: 'Wound healed cleanly', checklist: ['identity_vitals', 'sterile_consumables'] } })).status, 200);
  assert.equal((await req('POST', `/finance/settlements/${bId}/disburse`, { token: finToken, body: {} })).status, 200);
  assert.equal((await req('POST', `/finance/settlements/${bId}/disburse`, { token: finToken, body: {} })).status, 409);

  // Provider services & availability endpoints succeed cleanly
  assert.equal((await req('PUT', '/marketplace/provider/services', { token: prvToken, body: { services: [{ service_code: svcCode, custom_price: 700 }] } })).status, 200);
  assert.equal((await req('PUT', '/marketplace/provider/availability', { token: prvToken, body: { availability: [{ day_of_week: 1, start_time: '09:00', end_time: '18:00', is_available: 1 }] } })).status, 200);
});

test('Phase 10-11: Teleconsult/ABDM/FHIR/Pharmacy Security, Metrics, OpenAPI & Restore Scripts', async () => {
  const pat1Token = (await req('POST', '/auth/login-password', { body: { email: 'patient@smartclinicos.in', password: 'SmartClinic@2026' } })).json.data.access_token;
  const pat2Token = (await req('POST', '/auth/login-password', { body: { email: 'meera.iyer@example.in', password: 'SmartClinic@2026' } })).json.data.access_token;
  const docToken = (await req('POST', '/auth/login-password', { body: { email: 'doctor@smartclinicos.in', password: 'SmartClinic@2026' } })).json.data.access_token;
  const recToken = (await req('POST', '/auth/login-password', { body: { email: 'receptionist@smartclinicos.in', password: 'SmartClinic@2026' } })).json.data.access_token;

  // Book temporary teleconsultation slot for Patient 1
  const slotDate = new Date(Date.now() + (190 + Math.floor(Math.random() * 60)) * 86400000).toISOString().slice(0, 10);
  const slotTime = `16:${String(10 + Math.floor(Math.random() * 45)).padStart(2, '0')}`;
  const book = await req('POST', '/patient/book-slot', {
    token: pat1Token,
    body: { clinic_id: 'cln_careplus', doctor_id: 'doc_sunita', appointment_date: slotDate, appointment_time: slotTime, is_teleconsultation: true },
  });
  assert.equal(book.status, 201);
  const apptId = book.json.data.id;
  const patId = book.json.data.patient_id;

  // Teleconsult room creation + participant role checks
  assert.equal((await req('POST', '/teleconsultation/rooms', { token: pat2Token, body: { appointment_id: apptId } })).status, 403);
  const roomRes = await req('POST', '/teleconsultation/rooms', { token: pat1Token, body: { appointment_id: apptId } });
  assert.equal(roomRes.status, 201);
  assert.equal(roomRes.json.data.doctor_token, undefined);
  assert.ok(roomRes.json.data.participant_token);
  const roomCode = roomRes.json.data.room_code;

  // Outsider blocked; patient blocked from calling IN_CALL admit; doctor allowed; completed closes cleanly
  assert.equal((await req('POST', `/teleconsultation/rooms/${roomCode}/status`, { token: pat2Token, body: { status: 'COMPLETED' } })).status, 403);
  assert.equal((await req('POST', `/teleconsultation/rooms/${roomCode}/status`, { token: pat1Token, body: { status: 'IN_CALL' } })).status, 403);
  assert.equal((await req('POST', `/teleconsultation/rooms/${roomCode}/status`, { token: docToken, body: { status: 'IN_CALL' } })).status, 200);
  assert.equal((await req('POST', `/teleconsultation/rooms/${roomCode}/status`, { token: docToken, body: { status: 'COMPLETED' } })).status, 200);

  // ABDM consent & FHIR bundle scoping
  assert.equal((await req('GET', `/abdm/fhir/bundle/${apptId}`, { token: pat2Token })).status, 403);
  assert.equal((await req('GET', `/abdm/fhir/bundle/${apptId}`, { token: recToken })).status, 403);
  assert.equal((await req('GET', `/abdm/fhir/bundle/${apptId}`, { token: docToken })).status, 200);

  const con = await req('POST', '/abdm/consents', { token: pat1Token, body: { clinic_id: 'cln_careplus', patient_id: patId, abha_address: 'rajesh@abdm' } });
  assert.equal(con.status, 201);
  const conId = con.json.data.id;
  const pat2Consents = await req('GET', '/abdm/consents', { token: pat2Token });
  assert.equal(pat2Consents.json.data.some((c) => c.id === conId), false);
  assert.equal((await req('POST', `/abdm/consents/${conId}/revoke`, { token: pat2Token })).status, 403);
  assert.equal((await req('POST', `/abdm/consents/${conId}/revoke`, { token: pat1Token })).status, 200);

  // Pharmacy stock check + orders CRUD & ownership
  const stock = await req('POST', '/pharmacy-integration/stock-check', { token: pat1Token, body: { clinic_id: 'cln_careplus', medicine_names: ['Dolo'] } });
  assert.equal(stock.status, 200);
  assert.ok(Array.isArray(stock.json.data.items));
  assert.equal((await req('POST', '/pharmacy-integration/orders', { token: pat2Token, body: { clinic_id: 'cln_careplus', patient_id: patId, partner_code: 'APOLLO', items: [{ name: 'Dolo 650', quantity: 2, unit_price: 30 }] } })).status, 403);
  const pOrd = await req('POST', '/pharmacy-integration/orders', { token: pat1Token, body: { clinic_id: 'cln_careplus', patient_id: patId, partner_code: 'APOLLO', items: [{ name: 'Dolo 650', quantity: 2, unit_price: 30 }] } });
  assert.equal(pOrd.status, 201);
  assert.equal(Number(pOrd.json.data.total_amount), 60);
  assert.equal((await req('GET', `/pharmacy-integration/orders/${pOrd.json.data.id}`, { token: pat2Token })).status, 403);
  assert.equal((await req('GET', `/pharmacy-integration/orders/${pOrd.json.data.id}`, { token: pat1Token })).status, 200);

  // Phase 11 Metrics, OpenAPI & DevOps config checks
  const metrics = await req('GET', '/metrics', { isAbsolute: true });
  assert.equal(metrics.status, 200);
  assert.match(metrics.text, /scos_http_requests_total/);
  assert.match(metrics.text, /scos_active_socket_connections/);
  assert.match(metrics.text, /scos_process_memory_bytes/);
  assert.match(metrics.text, /scos_pg_pool_total/);

  const spec = await req('GET', '/openapi.json');
  assert.equal(spec.status, 200);
  assert.ok(spec.json.paths['/clinic/automation/logs']);
  assert.ok(spec.json.paths['/pharmacy-integration/stock-check']);
  assert.ok(spec.json.paths['/abdm/consents']);

  const restoreSh = fs.readFileSync(path.join(ROOT, 'deploy/restore.sh'), 'utf8');
  assert.match(restoreSh, /--no-owner --no-privileges/);
  assert.match(restoreSh, /sha256sum/);
  const nginxConf = fs.readFileSync(path.join(ROOT, 'deploy/nginx.conf'), 'utf8');
  assert.match(nginxConf, /proxy_read_timeout 3600s/);
  assert.match(nginxConf, /deny all;/);

  await req('POST', `/patient/appointments/${apptId}/cancel`, { token: pat1Token, body: { reason: 'Phase 10-11 test cleanup' } });
});
