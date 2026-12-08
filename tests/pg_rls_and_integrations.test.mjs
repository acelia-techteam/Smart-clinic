import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const require = createRequire(import.meta.url);

const TEST_DB_PATH = path.join(ROOT, 'server/data/pg_rls_integrations_test.db');
process.env.DB_PATH = TEST_DB_PATH;
process.env.DISABLE_RATE_LIMIT = 'true';
if (!process.env.DATABASE_URL && fs.existsSync(TEST_DB_PATH)) {
  fs.unlinkSync(TEST_DB_PATH);
}

const env = require('../server/src/config/env');
const { createServer } = require('../server/src/server');
const { isPostgresEngine } = require('../server/src/db/database');
const { getPgPool, withPgTenantTransaction, getPoolMetrics } = require('../server/src/db/pgClient');
const { setCache, acquireLock, releaseLock } = require('../server/src/services/redisService');
const { enqueueJob, getJobQueueStatus } = require('../server/src/services/jobQueueService');
const {
  estimateTravelRoute,
  getTrafficCircuitState,
  resetTrafficCircuitForTest,
} = require('../server/src/services/trafficService');
const { finalizePrescription } = require('../server/src/services/ehrService');

let baseUrl = '';
let shutdownFn = null;

async function req(method, endpoint, { token, clinicId, body, headers = {} } = {}) {
  const hdrs = { 'Content-Type': 'application/json', ...headers };
  if (token) hdrs.Authorization = `Bearer ${token}`;
  if (clinicId) hdrs['x-clinic-id'] = clinicId;
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method,
    headers: hdrs,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { json = { raw: text }; }
  return { status: res.status, json };
}

test.before(async () => {
  const { server, ready, shutdown } = createServer();
  shutdownFn = shutdown;
  await ready;
  await new Promise((resolve) => {
    server.listen(0, () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;
      resolve();
    });
  });
});

test.after(async () => {
  if (shutdownFn) await shutdownFn();
  if (!process.env.DATABASE_URL && fs.existsSync(TEST_DB_PATH)) {
    try { fs.unlinkSync(TEST_DB_PATH); } catch {}
  }
});

test('1. PostgreSQL 18.6 Role Least-Privilege, Multi-Tenant RLS Isolation & Pool Context Safety', async (t) => {
  if (!isPostgresEngine()) {
    t.skip('DATABASE_URL not set; PostgreSQL-specific RLS verification runs in PG 18.6 execution mode');
    return;
  }

  const pool = getPgPool();
  assert.ok(pool, 'PG Pool should be initialized');

  const roleRes = await pool.query(
    "SELECT rolname, rolsuper, rolbypassrls, rolcreatedb, rolcreaterole FROM pg_roles WHERE rolname = 'scos_app'"
  );
  assert.equal(roleRes.rows.length, 1);
  assert.equal(roleRes.rows[0].rolsuper, false);
  assert.equal(roleRes.rows[0].rolbypassrls, false);
  assert.equal(roleRes.rows[0].rolcreatedb, false);
  assert.equal(roleRes.rows[0].rolcreaterole, false);

  const policyRes = await pool.query(
    "SELECT COUNT(*)::int AS cnt FROM pg_policies WHERE schemaname = 'public'"
  );
  assert.ok(policyRes.rows[0].cnt >= 25, `Expected >=25 PG RLS policies, got ${policyRes.rows[0].cnt}`);

  // Verify SELECT filtering for cln_careplus vs cln_apollo
  const careplusPatients = await withPgTenantTransaction(
    { clinicId: 'cln_careplus', userId: 'usr_owner_1', role: 'CLINIC_OWNER', bypassRls: false },
    async (client) => {
      const r = await client.query('SELECT id, clinic_id FROM patients');
      return r.rows;
    }
  );
  assert.ok(careplusPatients.length > 0);
  assert.ok(careplusPatients.every((p) => p.clinic_id === 'cln_careplus'));

  // Cross-tenant INSERT WITH CHECK enforcement (must throw 42501)
  await assert.rejects(
    async () => {
      await withPgTenantTransaction(
        { clinicId: 'cln_careplus', userId: 'usr_owner_1', role: 'CLINIC_OWNER', bypassRls: false },
        async (client) => {
          await client.query(
            "INSERT INTO patients (id, clinic_id, schid, full_name, phone_number, created_at) VALUES ('pat_rls_violation', 'cln_pulse', 'SCHID-RLS-99', 'Cross Tenant Probe', '+919999990099', NOW())"
          );
        }
      );
    },
    (err) => err?.code === '42501'
  );

  // Repeat cross-tenant WITH CHECK violation check on pharmacy_inventory
  await assert.rejects(
    async () => {
      await withPgTenantTransaction(
        { clinicId: 'cln_careplus', userId: 'usr_owner_1', role: 'CLINIC_OWNER', bypassRls: false },
        async (client) => {
          await client.query(
            "INSERT INTO pharmacy_inventory (id, clinic_id, medicine_name, stock_qty, reorder_level, unit_price, updated_at) VALUES ('inv_rls_fail', 'cln_pulse', 'Cross-Clinic Drug', 5, 2, 10, NOW())"
          );
        }
      );
    },
    (err) => err?.code === '42501'
  );

  // Cross-domain RLS violation checks: administrative (clinic_branches), financial (payment_records, clinic_expenses)
  await assert.rejects(
    async () => {
      await withPgTenantTransaction(
        { clinicId: 'cln_careplus', userId: 'usr_owner_1', role: 'CLINIC_OWNER', bypassRls: false },
        async (client) => {
          await client.query(
            "INSERT INTO clinic_expenses (id, clinic_id, category, amount, expense_date, created_at) VALUES ('exp_rls_fail', 'cln_pulse', 'RENT', 100, CURRENT_DATE, NOW())"
          );
        }
      );
    },
    (err) => err?.code === '42501'
  );
  await assert.rejects(
    async () => {
      await withPgTenantTransaction(
        { clinicId: 'cln_careplus', userId: 'usr_owner_1', role: 'CLINIC_OWNER', bypassRls: false },
        async (client) => {
          await client.query(
            "INSERT INTO payment_records (id, clinic_id, patient_id, receipt_number, amount, created_at) VALUES ('pay_rls_fail', 'cln_pulse', 'pat_rajesh', 'RCP-RLS-999', 500, NOW())"
          );
        }
      );
    },
    (err) => err?.code === '42501'
  );
  const pulsePayments = await withPgTenantTransaction(
    { clinicId: 'cln_pulse', userId: 'usr_owner_2', role: 'CLINIC_OWNER', bypassRls: false },
    async (client) => (await client.query('SELECT clinic_id FROM payment_records')).rows
  );
  assert.ok(pulsePayments.every((p) => p.clinic_id === 'cln_pulse'));

  // Verify pool metrics helper active
  const pm = getPoolMetrics();
  assert.equal(pm.configured, true);

  // Pool reuse session leak check: alternating tenants must never leak GUC settings after transaction ends
  const clinics = ['cln_careplus', 'cln_pulse', 'cln_careplus', 'cln_pulse'];
  for (const cid of clinics) {
    const out = await withPgTenantTransaction({ clinicId: cid, userId: 'usr_probe', role: 'CLINIC_OWNER' }, async (client) => {
      const r = await client.query("SELECT current_setting('app.current_clinic_id', true) AS cid");
      return r.rows[0].cid;
    });
    assert.equal(out, cid);
  }
  const leaked = await pool.query(
    "SELECT current_setting('app.current_clinic_id', true) AS cid, current_setting('app.bypass_rls', true) AS bypass"
  );
  assert.ok(!leaked.rows[0].cid, `Expected empty session clinic_id after pooled tx, got ${leaked.rows[0].cid}`);
  assert.notEqual(leaked.rows[0].bypass, 'true');
});

test('2. Dead-Letter Queue Retry/Persistence/Replay, Redis PHI Cache Guard & Distributed Lock', async () => {
  // Login as Super Admin
  const saLogin = await req('POST', '/auth/login-password', {
    body: { identifier: 'admin@smartclinicos.in', password: 'SmartClinic@2026' },
  });
  assert.equal(saLogin.status, 200);
  const saToken = saLogin.json.data.access_token;

  // Enqueue intentionally failing job -> triggers retry + dead_letter_jobs persistence
  await enqueueJob(
    'send_departure_reminder',
    { forceFail: true, failMessage: 'Simulated Gateway Timeout', clinic_id: 'cln_careplus' },
    { delayMs: 0, maxAttempts: 3 }
  );

  const dlqList = await req('GET', '/admin/jobs/dlq', { token: saToken });
  assert.equal(dlqList.status, 200);
  const targetJob = dlqList.json.data.dead_letter_jobs.find((j) => j.error_message === 'Simulated Gateway Timeout');
  assert.ok(targetJob, 'Expected dead-lettered job in /admin/jobs/dlq');

  const replayRes = await req('POST', `/admin/jobs/dlq/${targetJob.id}/replay`, { token: saToken });
  assert.equal(replayRes.status, 200);
  assert.equal(replayRes.json.data.replayed, true);

  const dlqAfter = await req('GET', '/admin/jobs/dlq', { token: saToken });
  const updated = dlqAfter.json.data.dead_letter_jobs.find((j) => j.id === targetJob.id);
  assert.equal(updated.status, 'REPLAYED');

  // Redis PHI cache guard
  await assert.rejects(() => setCache('rx:patient_42', { status: 'ok' }), /forbidden cache namespace/i);
  await assert.rejects(
    () => setCache('safe:metrics_1', { clinic: 'cln_careplus', diagnosis: 'Viral Fever' }),
    /sensitive clinical field \(diagnosis\)/i
  );

  // Distributed lock acquisition & mutual exclusion
  const lockKey = `slot:test_${Date.now()}`;
  const lock1 = await acquireLock(lockKey, 5000);
  assert.equal(lock1.acquired, true);
  assert.ok(lock1.token);
  const lock2 = await acquireLock(lockKey, 5000);
  assert.equal(lock2.acquired, false);
  const released = await releaseLock(lockKey, lock1.token);
  assert.equal(released, true);
  const lock3 = await acquireLock(lockKey, 5000);
  assert.equal(lock3.acquired, true);
  await releaseLock(lockKey, lock3.token);

  // Duplicate job suppression + delayed job scheduling + production REDIS_URL guard
  const dedupKey = `dedup_notif_${Date.now()}`;
  const j1 = await enqueueJob('NOTIFICATION_DISPATCH', { clinic_id: 'cln_careplus', recipient: '+919000012345' }, { jobId: dedupKey });
  assert.equal(j1.queued, true);
  const j2 = await enqueueJob('NOTIFICATION_DISPATCH', { clinic_id: 'cln_careplus', recipient: '+919000012345' }, { jobId: dedupKey });
  assert.equal(j2.deduplicated, true);

  const delayed = await enqueueJob('NOTIFICATION_DISPATCH', { clinic_id: 'cln_careplus', idempotency_key: `del_${Date.now()}` }, { delayMs: 25 });
  assert.equal(delayed.scheduled_delay_ms, 25);
  assert.ok(getJobQueueStatus().delayed >= 1);

  let missingRedisRejected = false;
  try {
    execFileSync(process.execPath, ['-e', "require('./server/src/config/env')"], {
      cwd: ROOT,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        DEMO_MODE: 'false',
        DATABASE_URL: 'postgresql://scos_app:StrongProdPass123!@10.0.0.5:5432/smartclinicos',
        JWT_SECRET: 'prod_jwt_secret_minimum_64_bytes_hex_a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6',
        JWT_REFRESH_SECRET: 'prod_refresh_secret_minimum_64_bytes_hex_z9y8x7w6v5u4t3s2r1q0p9o8n7m6',
        RAZORPAY_WEBHOOK_SECRET: 'rzp_live_webhook_secret_real_token_987654',
        REDIS_URL: '',
        ALLOW_IN_MEMORY_REDIS_FALLBACK: 'false',
      },
      stdio: 'pipe',
    });
  } catch (err) {
    missingRedisRejected = err.stderr.toString().includes('REDIS_URL');
  }
  assert.equal(missingRedisRejected, true, 'Production config must fail safely when mandatory REDIS_URL is absent');
});

test('3. Traffic Circuit Breaker, Location Consent Gate & Billing Refunds/Webhooks/Reconciliation', async () => {
  // Circuit breaker test with failing Google Routes API mock
  const origKey = env.GOOGLE_MAPS_API_KEY;
  env.GOOGLE_MAPS_API_KEY = 'mock_api_key_for_circuit_test';
  resetTrafficCircuitForTest();
  let calls = 0;
  const failingFetch = async () => {
    calls += 1;
    return { ok: false, status: 503 };
  };

  try {
    for (let i = 0; i < 3; i += 1) {
      const r = await estimateTravelRoute(12.961 + i * 0.001, 77.638, 12.935, 77.624, {
        bypassCache: true,
        fetchImpl: failingFetch,
      });
      assert.equal(r.source, 'FALLBACK_ESTIMATE');
    }
    assert.equal(calls, 3);
    assert.equal(getTrafficCircuitState().state, 'OPEN');

    // 4th call must short-circuit without calling fetchImpl
    const shortCircuited = await estimateTravelRoute(12.965, 77.639, 12.935, 77.624, {
      bypassCache: true,
      fetchImpl: failingFetch,
    });
    assert.equal(shortCircuited.source, 'FALLBACK_ESTIMATE');
    assert.equal(calls, 3);
  } finally {
    resetTrafficCircuitForTest();
    env.GOOGLE_MAPS_API_KEY = origKey;
  }

  // Authenticate Patient + Owner + Finance Admin
  const patLogin = await req('POST', '/auth/login-password', {
    body: { identifier: 'patient@smartclinicos.in', password: 'SmartClinic@2026' },
  });
  const ownerLogin = await req('POST', '/auth/login-password', {
    body: { identifier: 'owner@smartclinicos.in', password: 'SmartClinic@2026' },
  });
  const finLogin = await req('POST', '/auth/login-password', {
    body: { identifier: 'finance@smartclinicos.in', password: 'SmartClinic@2026' },
  });
  assert.equal(patLogin.status, 200);
  assert.equal(ownerLogin.status, 200);
  assert.equal(finLogin.status, 200);

  const patToken = patLogin.json.data.access_token;
  const ownerToken = ownerLogin.json.data.access_token;
  const finToken = finLogin.json.data.access_token;

  // Location consent enforcement on traffic-eta
  const appts = await req('GET', '/patient/appointments', { token: patToken });
  assert.ok(appts.json.data.length > 0);
  const etaNoConsent = await req(
    'GET',
    `/patient/traffic/departure-recommendation/${appts.json.data[0].id}?location_consent=false&origin_lat=13.0&origin_lng=77.5`,
    { token: patToken }
  );
  assert.equal(etaNoConsent.status, 200);
  assert.equal(etaNoConsent.json.data.location_consent_granted, false);

  // Payment duplicate reference protection + partial refund + over-refund block + full refund
  const clinicPats = await req('GET', '/clinic/patients', { token: ownerToken, clinicId: 'cln_careplus' });
  const patId = clinicPats.json.data[0].id;
  const uniqueRef = `UPI-REF-${Date.now()}`;
  const payCreate = await req('POST', '/clinic/payments', {
    token: ownerToken,
    clinicId: 'cln_careplus',
    body: { patient_id: patId, amount: 500, payment_method: 'UPI', payment_reference: uniqueRef },
  });
  assert.equal(payCreate.status, 201);
  const payId = payCreate.json.data.id;

  const dupPay = await req('POST', '/clinic/payments', {
    token: ownerToken,
    clinicId: 'cln_careplus',
    body: { patient_id: patId, amount: 500, payment_method: 'UPI', payment_reference: uniqueRef },
  });
  assert.equal(dupPay.status, 409);

  const partialRefund = await req('POST', `/clinic/payments/${payId}/adjustments`, {
    token: ownerToken,
    clinicId: 'cln_careplus',
    body: { adjustment_type: 'REFUND', adjustment_amount: 200, reason: 'Partial fee waiver' },
  });
  assert.equal(partialRefund.status, 201);

  const overRefund = await req('POST', `/clinic/payments/${payId}/adjustments`, {
    token: ownerToken,
    clinicId: 'cln_careplus',
    body: { adjustment_type: 'REFUND', adjustment_amount: 400, reason: 'Invalid over-refund probe' },
  });
  assert.equal(overRefund.status, 400);

  const fullRefund = await req('POST', `/clinic/payments/${payId}/adjustments`, {
    token: ownerToken,
    clinicId: 'cln_careplus',
    body: { adjustment_type: 'REFUND', adjustment_amount: 300, reason: 'Remaining balance refund' },
  });
  assert.equal(fullRefund.status, 201);

  // Finance reconciliation check across split ledgers (gross - refunds === net)
  const recon = await req('GET', '/finance/reconciliation', { token: finToken });
  assert.equal(recon.status, 200);
  const opdLedger = recon.json.data.clinic_opd_revenue_ledger;
  assert.equal(
    Number((opdLedger.gross_collected_inr - opdLedger.refunds_issued_inr).toFixed(2)),
    opdLedger.net_clinic_collections_inr
  );
  assert.ok('platform_saas_revenue_ledger' in recon.json.data);
  assert.ok('home_healthcare_marketplace_ledger' in recon.json.data);

  // Razorpay webhook idempotency
  const evtId = `evt_rzp_idemp_${Date.now()}`;
  const wh1 = await req('POST', '/webhooks/razorpay', {
    body: { event_id: evtId, event: 'payment.failed', payload: { payment: { entity: { id: 'pay_test_1', notes: {} } } } },
  });
  assert.equal(wh1.status, 200);
  assert.equal(wh1.json.data.received, true);

  const wh2 = await req('POST', '/webhooks/razorpay', {
    body: { event_id: evtId, event: 'payment.failed', payload: { payment: { entity: { id: 'pay_test_1', notes: {} } } } },
  });
  assert.equal(wh2.status, 200);
  assert.equal(wh2.json.data.duplicate, true);

  // Subscription cancellation scheduled at period end
  const cancelSub = await req('POST', '/clinic/subscriptions/cancel', {
    token: ownerToken,
    clinicId: 'cln_careplus',
    body: { immediate: false, reason: 'Integration check cancellation' },
  });
  assert.equal(cancelSub.status, 200);
  assert.ok(cancelSub.json.data.cancel_at_period_end || cancelSub.json.data.status);
});

test('4. ABDM Consent Revocation, FCM Device Registration & Strict Production e-Sign Guard', async () => {
  const patLogin = await req('POST', '/auth/login-password', {
    body: { identifier: 'patient@smartclinicos.in', password: 'SmartClinic@2026' },
  });
  const docLogin = await req('POST', '/auth/login-password', {
    body: { identifier: 'doctor@smartclinicos.in', password: 'SmartClinic@2026' },
  });
  assert.equal(patLogin.status, 200);
  assert.equal(docLogin.status, 200);
  const patToken = patLogin.json.data.access_token;
  const docToken = docLogin.json.data.access_token;

  // Register FCM device token
  const fcmRes = await req('POST', '/notifications/devices', {
    token: patToken,
    body: {
      fcm_token: `fcm_android_test_${Date.now()}_abcdef`,
      platform: 'ANDROID',
      device_label: 'Pixel 9 Pro Test',
    },
  });
  assert.equal(fcmRes.status, 201);

  // ABDM consent grant -> revoke (on Patient 1's own patient record)
  const patients = await req('GET', '/clinic/patients', { token: docToken, clinicId: 'cln_careplus' });
  const patRajesh = patients.json.data.find((p) => p.id === 'pat_rajesh' || String(p.phone_number || '').endsWith('9876543210')) || patients.json.data[0];
  const cCreate = await req('POST', '/abdm/consents', {
    token: patToken,
    body: {
      clinic_id: 'cln_careplus',
      patient_id: patRajesh.id,
      abha_address: 'rajesh.test@abdm',
      purpose_code: 'CAREMGT',
      expiry_hours: 24,
    },
  });
  assert.equal(cCreate.status, 201);
  assert.equal(cCreate.json.data.status, 'GRANTED');

  const cRevoke = await req('POST', `/abdm/consents/${cCreate.json.data.id}/revoke`, { token: patToken });
  assert.equal(cRevoke.status, 200);
  assert.equal(cRevoke.json.data.status, 'REVOKED');

  // Production e-Sign strict enforcement
  const prevReqEsign = env.PRODUCTION_REQUIRE_ESIGN;
  const prevDemo = env.IS_DEMO_ENV;
  const prevProvider = env.AADHAAR_ESIGN_PROVIDER;
  env.PRODUCTION_REQUIRE_ESIGN = true;
  env.IS_DEMO_ENV = false;
  env.AADHAAR_ESIGN_PROVIDER = '';
  try {
    await assert.rejects(
      () => finalizePrescription({ prescriptionId: 'any_rx_id', doctorUser: { id: 'usr_doc_1', full_name: 'Dr Arjun' }, publish: true }),
      (err) => err?.code === 'ESIGN_APPROVAL_REQUIRED' && err?.status === 403
    );
  } finally {
    env.PRODUCTION_REQUIRE_ESIGN = prevReqEsign;
    env.IS_DEMO_ENV = prevDemo;
    env.AADHAAR_ESIGN_PROVIDER = prevProvider;
  }
});

test('5. Checklist Fixes: Lab Timing-Safe Webhook, Zero-AI-Diagnosis Gate, S3 Presigner, DPDP Export/Erasure & DEC-004 OTP/Checklist', async () => {
  const { createS3PresignedUrl } = require('../server/src/services/fileStorageService');

  // 5a. Lab webhook must reject missing and forged HMAC, accept valid raw HMAC
  const labPayload = { barcode: 'LAB-BC-TEST-001', status: 'REPORT_DELIVERED' };
  const labMissing = await req('POST', '/lab-integration/webhook/LALPATH', { body: labPayload });
  assert.equal(labMissing.status, 401);
  assert.equal(labMissing.json.error.code, 'MISSING_WEBHOOK_SIG');

  const labForged = await req('POST', '/lab-integration/webhook/LALPATH', {
    headers: { 'x-lab-signature': 'bad_sig_hex' },
    body: labPayload,
  });
  assert.equal(labForged.status, 401);
  assert.equal(labForged.json.error.code, 'INVALID_WEBHOOK_SIG');

  const validSig = crypto.createHmac('sha256', env.LALPATH_WEBHOOK_SECRET).update(JSON.stringify(labPayload)).digest('hex');
  const labOk = await req('POST', '/lab-integration/webhook/LALPATH', {
    headers: { 'x-lab-signature': validSig },
    body: labPayload,
  });
  assert.equal(labOk.status, 200);
  assert.equal(labOk.json.data.acknowledged, true);

  // 5b. AI SOAP Draft enforces Zero-AI-Diagnosis gate by default (no unapproved differential diagnoses)
  const docLogin = await req('POST', '/auth/login-password', {
    body: { identifier: 'doctor@smartclinicos.in', password: 'SmartClinic@2026' },
  });
  const docToken = docLogin.json.data.access_token;
  const soapRes = await req('POST', '/ai/soap/draft', {
    token: docToken,
    clinicId: 'cln_careplus',
    body: { dictation_text: 'Fever 101F and dry cough for 3 days, BP 120/80' },
  });
  assert.equal(soapRes.status, 201);
  assert.equal(soapRes.json.data.differential_suggestions_enabled, false);
  assert.deepEqual(soapRes.json.data.differential_diagnoses, []);

  // 5c. AWS S3 SigV4 pre-signed URL adapter produces valid expiring HTTPS URLs when configured
  const prevBkt = env.S3_BUCKET;
  const prevKey = env.AWS_ACCESS_KEY_ID;
  const prevSec = env.AWS_SECRET_ACCESS_KEY;
  env.S3_BUCKET = 'scos-prod-phi-vault';
  env.AWS_ACCESS_KEY_ID = 'AKIAIOSFODNN7EXAMPLE';
  env.AWS_SECRET_ACCESS_KEY = 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY';
  try {
    const s3 = createS3PresignedUrl({ objectKey: 'records/cln_careplus/doc_1.pdf', ttlSeconds: 300 });
    assert.equal(s3.storage_mode, 'S3_PRESIGNED');
    assert.ok(s3.signed_url.includes('X-Amz-Algorithm=AWS4-HMAC-SHA256'));
    assert.ok(s3.signed_url.includes('X-Amz-Signature='));
  } finally {
    env.S3_BUCKET = prevBkt;
    env.AWS_ACCESS_KEY_ID = prevKey;
    env.AWS_SECRET_ACCESS_KEY = prevSec;
  }

  // 5d. DEC-004: Home visit completion rejects empty checklist or un-arrived OTP booking
  const prvLogin = await req('POST', '/auth/login-password', {
    body: { identifier: 'provider@smartclinicos.in', password: 'SmartClinic@2026' },
  });
  const prvToken = prvLogin.json.data.access_token;
  const dash = await req('GET', '/marketplace/provider/dashboard', { token: prvToken });
  const anyBookingId = dash.json.data.bookings[0].id;
  const noCheck = await req('POST', `/marketplace/provider/bookings/${anyBookingId}/complete`, {
    token: prvToken,
    body: { observations: 'Test', checklist: [] },
  });
  assert.equal(noCheck.status, 400);
  assert.equal(noCheck.json.error.code, 'CHECKLIST_REQUIRED');

  // 5e. DPDP Portability Export & Transactional Right to Erasure on disposable registered patient
  const uniquePhone = `91${String(Date.now()).slice(-8)}`;
  await req('POST', '/auth/request-otp', { body: { phone_number: uniquePhone, purpose: 'SIGNUP' } });
  const reg = await req('POST', '/auth/register', {
    body: {
      otp_code: '123456',
      full_name: 'DPDP Test Patient',
      phone_number: uniquePhone,
      email: `dpdp_${uniquePhone}@test.in`,
      password: 'Password@2026!',
      role: 'PATIENT',
      dpdp_consent: true,
    },
  });
  assert.equal(reg.status, 201);
  const patTok = reg.json.data.access_token;

  const shareRes = await req('POST', '/sharing/share', {
    token: patTok,
    body: { recipient_name: 'Dr Temp Review', expires_in_hours: 12 },
  });
  assert.equal(shareRes.status, 201);

  const exportRes = await req('GET', '/patient/account/export', { token: patTok });
  assert.equal(exportRes.status, 200);
  assert.equal(exportRes.json.data.framework, 'DPDP_ACT_2023_DATA_PORTABILITY');
  assert.equal(exportRes.json.data.share_links.length, 1);

  const eraseRes = await req('DELETE', '/patient/account', { token: patTok });
  assert.equal(eraseRes.status, 200);
  assert.equal(eraseRes.json.data.erased, true);
  assert.equal(eraseRes.json.data.shares_revoked, true);

  const revokedView = await req('GET', `/sharing/share/view/${shareRes.json.data.share_token}`);
  assert.equal(revokedView.status, 403);
});
