import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { io as ioClient } from 'socket.io-client';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const require = createRequire(import.meta.url);

const SEC_DB_PATH = path.join(ROOT, 'server/data/security_test.db');
process.env.DB_PATH = SEC_DB_PATH;
delete process.env.DISABLE_RATE_LIMIT; // Enforce real rate limiting!
if (!process.env.DATABASE_URL && fs.existsSync(SEC_DB_PATH)) fs.unlinkSync(SEC_DB_PATH);

const { createServer } = require('../server/src/server');
const { runAllMigrations } = require('../server/src/db/migrate');

let rootUrl = '';
let baseUrl = '';
let serverHandle = null;
let shutdownFn = null;

async function req(method, endpoint, { token, clinicId, body, rawHeaders = {} } = {}) {
  const headers = { ...(body instanceof FormData ? {} : { 'Content-Type': 'application/json' }), ...rawHeaders };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (clinicId) headers['X-Clinic-ID'] = clinicId;
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method,
    headers,
    ...(body ? { body: body instanceof FormData ? body : JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json };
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
  if (!process.env.DATABASE_URL && fs.existsSync(SEC_DB_PATH)) {
    try { fs.unlinkSync(SEC_DB_PATH); } catch {}
  }
});

test('Security Suite: AuthN, RBAC, Cross-Tenant, SQLi, Malware, HMAC Webhook, WebSockets, Prod Isolation & Rate Limit', async () => {
  // 1. Unauthenticated PHI guard & Integrations status truth
  assert.equal((await req('GET', '/patient/prescriptions')).status, 401);
  assert.equal((await req('GET', '/clinic/patients', { clinicId: 'cln_careplus' })).status, 401);

  const intStatus = await req('GET', '/system/integrations-status');
  assert.equal(intStatus.status, 200);
  assert.equal(intStatus.json.data.external_integrations.find((x) => x.code === 'AADHAAR_ESIGN_DSC').mode, 'SHA256_TAMPER_DIGEST_ONLY');

  // Verify SQLite migration table populated
  const mig = await runAllMigrations();
  const activeMig = process.env.DATABASE_URL ? mig.postgresql : mig.sqlite;
  assert.ok(activeMig.applied_versions.includes('001_full_postgres_schema'));
  assert.ok(activeMig.applied_versions.includes('002_row_level_security_and_roles'));

  // 2. Forged JWT rejected
  assert.equal((await req('GET', '/patient/prescriptions', { token: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c3JfcGF0aWVudCJ9.invalid' })).status, 401);

  // Login Patient & Doctor
  const patLogin = await req('POST', '/auth/login-password', { body: { identifier: 'patient@smartclinicos.in', password: 'SmartClinic@2026' } });
  const patToken = patLogin.json.data.access_token;
  const docLogin = await req('POST', '/auth/login-password', { body: { identifier: 'doctor@smartclinicos.in', password: 'SmartClinic@2026' } });
  const docToken = docLogin.json.data.access_token;

  // 3. Cross-tenant header spoofing blocked
  assert.equal((await req('GET', '/clinic/patients', { token: docToken, clinicId: 'cln_medifirst' })).status, 403);

  // 4. Privilege escalation blocked across all new/admin roles
  assert.equal((await req('GET', '/admin/clinics', { token: patToken })).status, 403);
  assert.equal((await req('GET', '/finance/overview', { token: patToken })).status, 403);
  assert.equal((await req('GET', '/support-admin/tickets', { token: docToken })).status, 403);

  // 5. SQL Injection parameterization test on public search
  const sqli = await req('GET', `/discovery/doctors?search=${encodeURIComponent("' OR '1'='1' --")}`);
  assert.equal(sqli.status, 200);
  assert.ok(Array.isArray(sqli.json.data));

  // 6. EICAR Malware / Evil extension upload blocked on patient documents
  const fd = new FormData();
  fd.append('title', 'Lab Report');
  fd.append('document_type', 'LAB_REPORT');
  fd.append('file', new Blob(['X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'], { type: 'application/pdf' }), 'report.pdf');
  assert.equal((await req('POST', '/patient/documents', { token: patToken, body: fd })).status, 400);

  // 7. Forged Razorpay Webhook HMAC rejected
  const badWebhook = await req('POST', '/webhooks/razorpay', {
    rawHeaders: { 'x-razorpay-signature': 'deadbeef_invalid_sig' },
    body: { event: 'payment.captured', payload: {} },
  });
  assert.ok(badWebhook.status === 400 || badWebhook.status === 401);

  // 8. Refresh Token Replay Rejection
  const r1 = await req('POST', '/auth/refresh', { body: { refresh_token: patLogin.json.data.refresh_token } });
  assert.equal(r1.status, 200);
  const r2 = await req('POST', '/auth/refresh', { body: { refresh_token: patLogin.json.data.refresh_token } });
  assert.equal(r2.status, 401);
  assert.equal(r2.json.error.code, 'REFRESH_REUSE_DETECTED');

  // 9. WebSocket Authorization Tests (Socket.IO)
  // 9a. Anonymous connection rejected without token or display_kiosk mode
  const anonErr = await new Promise((resolve) => {
    const s = ioClient(rootUrl, { transports: ['websocket'], reconnection: false });
    s.on('connect_error', (err) => { s.close(); resolve(err.message); });
    s.on('connect', () => { s.close(); resolve('CONNECTED_UNEXPECTEDLY'); });
  });
  assert.equal(anonErr, 'UNAUTHORIZED_SOCKET');

  // 9b. Display kiosk connects for join:display ONLY and is blocked from join:clinic
  const kioskWsErr = await new Promise((resolve) => {
    const s = ioClient(rootUrl, { transports: ['websocket'], auth: { mode: 'display_kiosk' }, reconnection: false });
    s.on('connect', () => {
      s.emit('join:display', { clinicId: 'cln_careplus' });
      s.emit('join:clinic', { clinicId: 'cln_careplus' });
    });
    s.on('ws:error', (e) => { s.close(); resolve(e.code); });
  });
  assert.equal(kioskWsErr, 'UNAUTHORIZED');

  // 9c. Authenticated CarePlus Doctor blocked from joining MediFirst clinic room
  const wrongWsRoom = await new Promise((resolve) => {
    const s = ioClient(rootUrl, { transports: ['websocket'], auth: { token: docToken }, reconnection: false });
    s.on('connect', () => s.emit('join:clinic', { clinicId: 'cln_medifirst' }));
    s.on('ws:error', (e) => { s.close(); resolve(e.code); });
  });
  assert.equal(wrongWsRoom, 'FORBIDDEN_ROOM');

  // 9d. Unauthorized Patient blocked from joining Doctor's unknown teleconsult signaling room
  const badTeleRoom = await new Promise((resolve) => {
    const s = ioClient(rootUrl, { transports: ['websocket'], auth: { token: patToken }, reconnection: false });
    s.on('connect', () => s.emit('teleconsult:join', { roomCode: 'TELE-NONEXISTENT' }));
    s.on('ws:error', (e) => { s.close(); resolve(e.code); });
  });
  assert.equal(badTeleRoom, 'FORBIDDEN_ROOM');

  // 10. Strict Production Config Check: fails fast if NODE_ENV=production without real secrets
  let prodBootThrew = false;
  try {
    execFileSync(process.execPath, ['-e', "require('./server/src/config/env')"], {
      cwd: ROOT,
      env: { ...process.env, NODE_ENV: 'production', DEMO_MODE: 'false', JWT_SECRET: 'weak', JWT_REFRESH_SECRET: 'weak' },
      stdio: 'pipe',
    });
  } catch (err) {
    prodBootThrew = err.stderr.toString().includes('STRICT PROD CONFIG ERROR');
  }
  assert.equal(prodBootThrew, true, 'Expected strict production boot check to reject missing/weak secrets');

  // 11. Auth Endpoint Rate Limiter (burst > 60/min hits 429)
  let hit429 = false;
  for (let i = 0; i < 65; i++) {
    const res = await req('POST', '/auth/forgot-password', { body: { identifier: 'nobody@smartclinicos.in' } });
    if (res.status === 429) {
      hit429 = true;
      break;
    }
  }
  assert.equal(hit429, true, 'Expected 429 rate limit on /auth burst > 60/min');
});
