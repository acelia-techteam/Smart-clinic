// Regression tests for access-control and workflow bugs. Each assertion describes the required behaviour.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const TEST_DB_PATH = path.join(ROOT, 'server/data/security_regression.db');
process.env.DB_PATH = TEST_DB_PATH;
process.env.DISABLE_RATE_LIMIT = 'true';
if (!process.env.DATABASE_URL && fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH);

const { createServer } = require('../server/src/server');

let baseUrl = '';
let shutdownFn = null;
// Distinct numbers per run so the suite can be repeated against the same PostgreSQL database.
const RUN = String(Date.now()).slice(-6);
const phoneFor = (n) => `+9170${n === 'a' ? 11 : n}${RUN}0`.slice(0, 13);

async function req(method, endpoint, { token, clinicId, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (clinicId) headers['x-clinic-id'] = clinicId;
  const res = await fetch(`${baseUrl}${endpoint}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { json = { raw: text }; }
  return { status: res.status, json, data: json.data };
}

async function login(identifier) {
  const r = await req('POST', '/auth/login-password', { body: { identifier, password: 'SmartClinic@2026' } });
  assert.equal(r.status, 200, `login ${identifier}`);
  return r.data.access_token;
}

async function signup(phone, role, extra = {}) {
  await req('POST', '/auth/request-otp', { body: { phone_number: phone, purpose: 'SIGNUP' } });
  return req('POST', '/auth/register', {
    body: { full_name: 'Regression User', phone_number: phone, password: 'StrongPass@2026', role, dpdp_consent: true, otp_code: '123456', ...extra },
  });
}

// A self-service attacker: anyone can sign up as a clinic owner and create a draft clinic.
async function newClinicOwner(n) {
  const reg = await signup(phoneFor(n), 'CLINIC_OWNER');
  assert.equal(reg.status, 201);
  const token = reg.data.access_token;
  const clinic = await req('POST', '/onboarding/clinics', { token, body: { name: `Other Clinic ${n}${RUN}` } });
  assert.equal(clinic.status, 201);
  return { token, clinicId: clinic.data.clinic.id };
}

test.before(async () => {
  const { server, ready, shutdown } = createServer();
  shutdownFn = shutdown;
  await ready;
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;
});

test.after(async () => {
  if (shutdownFn) await shutdownFn();
  if (!process.env.DATABASE_URL && fs.existsSync(TEST_DB_PATH)) {
    try { fs.unlinkSync(TEST_DB_PATH); } catch { /* still open on Windows */ }
  }
});

test('signup requires a mobile OTP and leaves no account behind without one', async () => {
  const phone = phoneFor(1);
  const reg = await req('POST', '/auth/register', {
    body: { full_name: 'No Otp', phone_number: phone, password: 'StrongPass@2026', role: 'PATIENT', dpdp_consent: true },
  });
  assert.equal(reg.status, 400);
  assert.equal(reg.json.error.code, 'OTP_REQUIRED');
  const attempt = await req('POST', '/auth/login-password', { body: { identifier: phone, password: 'StrongPass@2026' } });
  assert.equal(attempt.status, 401);
});

test('a walk-in patient can sign up and gets their existing clinic record', async () => {
  const phone = phoneFor(2);
  const desk = await login('receptionist@smartclinicos.in');
  const walkIn = await req('POST', '/clinic/patients', { token: desk, clinicId: 'cln_careplus', body: { full_name: 'Walk In Person', phone_number: phone } });
  assert.equal(walkIn.status, 201);
  const reg = await signup(phone, 'PATIENT');
  assert.equal(reg.status, 201);
  const exported = await req('GET', '/patient/account/export', { token: reg.data.access_token });
  const mine = exported.data.patient_profiles.find((p) => p.id === walkIn.data.id);
  assert.equal(mine?.user_id, reg.data.user.id);
});

test('signed download links are only issued to people allowed to read the document', async () => {
  const owner = await login('patient@smartclinicos.in');
  const doc = await req('POST', '/patient/documents', { token: owner, body: { title: `Private report ${RUN}` } });
  assert.equal(doc.status, 201);
  const body = { resource_type: 'MEDICAL_DOCUMENT', resource_id: doc.data.id };

  const stranger = await login('meera.iyer@example.in');
  assert.equal((await req('POST', '/files/sign', { token: stranger, body })).status, 403);
  const outsider = await newClinicOwner(3);
  assert.equal((await req('POST', '/files/sign', { token: outsider.token, clinicId: outsider.clinicId, body })).status, 403);
  assert.equal((await req('POST', '/files/sign', { token: await login('receptionist@smartclinicos.in'), body })).status, 403);

  assert.equal((await req('POST', '/files/sign', { token: owner, body })).status, 200);
  assert.equal((await req('POST', '/files/sign', { token: await login('doctor@smartclinicos.in'), body })).status, 200);
});

test('a clinic owner cannot create platform administrator accounts', async () => {
  const attacker = await newClinicOwner(4);
  for (const role_name of ['SUPER_ADMIN', 'FINANCE_ADMIN', 'SUPPORT_ADMIN']) {
    const r = await req('POST', `/clinics/${attacker.clinicId}/members`, {
      token: attacker.token, body: { full_name: 'Escalate', phone_number: phoneFor(5), role_name },
    });
    assert.equal(r.status, 400, role_name);
  }
});

test('one clinic cannot see or act on another clinic\'s patients', async () => {
  const attacker = await newClinicOwner(6);
  const rooms = await req('GET', '/teleconsultation/rooms', { token: attacker.token });
  assert.equal(rooms.status, 200);
  assert.equal(rooms.data.filter((r) => r.clinic_id !== attacker.clinicId).length, 0, 'teleconsultation rooms');

  const provider = await login('provider@smartclinicos.in');
  assert.equal((await req('GET', '/teleconsultation/rooms', { token: provider })).data.length, 0);
  const patient = await login('patient@smartclinicos.in');
  const own = await req('GET', '/teleconsultation/rooms', { token: patient });
  assert.equal(own.data.some((r) => r.doctor_token || r.patient_token), false, 'room tokens in list');

  const consent = await req('POST', '/abdm/consents', {
    token: attacker.token, body: { clinic_id: attacker.clinicId, patient_id: 'pat_rajesh', abha_address: 'x@abdm' },
  });
  assert.equal(consent.status, 403);
  const order = await req('POST', '/pharmacy-integration/orders', {
    token: attacker.token, body: { clinic_id: attacker.clinicId, patient_id: 'pat_rajesh', items: [] },
  });
  assert.equal(order.status, 403);
  const payment = await req('POST', '/clinic/payments', {
    token: attacker.token, clinicId: attacker.clinicId, body: { patient_id: 'pat_rajesh', amount: 1 },
  });
  assert.equal(payment.status, 404);

  const careplus = await req('GET', '/clinics/cln_careplus/branches', { token: await login('owner@smartclinicos.in') });
  const schedules = await req('PUT', `/clinics/${attacker.clinicId}/branches/${careplus.data[0].id}/schedules`, {
    token: attacker.token, body: { schedules: [{ day_of_week: 0, opening_time: '00:00', closing_time: '00:01', is_closed: true }] },
  });
  assert.equal(schedules.status, 404);
});

test('front-desk staff cannot read clinical data through doctor views', async () => {
  const desk = await login('receptionist@smartclinicos.in');
  assert.equal((await req('GET', '/clinic/dashboard/doctor', { token: desk, clinicId: 'cln_careplus' })).status, 403);
  const queue = await req('GET', '/clinic/queue/live?doctor_id=doc_sunita', { token: desk, clinicId: 'cln_careplus' });
  assert.equal(queue.status, 200);
  assert.equal(queue.data.entries.some((e) => e.chief_complaint || e.allergies), false);
});

test('public provider pages hide payout details', async () => {
  const list = await req('GET', '/marketplace/providers');
  const detail = await req('GET', `/marketplace/providers/${list.data[0].id}`);
  for (const row of [...list.data, detail.data]) {
    assert.equal('payout_upi_id' in row, false);
    assert.equal('bank_account_masked' in row, false);
  }
});

test('finished appointments cannot be cancelled or checked in again', async () => {
  const patient = await login('meera.iyer@example.in');
  assert.equal((await req('POST', '/patient/appointments/apt_1/cancel', { token: patient, body: {} })).status, 400);
  const desk = await login('receptionist@smartclinicos.in');
  assert.equal((await req('POST', '/clinic/appointments/apt_1/cancel', { token: desk, clinicId: 'cln_careplus', body: { reason: 'late cancel' } })).status, 400);
  assert.equal((await req('POST', '/clinic/appointments/apt_1/check-in', { token: desk, clinicId: 'cln_careplus', body: {} })).status, 400);
});

test('MFA and activation codes lock after repeated wrong guesses', async () => {
  const reg = await signup(phoneFor(7), 'PATIENT');
  await req('POST', '/auth/mfa/toggle', { token: reg.data.access_token, body: { enabled: true } });
  const challenge = await req('POST', '/auth/login-password', { body: { identifier: phoneFor(7), password: 'StrongPass@2026' } });
  assert.equal(challenge.data.mfa_required, true);
  const guess = () => req('POST', '/auth/mfa/verify', { body: { mfa_challenge_token: challenge.data.mfa_challenge_token, mfa_code: '000000' } });
  for (let i = 0; i < 3; i++) assert.equal((await guess()).status, 401);
  assert.equal((await guess()).status, 429);

  assert.equal((await req('POST', '/auth/activate', { body: { identifier: phoneFor(7) } })).status, 400);
});

test('MFA codes are delivered when an SMS gateway is configured', async () => {
  const reg = await signup(phoneFor(8), 'PATIENT');
  await req('POST', '/auth/mfa/toggle', { token: reg.data.access_token, body: { enabled: true } });
  const realFetch = globalThis.fetch;
  const sent = [];
  Object.assign(process.env, { TWILIO_ACCOUNT_SID: 'ACtest', TWILIO_AUTH_TOKEN: 'token', TWILIO_FROM_NUMBER: '+10000000000' });
  globalThis.fetch = async (url, opts) => {
    if (String(url).includes('api.twilio.com')) {
      sent.push(String(opts.body));
      return new Response(JSON.stringify({ sid: 'SM1' }), { status: 201, headers: { 'Content-Type': 'application/json' } });
    }
    return realFetch(url, opts);
  };
  try {
    const challenge = await req('POST', '/auth/login-password', { body: { identifier: phoneFor(8), password: 'StrongPass@2026' } });
    assert.equal(sent.length, 1, 'one SMS dispatched');
    const code = new URLSearchParams(sent[0]).get('Body').match(/\d{6}/)[0];
    const verify = (mfa_code) => req('POST', '/auth/mfa/verify', { body: { mfa_challenge_token: challenge.data.mfa_challenge_token, mfa_code } });
    if (code !== '654321') assert.equal((await verify('654321')).status, 401, 'sandbox code must stop working');
    assert.equal((await verify(code)).status, 200);
  } finally {
    globalThis.fetch = realFetch;
    process.env.TWILIO_ACCOUNT_SID = '';
    process.env.TWILIO_AUTH_TOKEN = '';
    process.env.TWILIO_FROM_NUMBER = '';
  }
});

test('one clinic cannot drive another clinic\'s queue or publish its prescriptions', async () => {
  const attacker = await newClinicOwner(9);
  const owner = await login('owner@smartclinicos.in');
  const queue = await req('GET', '/clinic/queue/live?doctor_id=doc_sunita', { token: owner, clinicId: 'cln_careplus' });
  const entry = queue.data.entries[0];
  const skip = await req('POST', `/clinic/queue/entries/${entry.id}/skip`, { token: attacker.token, clinicId: attacker.clinicId, body: {} });
  assert.equal(skip.status, 404);

  const { getDb, withSystemRlsBypass } = require('../server/src/db/database');
  const rx = await withSystemRlsBypass(() => getDb().prepare("SELECT id FROM prescriptions WHERE clinic_id = 'cln_careplus' LIMIT 1").get());
  // Platform admin holds the permission, so this isolates the "prescription belongs to this clinic" check.
  const admin = await login('admin@smartclinicos.in');
  const publish = await req('POST', `/clinic/ehr/prescriptions/${rx.id}/finalize`, { token: admin, clinicId: attacker.clinicId, body: {} });
  assert.equal(publish.status, 404);
});

test('a home visit cannot be completed without the clinical checklist', async () => {
  const provider = await login('provider@smartclinicos.in');
  const { getDb, withSystemRlsBypass } = require('../server/src/db/database');
  const booking = await withSystemRlsBypass(() => getDb().prepare(`
    SELECT b.id FROM home_visit_bookings b JOIN healthcare_provider_profiles hp ON hp.id = b.provider_id
    JOIN users u ON u.id = hp.user_id WHERE u.email = 'provider@smartclinicos.in' LIMIT 1
  `).get());
  const r = await req('POST', `/marketplace/provider/bookings/${booking.id}/status`, { token: provider, body: { status: 'COMPLETED' } });
  assert.equal(r.status, 400);
  assert.equal(r.json.error.code, 'CHECKLIST_REQUIRED');
});

test('patient CSV export does not hand formulas to a spreadsheet', async () => {
  const desk = await login('receptionist@smartclinicos.in');
  const created = await req('POST', '/clinic/patients', {
    token: desk, clinicId: 'cln_careplus', body: { full_name: `=HYPERLINK("x","${RUN}")`, phone_number: phoneFor(0) },
  });
  assert.equal(created.status, 201);
  const owner = await login('owner@smartclinicos.in');
  const csv = await req('GET', '/clinic/data/export', { token: owner, clinicId: 'cln_careplus' });
  assert.equal(csv.status, 200);
  assert.ok(csv.json.raw.includes(`"'=HYPERLINK(""x"",""${RUN}"")"`));
});

test('in production, only a captured and fully paid webhook activates a plan', async (t) => {
  const env = require('../server/src/config/env');
  // Production mode refuses SQLite, so this runs on PostgreSQL (as CI does).
  if (env.DB_ENGINE !== 'postgres') return t.skip('needs PostgreSQL');
  const billing = require('../server/src/services/billingService');
  const { getDb, withSystemRlsBypass } = require('../server/src/db/database');
  const { clinicId } = await newClinicOwner('a');
  const order = await withSystemRlsBypass(async () => {
    const plan = await getDb().prepare('SELECT id FROM subscription_plans WHERE monthly_price_inr > 0 LIMIT 1').get();
    return billing.createRazorpaySubscriptionOrder(clinicId, plan.id);
  });
  const orderStatus = () => withSystemRlsBypass(async () => (
    await getDb().prepare('SELECT status FROM subscription_payments WHERE razorpay_order_id = ?').get(order.razorpay_order_id)
  ).status);
  const webhook = async (event, amount, orderRef = { order_id: order.razorpay_order_id, notes: [] }) => {
    const body = JSON.stringify({
      event,
      event_id: `evt_${RUN}_${event}_${amount}_${orderRef.order_id ? 'entity' : 'notes'}`,
      payload: { payment: { entity: { id: `pay_${RUN}`, amount, currency: 'INR', ...orderRef } } },
    });
    const signature = crypto.createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET).update(body).digest('hex');
    const res = await fetch(`${baseUrl}/webhooks/razorpay`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': signature }, body });
    assert.equal(res.status, 200);
  };

  env.IS_DEMO_ENV = false;
  try {
    await webhook('payment.authorized', order.amount_paise);
    assert.equal(await orderStatus(), 'CREATED', 'authorised is not captured');
    await webhook('payment.captured', 100);
    assert.equal(await orderStatus(), 'CREATED', 'underpaid');
    await webhook('payment.captured', order.amount_paise, { notes: { clinic_id: clinicId, order_id: order.razorpay_order_id } });
    assert.equal(await orderStatus(), 'CREATED', 'notes are set by the payer and must not pick the order');
    await assert.rejects(
      withSystemRlsBypass(async () => billing.createRazorpaySubscriptionOrder(clinicId, 'PRO')),
      { status: 503 },
      'no made-up orders in production'
    );
    await webhook('payment.captured', order.amount_paise);
    assert.equal(await orderStatus(), 'SUCCESS');
  } finally {
    env.IS_DEMO_ENV = true;
  }

  // A cancelled-at-period-end plan stops working once the period is over.
  const entitlement = () => withSystemRlsBypass(() => billing.checkPlanEntitlement(clinicId, {}));
  assert.equal((await entitlement()).allowed, true);
  await withSystemRlsBypass(() => getDb()
    .prepare('UPDATE clinic_subscriptions SET cancel_at_period_end = 1, current_period_end = ? WHERE clinic_id = ?')
    .run('2020-01-01T00:00:00.000Z', clinicId));
  assert.equal((await entitlement()).allowed, false);
});

test('two clinics can each activate a paid plan in the same month', async () => {
  const { getDb, withSystemRlsBypass } = require('../server/src/db/database');
  const plan = await withSystemRlsBypass(() => getDb().prepare('SELECT id FROM subscription_plans WHERE monthly_price_inr > 0 LIMIT 1').get());
  for (const n of ['12', '13']) {
    const { token, clinicId } = await newClinicOwner(n);
    const order = await req('POST', '/clinic/subscriptions/create-order', { token, clinicId, body: { plan_id: plan.id } });
    assert.ok(order.data?.razorpay_order_id, JSON.stringify(order.json));
    assert.equal(order.data.gateway, 'SIMULATED');
    const paid = await req('POST', '/clinic/subscriptions/verify-payment', {
      token, clinicId,
      body: { razorpay_order_id: order.data.razorpay_order_id, razorpay_payment_id: `pay_${RUN}_${n}`, razorpay_signature: 'demo_sig_ok' },
    });
    assert.equal(paid.status, 200, JSON.stringify(paid.json));
  }
});

// Pretend real keys are configured and answer Razorpay's API ourselves.
async function withRazorpayKeys(respond, fn) {
  const env = require('../server/src/config/env');
  const saved = { id: env.RAZORPAY_KEY_ID, secret: env.RAZORPAY_KEY_SECRET };
  const realFetch = globalThis.fetch;
  const calls = [];
  env.RAZORPAY_KEY_ID = 'rzp_test_regression';
  env.RAZORPAY_KEY_SECRET = 'regression_secret';
  globalThis.fetch = async (url, opts) => {
    if (!String(url).startsWith('https://api.razorpay.com/')) return realFetch(url, opts);
    calls.push({ url: String(url), opts });
    return respond();
  };
  try {
    await fn(calls);
  } finally {
    globalThis.fetch = realFetch;
    env.RAZORPAY_KEY_ID = saved.id;
    env.RAZORPAY_KEY_SECRET = saved.secret;
  }
}

const gatewayReply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('with Razorpay keys, the order is created at Razorpay and only a real signature activates it', async () => {
  const { token, clinicId } = await newClinicOwner('14');
  const razorpayOrderId = `order_REG${RUN}`;
  await withRazorpayKeys(() => gatewayReply(200, { id: razorpayOrderId, status: 'created' }), async (calls) => {
    const order = await req('POST', '/clinic/subscriptions/create-order', { token, clinicId, body: { plan_id: 'PRO' } });
    assert.equal(order.status, 200, JSON.stringify(order.json));
    assert.equal(order.data.razorpay_order_id, razorpayOrderId);
    assert.equal(order.data.gateway, 'RAZORPAY');
    assert.equal(JSON.stringify(order.json).includes('regression_secret'), false);

    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://api.razorpay.com/v1/orders');
    assert.equal(calls[0].opts.method, 'POST');
    assert.equal(calls[0].opts.headers.Authorization, `Basic ${Buffer.from('rzp_test_regression:regression_secret').toString('base64')}`);
    const sent = JSON.parse(calls[0].opts.body);
    assert.equal(sent.amount, order.data.amount_paise);
    assert.ok(Number.isInteger(sent.amount));
    assert.equal(sent.currency, 'INR');
    assert.ok(sent.receipt.length <= 40);

    const verify = (razorpay_signature) => req('POST', '/clinic/subscriptions/verify-payment', {
      token, clinicId, body: { razorpay_order_id: razorpayOrderId, razorpay_payment_id: `pay_real_${RUN}`, razorpay_signature },
    });
    assert.equal((await verify('demo_sig_forged')).status, 400, 'demo signature');
    assert.equal((await verify(undefined)).status, 400, 'missing signature');
    const signature = crypto.createHmac('sha256', 'regression_secret').update(`${razorpayOrderId}|pay_real_${RUN}`).digest('hex');
    assert.equal((await verify(signature)).status, 200);
  });
});

test('a Razorpay outage fails the order without using up the coupon', async () => {
  const { getDb, withSystemRlsBypass } = require('../server/src/db/database');
  const used = () => withSystemRlsBypass(async () => (
    await getDb().prepare("SELECT used_count FROM coupons WHERE code = 'CLINICLAUNCH20'").get()
  ).used_count);
  const { token, clinicId } = await newClinicOwner('15');
  const before = await used();
  await withRazorpayKeys(() => gatewayReply(500, { error: { description: 'down' } }), async () => {
    const order = await req('POST', '/clinic/subscriptions/create-order', { token, clinicId, body: { plan_id: 'PRO', coupon_code: 'CLINICLAUNCH20' } });
    assert.equal(order.status, 502, JSON.stringify(order.json));
  });
  assert.equal(await used(), before);
});

test('public kiosk check-in never reveals who a mobile number belongs to', async () => {
  const phone = phoneFor('16');
  const storedName = `Hidden Patient ${RUN}`;
  const desk = await login('receptionist@smartclinicos.in');
  const registered = await req('POST', '/clinic/patients', { token: desk, clinicId: 'cln_careplus', body: { full_name: storedName, phone_number: phone } });
  assert.equal(registered.status, 201);

  const checkin = () => req('POST', '/kiosk/cln_careplus/checkin', { body: { phone_number: phone, doctor_id: 'doc_sunita' } });
  const walkIn = await checkin();
  assert.equal(walkIn.status, 201);
  const booked = await checkin();
  assert.equal(booked.status, 200);
  assert.equal(booked.data.mode, 'EXISTING_APPOINTMENT');
  assert.equal(booked.data.token_number, walkIn.data.token_number);

  for (const r of [walkIn, booked]) assert.equal(JSON.stringify(r.json).includes(storedName), false, 'stored name');
  assert.equal('doctor_name' in booked.data, false);
  assert.equal('booking_ref' in booked.data, false);
});
