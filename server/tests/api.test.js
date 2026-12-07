const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Use isolated test DB
process.env.DB_PATH = path.resolve(__dirname, '../data/test_smart_clinic.db');
if (!process.env.DATABASE_URL && fs.existsSync(process.env.DB_PATH)) fs.unlinkSync(process.env.DB_PATH);

const { createServer } = require('../src/server');

let baseUrl = '';
let serverHandle = null;
let shutdownFn = null;

async function req(method, endpoint, { token, clinicId, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (clinicId) headers['X-Clinic-ID'] = clinicId;
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method,
    headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch (_) {
    json = text;
  }
  return { status: res.status, json };
}

test.before(async () => {
  const { server, ready, shutdown } = createServer();
  shutdownFn = shutdown;
  await ready;
  await new Promise((resolve) => {
    serverHandle = server.listen(0, () => {
      const addr = serverHandle.address();
      baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;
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
  if (!process.env.DATABASE_URL && fs.existsSync(process.env.DB_PATH)) {
    try { fs.unlinkSync(process.env.DB_PATH); } catch (_) {}
  }
});

test('Public health, clinics, doctors, and non-PHI QR verification', async () => {
  const h = await req('GET', '/health');
  assert.equal(h.status, 200);
  assert.equal(h.json.data.status, 'HEALTHY');

  const clinics = await req('GET', '/discovery/clinics');
  assert.equal(clinics.status, 200);
  assert.ok(clinics.json.data.length >= 2);

  const doctors = await req('GET', '/discovery/doctors');
  assert.equal(doctors.status, 200);
  assert.ok(doctors.json.data.length >= 3);

  const rxVerify = await req('GET', '/discovery/verify-rx/verify-rx-meera-20261201');
  assert.equal(rxVerify.status, 200);
  assert.equal(rxVerify.json.data.is_valid, true);
  assert.equal(rxVerify.json.data.patient_name, undefined);
});

test('Authentication (Password + OTP) and RBAC boundaries', async () => {
  const docLogin = await req('POST', '/auth/login-password', {
    body: { email: 'doctor@smartclinicos.in', password: 'SmartClinic@2026' },
  });
  assert.equal(docLogin.status, 200);
  const docToken = docLogin.json.data.access_token;

  const recLogin = await req('POST', '/auth/login-password', {
    body: { email: 'receptionist@smartclinicos.in', password: 'SmartClinic@2026' },
  });
  assert.equal(recLogin.status, 200);
  const recToken = recLogin.json.data.access_token;

  // Receptionist blocked from clinical notes
  const recNotes = await req('GET', '/clinic/appointments/apt_1/notes', { token: recToken, clinicId: 'cln_careplus' });
  assert.equal(recNotes.status, 403);

  // Receptionist patient list masks allergies/chronic conditions
  const recPatients = await req('GET', '/clinic/patients', { token: recToken, clinicId: 'cln_careplus' });
  assert.equal(recPatients.status, 200);
  assert.equal(recPatients.json.data[0].clinical_fields_restricted, true);
  assert.equal(recPatients.json.data[0].allergies, undefined);

  // Doctor blocked from Super Admin overview
  const adminOverviewByDoc = await req('GET', '/admin/dashboard/overview', { token: docToken });
  assert.equal(adminOverviewByDoc.status, 403);
});

test('Patient Smart Queue, Traffic Departure Intelligence & AI 112/108 Emergency Triage', async () => {
  const patLogin = await req('POST', '/auth/login-password', {
    body: { email: 'patient@smartclinicos.in', password: 'SmartClinic@2026' },
  });
  assert.equal(patLogin.status, 200);
  const patToken = patLogin.json.data.access_token;

  const ticket = await req('GET', '/patient/queue-ticket', { token: patToken });
  assert.equal(ticket.status, 200);
  assert.equal(ticket.json.data.token_number, 'A004');

  const departure = await req('GET', `/patient/traffic/departure-recommendation/${ticket.json.data.appointment_id}`, { token: patToken });
  assert.equal(departure.status, 200);
  assert.ok(departure.json.data.recommended_departure_time);
  assert.equal(departure.json.data.arrival_buffer_minutes, 15);

  const triage = await req('POST', '/ai/assistant/query', {
    token: patToken,
    body: { query: 'I have severe chest pain radiating to left arm and shortness of breath' },
  });
  assert.equal(triage.status, 200);
  assert.equal(triage.json.data.is_emergency, true);
  assert.ok(triage.json.data.helplines.some((h) => h.number === '112'));
});

test('Marketplace Address Masking & Billing GST Calculation', async () => {
  const prvLogin = await req('POST', '/auth/login-password', {
    body: { email: 'provider@smartclinicos.in', password: 'SmartClinic@2026' },
  });
  const prvToken = prvLogin.json.data.access_token;
  const prvDash = await req('GET', '/marketplace/provider/dashboard', { token: prvToken });
  assert.equal(prvDash.status, 200);

  const accepted = prvDash.json.data.bookings.find((b) => b.status === 'ACCEPTED');
  const requested = prvDash.json.data.bookings.find((b) => b.status === 'REQUESTED');
  assert.equal(accepted.address_masked, false);
  assert.equal(requested.address_masked, true);
  assert.ok(requested.street_address.startsWith('[Address Protected]'));

  const adminLogin = await req('POST', '/auth/login-password', {
    body: { email: 'admin@smartclinicos.in', password: 'SmartClinic@2026' },
  });
  const rev = await req('GET', '/admin/revenue/analytics', { token: adminLogin.json.data.access_token });
  assert.equal(rev.status, 200);
  assert.ok(rev.json.data.mrr_inr > 0);
});

test('Walk-in atomic tokens, receipts, Rx lifecycle, AI SOAP & Teleconsultation', async () => {
  const recLogin = await req('POST', '/auth/login-password', {
    body: { email: 'receptionist@smartclinicos.in', password: 'SmartClinic@2026' },
  });
  const recToken = recLogin.json.data.access_token;
  const uniqueTag = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const walkin = await req('POST', '/clinic/queue/walk-in', {
    token: recToken,
    clinicId: 'cln_careplus',
    body: {
      full_name: 'Vikram Singh',
      phone_number: '9888877776',
      gender: 'Male',
      age: 41,
      doctor_id: 'doc_sunita',
      chief_complaint: 'Acute back strain',
      collect_payment: true,
      payment_method: 'UPI',
      payment_reference: `UTR-${uniqueTag}`,
    },
  });
  assert.equal(walkin.status, 201);
  assert.ok(walkin.json.data.queue_entry.token_number.startsWith('A'));
  assert.ok(walkin.json.data.receipt.receipt_number.startsWith('RCP-'));

  // Reusing the same UPI payment_reference must cleanly return 409 DUPLICATE_PAYMENT_REFERENCE (never 500)
  const dupWalkin = await req('POST', '/clinic/queue/walk-in', {
    token: recToken,
    clinicId: 'cln_careplus',
    body: {
      full_name: 'Vikram Singh',
      phone_number: '9888877776',
      doctor_id: 'doc_sunita',
      collect_payment: true,
      payment_method: 'UPI',
      payment_reference: `UTR-${uniqueTag}`,
    },
  });
  assert.equal(dupWalkin.status, 409);
  assert.equal(dupWalkin.json.error.code, 'DUPLICATE_PAYMENT_REFERENCE');

  const docLogin = await req('POST', '/auth/login-password', {
    body: { email: 'doctor@smartclinicos.in', password: 'SmartClinic@2026' },
  });
  const docToken = docLogin.json.data.access_token;

  const draft = await req('POST', '/ai/soap/draft', {
    token: docToken,
    clinicId: 'cln_careplus',
    body: {
      appointment_id: walkin.json.data.appointment.id,
      patient_id: walkin.json.data.patient.id,
      dictation_text: 'Patient has acute lower back spasm for 2 days. No radiation.',
    },
  });
  assert.equal(draft.status, 201);
  assert.equal(draft.json.data.status, 'DRAFT');
  assert.ok(draft.json.data.missing_vitals.length > 0);

  const rx = await req('POST', '/clinic/ehr/prescriptions', {
    token: docToken,
    clinicId: 'cln_careplus',
    body: {
      appointment_id: walkin.json.data.appointment.id,
      patient_id: walkin.json.data.patient.id,
      diagnosis: 'Acute Lumbar Strain (M54.5)',
      medications: [{ medicine_name: 'Zerodol-SP', generic_name: 'Aceclofenac+Paracetamol', dosage: '1 tab', frequency: '1-0-1', duration: '5 days' }],
    },
  });
  assert.equal(rx.status, 201);
  assert.equal(rx.json.data.status, 'DRAFT');

  const pub = await req('POST', `/clinic/ehr/prescriptions/${rx.json.data.id}/finalize`, {
    token: docToken,
    clinicId: 'cln_careplus',
    body: { publish: true },
  });
  assert.equal(pub.status, 200);
  assert.equal(pub.json.data.status, 'PUBLISHED');

  const corr = await req('POST', `/clinic/ehr/prescriptions/${rx.json.data.id}/correction`, {
    token: docToken,
    clinicId: 'cln_careplus',
    body: { correction_reason: 'Updated duration to 3 days after renal review' },
  });
  assert.equal(corr.status, 200);

  const tele = await req('POST', '/teleconsultation/rooms', {
    token: docToken,
    body: { appointment_id: walkin.json.data.appointment.id },
  });
  assert.equal(tele.status, 201);
  assert.ok(tele.json.data.room_code.startsWith('TELE-'));
});

test('Clinic onboarding, Super Admin verification, Subscriptions & GST Invoices', async () => {
  const ownerLogin = await req('POST', '/auth/login-password', {
    body: { email: 'owner@smartclinicos.in', password: 'SmartClinic@2026' },
  });
  const ownerToken = ownerLogin.json.data.access_token;

  const order = await req('POST', '/clinic/subscriptions/create-order', {
    token: ownerToken,
    clinicId: 'cln_careplus',
    body: { plan_id: 'plan_enterprise', billing_interval: 'MONTHLY' },
  });
  assert.equal(order.status, 200);
  assert.equal(order.json.data.breakdown.base_amount_inr, 12999);

  const subRefTag = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const verify = await req('POST', '/clinic/subscriptions/verify-payment', {
    token: ownerToken,
    clinicId: 'cln_careplus',
    body: {
      razorpay_order_id: order.json.data.razorpay_order_id,
      razorpay_payment_id: `pay_test_ent_${subRefTag}`,
      razorpay_signature: 'demo_sig_verified',
    },
  });
  assert.equal(verify.status, 200);
  assert.ok(verify.json.data.invoice.invoice_number.startsWith('INV-'));
  assert.equal(verify.json.data.invoice.cgst_amount, verify.json.data.invoice.sgst_amount);
});
