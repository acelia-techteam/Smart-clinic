import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const require = createRequire(import.meta.url);

const LOAD_DB_PATH = path.join(ROOT, 'server/data/load_test.db');
process.env.DB_PATH = LOAD_DB_PATH;
process.env.DISABLE_RATE_LIMIT = 'true';
if (!process.env.DATABASE_URL && fs.existsSync(LOAD_DB_PATH)) fs.unlinkSync(LOAD_DB_PATH);

const { createServer } = require('../server/src/server');

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Number(sorted[idx].toFixed(2));
}

async function runLoadAndConcurrency() {
  const { server, ready, shutdown } = createServer();
  await ready;
  let baseUrl = '';

  await new Promise((resolve) => {
    server.listen(0, () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;
      resolve();
    });
  });

  try {
    // Authenticate test actors once
    const patLogin = await fetch(`${baseUrl}/auth/login-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'patient@smartclinicos.in', password: 'SmartClinic@2026' }),
    }).then((r) => r.json());
    const patToken = patLogin.data.access_token;

    const recLogin = await fetch(`${baseUrl}/auth/login-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'receptionist@smartclinicos.in', password: 'SmartClinic@2026' }),
    }).then((r) => r.json());
    const recToken = recLogin.data.access_token;

    // 1. Mixed Concurrent API Workload: 400 requests across 20 concurrent workers
    const latencies = [];
    let errors = 0;
    const totalRequests = 400;
    const concurrency = 20;
    const endpoints = [
      { path: '/health', headers: {} },
      { path: '/discovery/clinics', headers: {} },
      { path: '/discovery/doctors', headers: {} },
      { path: '/patient/queue-ticket', headers: { Authorization: `Bearer ${patToken}` } },
      { path: '/clinic/queue/live', headers: { Authorization: `Bearer ${recToken}`, 'X-Clinic-ID': 'cln_careplus' } },
    ];

    const startWall = performance.now();
    let cursor = 0;

    async function worker() {
      while (cursor < totalRequests) {
        const idx = cursor++;
        const ep = endpoints[idx % endpoints.length];
        const t0 = performance.now();
        try {
          const res = await fetch(`${baseUrl}${ep.path}`, { headers: ep.headers });
          if (res.status >= 400) errors += 1;
          await res.text();
        } catch {
          errors += 1;
        }
        latencies.push(performance.now() - t0);
      }
    }

    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    const elapsedSec = (performance.now() - startWall) / 1000;
    latencies.sort((a, b) => a - b);

    // 2. Simultaneous Slot Booking Race Stress (20 concurrent attempts on SAME slot)
    const slotAttempts = await Promise.all(
      Array.from({ length: 20 }, () =>
        fetch(`${baseUrl}/patient/book-slot`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${patToken}` },
          body: JSON.stringify({
            clinic_id: 'cln_careplus',
            doctor_id: 'doc_sunita',
            appointment_date: '2026-12-28',
            appointment_time: '15:30',
          }),
        }).then((r) => r.status)
      )
    );
    const slotCreated = slotAttempts.filter((s) => s === 201).length;
    const slotConflicts = slotAttempts.filter((s) => s === 409).length;

    // 3. Simultaneous Walk-In Token Stress (15 concurrent check-ins -> zero duplicate tokens)
    const walkinTokens = await Promise.all(
      Array.from({ length: 15 }, (_, i) =>
        fetch(`${baseUrl}/clinic/queue/walk-in`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${recToken}`,
            'X-Clinic-ID': 'cln_careplus',
          },
          body: JSON.stringify({
            full_name: `Load Walkin ${i + 1}`,
            phone_number: `91112223${String(i).padStart(2, '0')}`,
            doctor_id: 'doc_sunita',
            chief_complaint: 'Routine check',
          }),
        })
          .then((r) => r.json())
          .then((j) => j.data?.queue_entry?.token_number)
      )
    );
    const uniqueTokens = new Set(walkinTokens.filter(Boolean));

    const summary = {
      mixed_workload: {
        total_requests: totalRequests,
        concurrency,
        elapsed_seconds: Number(elapsedSec.toFixed(2)),
        throughput_rps: Number((totalRequests / elapsedSec).toFixed(2)),
        error_count: errors,
        p50_ms: percentile(latencies, 50),
        p95_ms: percentile(latencies, 95),
        p99_ms: percentile(latencies, 99),
        max_ms: percentile(latencies, 100),
      },
      slot_race_condition_test: {
        concurrent_attempts: 20,
        created_201: slotCreated,
        rejected_409: slotConflicts,
        passed: slotCreated === 1 && slotConflicts === 19,
      },
      walkin_atomic_token_test: {
        concurrent_walkins: 15,
        unique_tokens_issued: uniqueTokens.size,
        tokens: Array.from(uniqueTokens),
        passed: uniqueTokens.size === 15,
      },
    };

    console.log(JSON.stringify(summary, null, 2));
    if (errors > 0 || !summary.slot_race_condition_test.passed || !summary.walkin_atomic_token_test.passed) {
      process.exitCode = 1;
    }
  } finally {
    await shutdown();
    if (!process.env.DATABASE_URL && fs.existsSync(LOAD_DB_PATH)) {
      try { fs.unlinkSync(LOAD_DB_PATH); } catch (_) {}
    }
  }
}

runLoadAndConcurrency().catch((err) => {
  console.error(err);
  process.exit(1);
});
