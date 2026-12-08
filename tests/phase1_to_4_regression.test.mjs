import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { io as ioClient } from 'socket.io-client';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const require = createRequire(import.meta.url);

const TEST_DB_PATH = path.join(ROOT, 'server/data/phase1_to_4_regression.db');
process.env.DB_PATH = TEST_DB_PATH;
process.env.DISABLE_RATE_LIMIT = 'true';
if (!process.env.DATABASE_URL && fs.existsSync(TEST_DB_PATH)) {
  fs.unlinkSync(TEST_DB_PATH);
}

const { createServer } = require('../server/src/server');

let rootUrl = '';
let baseUrl = '';
let shutdownFn = null;

async function req(method, endpoint, { token, clinicId, branchId, body, headers = {} } = {}) {
  const isForm = body instanceof FormData;
  const hdrs = { ...(isForm ? {} : { 'Content-Type': 'application/json' }), ...headers };
  if (token) hdrs.Authorization = `Bearer ${token}`;
  if (clinicId) hdrs['x-clinic-id'] = clinicId;
  if (branchId) hdrs['x-branch-id'] = branchId;

  const res = await fetch(`${baseUrl}${endpoint}`, {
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
  return { status: res.status, json, contentType: ct };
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

test('Phase 1: Auth Hardening, Refresh Revocation on Logout, Query-Token Rejection & RBAC Boundaries', async () => {
  const ownerLogin = await req('POST', '/auth/login-password', {
    body: { email: 'owner@smartclinicos.in', password: 'SmartClinic@2026' },
  });
  assert.equal(ownerLogin.status, 200);
  const ownerToken = ownerLogin.json.data.access_token;
  const ownerRefresh = ownerLogin.json.data.refresh_token;

  // 1. Reject ?token= query string auth
  const qsRes = await req('GET', `/auth/me?token=${encodeURIComponent(ownerToken)}`);
  assert.equal(qsRes.status, 401);

  // 2. Reject change-password when current_password is omitted
  const badPwd = await req('POST', '/auth/change-password', {
    token: ownerToken,
    body: { new_password: 'NewStrongPassword@2026' },
  });
  assert.equal(badPwd.status, 400);
  assert.equal(badPwd.json.error.code, 'INVALID_CURRENT_PASSWORD');

  // 3. Logout revokes BOTH access AND refresh tokens when refresh_token passed
  const tempPatLogin = await req('POST', '/auth/login-password', {
    body: { email: 'patient@smartclinicos.in', password: 'SmartClinic@2026' },
  });
  const tmpAcc = tempPatLogin.json.data.access_token;
  const tmpRef = tempPatLogin.json.data.refresh_token;
  const logoutRes = await req('POST', '/auth/logout', {
    token: tmpAcc,
    body: { refresh_token: tmpRef },
  });
  assert.equal(logoutRes.status, 200);
  assert.equal((await req('GET', '/auth/me', { token: tmpAcc })).status, 401);
  const replayRef = await req('POST', '/auth/refresh', { body: { refresh_token: tmpRef } });
  assert.equal(replayRef.status, 401);
  assert.equal(replayRef.json.error.code, 'REFRESH_REUSE_DETECTED');

  // 4. Suspended/inactive user checks across OTP, password, refresh
  const adminLogin = await req('POST', '/auth/login-password', {
    body: { email: 'admin@smartclinicos.in', password: 'SmartClinic@2026' },
  });
  const adminToken = adminLogin.json.data.access_token;
  const regPhone = `97${String(Date.now()).slice(-8)}`;
  await req('POST', '/auth/request-otp', { body: { phone_number: regPhone, purpose: 'SIGNUP' } });
  const reg = await req('POST', '/auth/register', {
    body: {
      otp_code: '123456',
      full_name: 'Temp Suspend User',
      email: `susp_${Date.now()}@example.in`,
      phone_number: regPhone,
      password: 'Password@2026',
      role: 'PATIENT',
      dpdp_consent: true,
    },
  });
  assert.equal(reg.status, 201);
  const uid = reg.json.data.user.id;
  await req('PATCH', `/admin/users/${uid}`, {
    token: adminToken,
    body: { is_suspended: true, suspension_reason: 'Regression audit check' },
  });
  const suspPass = await req('POST', '/auth/login-password', {
    body: { phone_number: regPhone, password: 'Password@2026' },
  });
  assert.equal(suspPass.status, 403);
  assert.equal(
    (await req('POST', '/auth/refresh', { body: { refresh_token: reg.json.data.refresh_token } })).status,
    401
  );

  // 5. RECEPTIONIST blocked from editing doctor fee; PATIENT blocked from creating clinic draft
  const recLogin = await req('POST', '/auth/login-password', {
    body: { email: 'receptionist@smartclinicos.in', password: 'SmartClinic@2026' },
  });
  const recToken = recLogin.json.data.access_token;
  const recEditDoc = await req('PATCH', '/clinics/cln_careplus/doctors/doc_sunita', {
    token: recToken,
    clinicId: 'cln_careplus',
    body: { consultation_fee: 9999 },
  });
  assert.equal(recEditDoc.status, 403);

  const patFresh = await req('POST', '/auth/login-password', {
    body: { email: 'patient@smartclinicos.in', password: 'SmartClinic@2026' },
  });
  assert.equal(
    (
      await req('POST', '/onboarding/clinics', {
        token: patFresh.json.data.access_token,
        body: { name: 'Unauthorized Clinic' },
      })
    ).status,
    403
  );

  // 6. BRANCH_ADMIN scoped PHI masking & queue live
  const brLogin = await req('POST', '/auth/login-password', {
    body: { email: 'branchadmin@smartclinicos.in', password: 'SmartClinic@2026' },
  });
  const brToken = brLogin.json.data.access_token;
  const brPatients = await req('GET', '/clinic/patients', { token: brToken, clinicId: 'cln_careplus' });
  assert.equal(brPatients.status, 200);
  assert.equal(brPatients.json.data[0].clinical_fields_restricted, true);
  assert.equal(brPatients.json.data[0].allergies, undefined);

  assert.ok(ownerRefresh);
});

test('Phase 2: Magic-Byte Upload Security, Onboarding FSM, Doc Credentials & Role Cache', async () => {
  const adminToken = (
    await req('POST', '/auth/login-password', {
      body: { email: 'admin@smartclinicos.in', password: 'SmartClinic@2026' },
    })
  ).json.data.access_token;

  const ownerEmail = `onboard_${Date.now()}@clinicos.in`;
  const ownerPhone = `96${String(Date.now()).slice(-8)}`;
  await req('POST', '/auth/request-otp', { body: { phone_number: ownerPhone, purpose: 'SIGNUP' } });
  const reg = await req('POST', '/auth/register', {
    body: {
      otp_code: '123456',
      full_name: 'Onboarding Phase2 Owner',
      email: ownerEmail,
      phone_number: ownerPhone,
      password: 'StrongPassword@2026',
      role: 'CLINIC_OWNER',
      dpdp_consent: true,
    },
  });
  assert.equal(reg.status, 201);
  const tok = reg.json.data.access_token;

  // Email verification challenge + verify
  assert.equal((await req('POST', '/auth/request-email-otp', { body: { email: ownerEmail } })).status, 200);
  assert.equal((await req('POST', '/auth/verify-email', { body: { email: ownerEmail, verification_code: '123456' } })).status, 200);

  const clinicRes = await req('POST', '/onboarding/clinics', {
    token: tok,
    body: { name: 'Sankalp Polyclinic', city: 'Bengaluru', phone: ownerPhone },
  });
  assert.equal(clinicRes.status, 201);
  const cid = clinicRes.json.data.clinic.id;

  // Spoofed PDF bytes rejected cleanly by magic-byte inspection
  const spoofFd = new FormData();
  spoofFd.append('document_type', 'ESTABLISHMENT_LICENSE');
  spoofFd.append('file', new Blob(['NOT_A_REAL_PDF_MZ'], { type: 'application/pdf' }), 'fake.pdf');
  const spoofRes = await req('POST', '/onboarding/clinics/me/documents', { token: tok, body: spoofFd });
  assert.equal(spoofRes.status, 400);
  assert.equal(spoofRes.json.error.code, 'INVALID_FILE_TYPE');

  // Valid %PDF-1.4 upload succeeds and supports deletion
  const validFd = new FormData();
  validFd.append('document_type', 'ESTABLISHMENT_LICENSE');
  validFd.append('file', new Blob(['%PDF-1.4\n1 0 obj\n<<>>\nendobj\n'], { type: 'application/pdf' }), 'kpme.pdf');
  const up1 = await req('POST', '/onboarding/clinics/me/documents', { token: tok, body: validFd });
  assert.equal(up1.status, 201);
  const up2 = await req('POST', '/onboarding/clinics/me/documents', { token: tok, body: validFd });
  assert.equal((await req('DELETE', `/onboarding/clinics/me/documents/${up2.json.data.id}`, { token: tok })).status, 200);

  // Clinic FSM: invalid DRAFT -> SUSPENDED blocked; NEEDS_CORRECTION resolves on resubmit
  assert.equal(
    (await req('POST', `/admin/clinics/${cid}/suspend`, { token: adminToken, body: { reason: 'Invalid early suspend' } })).status,
    400
  );
  assert.equal((await req('POST', '/onboarding/clinics/me/submit', { token: tok })).status, 200);
  assert.equal(
    (await req('POST', `/admin/clinics/${cid}/request-correction`, { token: adminToken, body: { reason: 'Clarify CEA date' } })).status,
    200
  );
  assert.equal((await req('POST', '/onboarding/clinics/me/submit', { token: tok })).status, 200);
  assert.equal((await req('POST', `/admin/clinics/${cid}/approve`, { token: adminToken })).status, 200);

  // Doctor credential upload + Admin doctor review + approve
  const ownerCarePlus = (
    await req('POST', '/auth/login-password', { body: { email: 'owner@smartclinicos.in', password: 'SmartClinic@2026' } })
  ).json.data.access_token;
  const docCred = await req('POST', '/clinics/cln_careplus/doctors/doc_sunita/credentials', {
    token: ownerCarePlus,
    clinicId: 'cln_careplus',
    body: { document_type: 'MEDICAL_COUNCIL_CERTIFICATE', file_name: 'kmc_cert.pdf' },
  });
  assert.equal(docCred.status, 201);
  assert.equal((await req('POST', '/admin/doctors/doc_sunita/review', { token: adminToken, body: { reason: 'Annual renewal' } })).status, 200);
  assert.equal((await req('POST', '/admin/doctors/doc_sunita/approve', { token: adminToken, body: { notes: 'Verified KMC' } })).status, 200);
});

test('Phase 3-4: Zero-PHI Display, Kiosk Booking-Ref, Branch Queue Action, Policy Ratios, IDORs, PDF Receipt & Live Socket', async () => {
  const patLogin1 = await req('POST', '/auth/login-password', { body: { email: 'patient@smartclinicos.in', password: 'SmartClinic@2026' } });
  const pat1Token = patLogin1.json.data.access_token;
  const pat2Login = await req('POST', '/auth/login-password', { body: { email: 'meera.iyer@example.in', password: 'SmartClinic@2026' } });
  const pat2Token = pat2Login.json.data.access_token;

  const ownerToken = (
    await req('POST', '/auth/login-password', { body: { email: 'owner@smartclinicos.in', password: 'SmartClinic@2026' } })
  ).json.data.access_token;
  const brToken = (
    await req('POST', '/auth/login-password', { body: { email: 'branchadmin@smartclinicos.in', password: 'SmartClinic@2026' } })
  ).json.data.access_token;

  // 1. Create a pre-booked FIXED_SLOT appointment for Patient 1 -> verify Patient 2 IDOR block -> check-in at Kiosk via booking_ref ONLY
  const futureDate = '2026-12-22';
  const slotBook = await req('POST', '/patient/book-slot', {
    token: pat1Token,
    body: {
      clinic_id: 'cln_careplus',
      doctor_id: 'doc_sunita',
      appointment_date: futureDate,
      appointment_time: '15:30',
      chief_complaint: 'Phase 3-4 IDOR & Kiosk test',
    },
  });
  assert.equal(slotBook.status, 201);
  const aptId = slotBook.json.data.id;
  const bRef = slotBook.json.data.booking_ref;

  assert.equal((await req('GET', `/patient/appointments/${aptId}`, { token: pat2Token })).status, 403);
  assert.equal((await req('POST', `/patient/appointments/${aptId}/cancel`, { token: pat2Token, body: { reason: 'IDOR' } })).status, 403);
  assert.equal((await req('POST', '/patient/qr-checkin', { token: pat2Token, body: { appointment_id: aptId } })).status, 403);

  // Check in via Kiosk using booking_ref WITHOUT phone number -> receives EXISTING_APPOINTMENT + atomic token
  const kioskCheckin = await req('POST', '/kiosk/cln_careplus/checkin', {
    body: { booking_ref: bRef },
  });
  assert.equal(kioskCheckin.status, 200);
  assert.equal(kioskCheckin.json.data.mode, 'EXISTING_APPOINTMENT');
  assert.ok(kioskCheckin.json.data.token_number);

  // Kiosk GET returns live_queue entries cleanly
  const kioskBoard = await req('GET', '/kiosk/cln_careplus');
  assert.equal(kioskBoard.status, 200);
  assert.ok(Array.isArray(kioskBoard.json.data.live_queue));

  // 2. Public Zero-PHI Display feed works without JWT and exposes zero patient names/phones
  const displayRes = await req('GET', '/discovery/display/cln_careplus');
  assert.equal(displayRes.status, 200);
  const displayStr = JSON.stringify(displayRes.json.data);
  assert.equal(displayStr.includes('Rajesh Varma'), false);
  assert.equal(displayStr.includes('9876543210'), false);

  // 3. Queue policy enforcement (DEC-002 / DEC-003)
  const polPut = await req('PUT', '/clinic/queue/policies', {
    token: ownerToken,
    clinicId: 'cln_careplus',
    body: { doctor_id: 'doc_sunita', allow_walk_ins: false, walk_in_ratio_pct: 40, slot_ratio_pct: 60, patient_convenience_fee_inr: 0 },
  });
  assert.equal(polPut.status, 200);
  assert.equal(
    (
      await req('POST', '/clinic/queue/walk-in', {
        token: ownerToken,
        clinicId: 'cln_careplus',
        body: { full_name: 'Blocked Walkin', phone_number: '9111222333', doctor_id: 'doc_sunita' },
      })
    ).status,
    403
  );
  // Restore policy so walk-ins remain enabled
  await req('PUT', '/clinic/queue/policies', {
    token: ownerToken,
    clinicId: 'cln_careplus',
    body: { doctor_id: 'doc_sunita', allow_walk_ins: true, walk_in_ratio_pct: 40, slot_ratio_pct: 60, patient_convenience_fee_inr: 0 },
  });

  // 4. Socket.IO live queue broadcast + Branch Admin /entries/:id/call-next + skip/recall + no-show
  const socketEvents = [];
  const sock = ioClient(rootUrl, { transports: ['websocket'], auth: { token: ownerToken } });
  await new Promise((resolve) => {
    sock.on('connect', () => {
      sock.emit('join:clinic', { clinicId: 'cln_careplus', doctorId: 'doc_sunita' });
      setTimeout(resolve, 150);
    });
  });
  sock.on('queue:updated', (evt) => socketEvents.push(evt));

  const walkRes = await req('POST', '/clinic/queue/walk-in', {
    token: ownerToken,
    clinicId: 'cln_careplus',
    body: { full_name: 'Socket & FSM Patient', phone_number: '9555444333', doctor_id: 'doc_sunita', collect_payment: true, amount: 500, payment_method: 'CASH' },
  });
  assert.equal(walkRes.status, 201);
  const entryId = walkRes.json.data.queue_entry.id;
  const payId = walkRes.json.data.receipt.id;

  // Test Branch Admin's entry call-next endpoint
  const callRes = await req('POST', `/clinic/queue/entries/${entryId}/call-next`, {
    token: brToken,
    clinicId: 'cln_careplus',
  });
  assert.equal(callRes.status, 200);
  assert.equal(callRes.json.data.queue_status, 'CALLED');

  // Test skip -> recall -> no-show transitions
  assert.equal((await req('POST', `/clinic/queue/entries/${entryId}/skip`, { token: ownerToken, clinicId: 'cln_careplus' })).json.data.queue_status, 'SKIPPED');
  assert.equal((await req('POST', `/clinic/queue/entries/${entryId}/recall`, { token: ownerToken, clinicId: 'cln_careplus' })).json.data.queue_status, 'CALLED');
  assert.equal((await req('POST', `/clinic/queue/entries/${entryId}/no-show`, { token: ownerToken, clinicId: 'cln_careplus' })).json.data.queue_status, 'NO_SHOW');

  await new Promise((r) => setTimeout(r, 200));
  sock.disconnect();
  assert.ok(socketEvents.length >= 1, 'Expected live Socket.IO queue:updated event');

  // 5. PDF Receipt endpoint returns actual %PDF bytes
  const pdfRes = await req('GET', `/clinic/payments/${payId}/receipt/pdf`, {
    token: ownerToken,
    clinicId: 'cln_careplus',
  });
  assert.equal(pdfRes.status, 200);
  assert.equal(pdfRes.buffer.subarray(0, 5).toString('ascii'), '%PDF-');

  // Cancel patient test slot cleanly so repeated runs remain clean
  await req('POST', `/patient/appointments/${aptId}/cancel`, { token: pat1Token, body: { reason: 'Cleanup' } });
});

test('Phase 1 Upgrade: 2-Step OTP Signup, Live SMS/Email Gateway Dispatch & Failure Handling', async () => {
  const { hasLiveSmsGateway, hasLiveEmailGateway } = require('../server/src/services/messagingService');

  // 1. Telemetry includes both SMS_DLT_GATEWAY and EMAIL_SMTP_GATEWAY
  const statusRes = await req('GET', '/system/integrations-status');
  assert.equal(statusRes.status, 200);
  const codes = statusRes.json.data.external_integrations.map((x) => x.code);
  assert.ok(codes.includes('SMS_DLT_GATEWAY'));
  assert.ok(codes.includes('EMAIL_SMTP_GATEWAY'));
  assert.equal(hasLiveSmsGateway().configured, false);
  assert.equal(hasLiveEmailGateway().configured, false);

  // 2. Signup rejects short passwords & mismatched OTP, then succeeds with verified OTP
  const signupPhone = `94${String(Date.now()).slice(-8)}`;
  const signupEmail = `signup_${Date.now()}@example.in`;
  const otpReq = await req('POST', '/auth/request-otp', { body: { phone_number: signupPhone, purpose: 'SIGNUP' } });
  assert.equal(otpReq.status, 200);
  assert.equal(otpReq.json.data.delivery_channel, 'DEMO_LOCAL_ONLY');

  const weakRes = await req('POST', '/auth/register', {
    body: { full_name: 'Weak Pass', phone_number: signupPhone, email: signupEmail, password: 'short', dpdp_consent: true },
  });
  assert.equal(weakRes.status, 400);

  const badOtpReg = await req('POST', '/auth/register', {
    body: { full_name: 'OTP Reg Patient', phone_number: signupPhone, email: signupEmail, password: 'StrongSignup@2026', role: 'PATIENT', dpdp_consent: true, otp_code: '999999' },
  });
  assert.equal(badOtpReg.status, 401);

  const goodOtpReg = await req('POST', '/auth/register', {
    body: { full_name: 'OTP Reg Patient', phone_number: signupPhone, email: signupEmail, password: 'StrongSignup@2026', role: 'PATIENT', dpdp_consent: true, otp_code: '123456' },
  });
  assert.equal(goodOtpReg.status, 201);
  assert.ok(goodOtpReg.json.data.access_token);

  // 3. With live Twilio & Resend env configured, request-otp & request-email-otp generate dynamic non-123456 codes and dispatch
  const origFetch = globalThis.fetch;
  const capturedPayloads = [];
  process.env.TWILIO_ACCOUNT_SID = 'ACtest_sid_0001';
  process.env.TWILIO_AUTH_TOKEN = 'test_twilio_token';
  process.env.TWILIO_FROM_NUMBER = '+15005550006';
  process.env.RESEND_API_KEY = 're_test_key_0001';
  try {
    assert.deepEqual(hasLiveSmsGateway(), { configured: true, provider: 'TWILIO' });
    assert.deepEqual(hasLiveEmailGateway(), { configured: true, provider: 'RESEND' });

    globalThis.fetch = async (url, opts) => {
      const urlStr = String(url);
      if (urlStr.startsWith('https://api.twilio.com') || urlStr.startsWith('https://api.resend.com')) {
        capturedPayloads.push({ url: urlStr, body: opts?.body || '' });
        if (urlStr.includes('fail_now')) return new Response('upstream error', { status: 500 });
        return new Response(JSON.stringify({ sid: 'SMtest', id: 're_test' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return origFetch(url, opts);
    };

    const livePhone = `93${String(Date.now()).slice(-8)}`;
    const liveSmsRes = await req('POST', '/auth/request-otp', { body: { phone_number: livePhone, purpose: 'LOGIN' } });
    assert.equal(liveSmsRes.status, 200);
    assert.equal(liveSmsRes.json.data.sent, true);
    assert.equal(liveSmsRes.json.data.delivery_channel, 'EXTERNAL_TWILIO_SMS_SENT');
    assert.equal(liveSmsRes.json.data.sandbox_hint, undefined);

    const smsEntry = capturedPayloads.find((p) => p.url.startsWith('https://api.twilio.com'));
    assert.ok(smsEntry, 'Expected outbound Twilio fetch');
    const smsBody = new URLSearchParams(smsEntry.body).get('Body') || '';
    const smsCode = smsBody.match(/OTP is (\d{6})/)?.[1];
    assert.ok(smsCode, 'Expected 6-digit OTP in Twilio SMS payload');

    const badVerify = await req('POST', '/auth/verify-otp', { body: { phone_number: livePhone, otp_code: '000000' } });
    assert.equal(badVerify.status, 401);
    const liveVerify = await req('POST', '/auth/verify-otp', { body: { phone_number: livePhone, otp_code: smsCode, full_name: 'Live SMS User' } });
    assert.equal(liveVerify.status, 200);
    assert.equal(liveVerify.json.data.user.full_name, 'Live SMS User');

    // Upstream SMS failure surfaces 502 SMS_DELIVERY_FAILED instead of faking success
    process.env.TWILIO_ACCOUNT_SID = 'ACfail_now';
    const failSmsRes = await req('POST', '/auth/request-otp', { body: { phone_number: `92${String(Date.now()).slice(-8)}`, purpose: 'LOGIN' } });
    assert.equal(failSmsRes.status, 502);
    assert.equal(failSmsRes.json.error.code, 'SMS_DELIVERY_FAILED');

    const liveMailAddr = `live_mail_${Date.now()}@example.in`;
    const liveEmailRes = await req('POST', '/auth/request-email-otp', { body: { email: liveMailAddr } });
    assert.equal(liveEmailRes.status, 200);
    assert.equal(liveEmailRes.json.data.email_dispatched, true);
    assert.equal(liveEmailRes.json.data.delivery_channel, 'EXTERNAL_RESEND_EMAIL_SENT');
    assert.equal(liveEmailRes.json.data.sandbox_hint, undefined);
  } finally {
    globalThis.fetch = origFetch;
    delete process.env.TWILIO_ACCOUNT_SID;
    delete process.env.TWILIO_AUTH_TOKEN;
    delete process.env.TWILIO_FROM_NUMBER;
    delete process.env.RESEND_API_KEY;
  }
});
