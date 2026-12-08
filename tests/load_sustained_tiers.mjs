import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const require = createRequire(import.meta.url);

process.env.DISABLE_RATE_LIMIT = 'true';
if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL must be set to PostgreSQL 18.6 test DB before running sustained benchmarks.');
}

const { createServer } = require('../server/src/server');
const { getPgPool, withPgTransaction } = require('../server/src/db/pgClient');
const { todayDateStr } = require('../server/src/db/database');

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Number(sorted[idx].toFixed(2));
}

async function seed500BenchmarkClinics(migrateUrl) {
  const today = todayDateStr();
  const maxClinics = 500;
  await withPgTransaction(async (client) => {
    await client.query(`
      INSERT INTO clinics (
        id, name, slug, clinic_type, legal_entity_name, gstin, registration_number, established_year,
        email, phone, address, city, state, postal_code, latitude, longitude, verification_status,
        is_active, created_at, updated_at
      )
      SELECT
        'cln_bench_' || lpad(i::text, 3, '0'),
        'Bench Clinic ' || i,
        'bench-clinic-' || i,
        'GENERAL',
        'Bench Healthcare LLP ' || i,
        '29AABCB' || lpad(i::text, 4, '0') || 'Z1',
        'KA-BENCH-' || i,
        2022,
        'bench' || i || '@smartclinicos.in',
        '+918055' || lpad(i::text, 6, '0'),
        i || ' MG Road',
        'Bengaluru',
        'Karnataka',
        '560001',
        12.9716,
        77.5946,
        'APPROVED',
        1,
        NOW(),
        NOW()
      FROM generate_series(1, $1) AS g(i)
      ON CONFLICT (id) DO NOTHING
    `, [maxClinics]);

    await client.query(`
      INSERT INTO clinic_branches (
        id, clinic_id, name, is_main_branch, phone, email, address, city, state, postal_code,
        latitude, longitude, operating_status, is_active, created_at
      )
      SELECT
        'br_bench_' || lpad(i::text, 3, '0'),
        'cln_bench_' || lpad(i::text, 3, '0'),
        'Main Branch ' || i,
        1,
        '+918056' || lpad(i::text, 6, '0'),
        'branch' || i || '@smartclinicos.in',
        i || ' MG Road',
        'Bengaluru',
        'Karnataka',
        '560001',
        12.9716,
        77.5946,
        'OPEN',
        1,
        NOW()
      FROM generate_series(1, $1) AS g(i)
      ON CONFLICT (id) DO NOTHING
    `, [maxClinics]);

    await client.query(`
      INSERT INTO doctor_profiles (
        id, user_id, clinic_id, primary_branch_id, full_name, qualification, specialty,
        medical_registration_number, registration_council, experience_years, consultation_fee,
        teleconsult_fee, consultation_duration_minutes, bio, rating_avg, rating_count,
        verification_status, is_active, created_at
      )
      SELECT
        'doc_bench_' || lpad(i::text, 3, '0'),
        'usr_doc_1',
        'cln_bench_' || lpad(i::text, 3, '0'),
        'br_bench_' || lpad(i::text, 3, '0'),
        'Dr. Bench Physician ' || i,
        'MBBS, MD',
        'General Medicine',
        'KMC-BENCH-' || lpad(i::text, 5, '0'),
        'KMC',
        8,
        500,
        400,
        10,
        'Sustained benchmark doctor',
        4.8,
        25,
        'APPROVED',
        1,
        NOW()
      FROM generate_series(1, $1) AS g(i)
      ON CONFLICT (id) DO NOTHING
    `, [maxClinics]);

    await client.query(`
      INSERT INTO queue_policies (
        id, clinic_id, branch_id, doctor_id, allow_live_queue, allow_walk_ins,
        max_daily_capacity, avg_consultation_minutes, grace_period_minutes
      )
      SELECT
        'qp_bench_' || lpad(i::text, 3, '0'),
        'cln_bench_' || lpad(i::text, 3, '0'),
        'br_bench_' || lpad(i::text, 3, '0'),
        'doc_bench_' || lpad(i::text, 3, '0'),
        1,
        1,
        200,
        10,
        15
      FROM generate_series(1, $1) AS g(i)
      ON CONFLICT (id) DO NOTHING
    `, [maxClinics]);

    await client.query(`
      INSERT INTO queue_sessions (
        id, clinic_id, branch_id, doctor_id, session_date, is_paused, doctor_delay_minutes, status, created_at
      )
      SELECT
        'qs_bench_' || lpad(i::text, 3, '0'),
        'cln_bench_' || lpad(i::text, 3, '0'),
        'br_bench_' || lpad(i::text, 3, '0'),
        'doc_bench_' || lpad(i::text, 3, '0'),
        $2::date,
        0,
        0,
        'ACTIVE',
        NOW()
      FROM generate_series(1, $1) AS g(i)
      ON CONFLICT (id) DO NOTHING
    `, [maxClinics, today]);

    await client.query(`
      INSERT INTO queue_token_counters (
        id, clinic_id, branch_id, doctor_id, counter_date, prefix, current_counter, updated_at
      )
      SELECT
        'qtc_bench_' || lpad(i::text, 3, '0'),
        'cln_bench_' || lpad(i::text, 3, '0'),
        'br_bench_' || lpad(i::text, 3, '0'),
        'doc_bench_' || lpad(i::text, 3, '0'),
        $2::date,
        'A',
        0,
        NOW()
      FROM generate_series(1, $1) AS g(i)
      ON CONFLICT (id) DO NOTHING
    `, [maxClinics, today]);

    await client.query(`
      INSERT INTO patients (
        id, user_id, clinic_id, schid, full_name, phone_number, email, registered_by_user_id, created_at
      )
      SELECT
        'pat_bench_' || lpad(i::text, 3, '0'),
        'usr_pat_1',
        'cln_bench_' || lpad(i::text, 3, '0'),
        'SCH-BENCH-' || lpad(i::text, 4, '0'),
        'Bench Patient ' || i,
        '+919876543210',
        'patient@smartclinicos.in',
        'usr_rec_1',
        NOW()
      FROM generate_series(1, $1) AS g(i)
      ON CONFLICT (id) DO NOTHING
    `, [maxClinics]);

    await client.query(`
      INSERT INTO clinic_memberships (id, clinic_id, user_id, role_id, branch_id, status, created_at)
      SELECT
        'cm_b_doc_' || lpad(i::text, 3, '0'),
        'cln_bench_' || lpad(i::text, 3, '0'),
        'usr_doc_1',
        'role_doctor',
        'br_bench_' || lpad(i::text, 3, '0'),
        'ACTIVE',
        NOW()
      FROM generate_series(1, $1) AS g(i)
      ON CONFLICT (id) DO NOTHING
    `, [maxClinics]);

    await client.query(`
      INSERT INTO clinic_memberships (id, clinic_id, user_id, role_id, branch_id, status, created_at)
      SELECT
        'cm_b_rec_' || lpad(i::text, 3, '0'),
        'cln_bench_' || lpad(i::text, 3, '0'),
        'usr_rec_1',
        'role_receptionist',
        'br_bench_' || lpad(i::text, 3, '0'),
        'ACTIVE',
        NOW()
      FROM generate_series(1, $1) AS g(i)
      ON CONFLICT (id) DO NOTHING
    `, [maxClinics]);
  }, null, migrateUrl);
}

async function runBenchmark() {
  const { server, ready, shutdown } = createServer();
  await ready;
  await seed500BenchmarkClinics(process.env.PG_MIGRATE_URL || process.env.DATABASE_URL);

  let baseUrl = '';
  await new Promise((resolve) => {
    server.listen(0, () => {
      baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;
      resolve();
    });
  });

  const appPool = getPgPool();

  try {
    const login = async (email) =>
      fetch(`${baseUrl}/auth/login-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: email, password: 'SmartClinic@2026' }),
      })
        .then((r) => r.json())
        .then((j) => j.data.access_token);

    const [patToken, docToken, recToken] = await Promise.all([
      login('patient@smartclinicos.in'),
      login('doctor@smartclinicos.in'),
      login('receptionist@smartclinicos.in'),
    ]);

    const tiers = [
      { idx: 1, clinics: 10, concurrency: 10, totalRequests: 200 },
      { idx: 2, clinics: 50, concurrency: 25, totalRequests: 400 },
      { idx: 3, clinics: 100, concurrency: 40, totalRequests: 600 },
      { idx: 4, clinics: 500, concurrency: 64, totalRequests: 1000 },
    ];

    const tierResults = [];

    for (const tier of tiers) {
      const latencies = [];
      let errors = 0;
      const sampleFailureStatuses = [];
      let cursor = 0;
      let maxPoolTotal = 0;
      let maxPoolWaiting = 0;

      const sampler = setInterval(() => {
        if (appPool) {
          maxPoolTotal = Math.max(maxPoolTotal, appPool.totalCount);
          maxPoolWaiting = Math.max(maxPoolWaiting, appPool.waitingCount);
        }
      }, 50);

      const startWall = performance.now();

      async function worker() {
        while (cursor < tier.totalRequests) {
          const idx = cursor++;
          const clinicIdx = (idx % tier.clinics) + 1;
          const pad = String(clinicIdx).padStart(3, '0');
          const clinicId = `cln_bench_${pad}`;
          const doctorId = `doc_bench_${pad}`;
          const patientId = `pat_bench_${pad}`;
          const opType = idx % 8;

          let url = `${baseUrl}/discovery/clinics?q=Bench`;
          let method = 'GET';
          let headers = { 'Content-Type': 'application/json' };
          let body = undefined;

          if (opType === 1) {
            url = `${baseUrl}/discovery/doctors?specialty=General`;
          } else if (opType === 2) {
            url = `${baseUrl}/patient/book-slot`;
            method = 'POST';
            headers.Authorization = `Bearer ${patToken}`;
            const day = 1 + (Math.floor(idx / 54) % 28);
            const hour = 9 + (Math.floor(idx / 6) % 9);
            const min = (idx % 6) * 10;
            body = JSON.stringify({
              clinic_id: clinicId,
              doctor_id: doctorId,
              appointment_date: `2027-0${tier.idx}-${String(day).padStart(2, '0')}`,
              appointment_time: `${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}`,
            });
          } else if (opType === 3) {
            url = `${baseUrl}/clinic/queue/walk-in`;
            method = 'POST';
            headers.Authorization = `Bearer ${recToken}`;
            headers['X-Clinic-ID'] = clinicId;
            body = JSON.stringify({
              full_name: `Bench Walkin ${tier.clinics}-${idx}`,
              phone_number: `95${String(tier.clinics).padStart(2, '0')}${String(idx).padStart(6, '0')}`,
              doctor_id: doctorId,
              chief_complaint: 'OPD check',
            });
          } else if (opType === 4) {
            url = `${baseUrl}/clinic/queue/live`;
            headers.Authorization = `Bearer ${recToken}`;
            headers['X-Clinic-ID'] = clinicId;
          } else if (opType === 5) {
            url = `${baseUrl}/clinic/ehr/medications/search?q=Paracetamol`;
            headers.Authorization = `Bearer ${docToken}`;
            headers['X-Clinic-ID'] = clinicId;
          } else if (opType === 6) {
            url = `${baseUrl}/clinic/payments`;
            method = 'POST';
            headers.Authorization = `Bearer ${recToken}`;
            headers['X-Clinic-ID'] = clinicId;
            body = JSON.stringify({
              patient_id: patientId,
              amount: 500,
              payment_method: 'UPI',
              payment_reference: `BENCH-UPI-${tier.clinics}-${idx}-${Date.now()}`,
            });
          } else if (opType === 7) {
            url = `${baseUrl}/notifications`;
            headers.Authorization = `Bearer ${patToken}`;
          }

          const t0 = performance.now();
          try {
            const res = await fetch(url, { method, headers, body });
            if (res.status >= 400) {
              errors += 1;
              if (sampleFailureStatuses.length < 5) {
                const txt = await res.text();
                sampleFailureStatuses.push({ opType, status: res.status, url, body: txt.slice(0, 160) });
              } else {
                await res.arrayBuffer();
              }
            } else {
              await res.arrayBuffer();
            }
          } catch (err) {
            errors += 1;
            if (sampleFailureStatuses.length < 5) {
              sampleFailureStatuses.push({ opType, error: err.message });
            }
          }
          latencies.push(performance.now() - t0);
        }
      }

      await Promise.all(Array.from({ length: tier.concurrency }, () => worker()));
      clearInterval(sampler);

      const elapsedSec = (performance.now() - startWall) / 1000;
      latencies.sort((a, b) => a - b);

      const pgStat = await appPool.query("SELECT COUNT(*)::int AS active_connections FROM pg_stat_activity WHERE datname = current_database()");

      tierResults.push({
        tier_clinics: tier.clinics,
        concurrency: tier.concurrency,
        total_requests: tier.totalRequests,
        elapsed_seconds: Number(elapsedSec.toFixed(2)),
        throughput_rps: Number((tier.totalRequests / elapsedSec).toFixed(2)),
        error_count: errors,
        error_rate_pct: Number(((errors / tier.totalRequests) * 100).toFixed(2)),
        p50_ms: percentile(latencies, 50),
        p95_ms: percentile(latencies, 95),
        p99_ms: percentile(latencies, 99),
        max_ms: percentile(latencies, 100),
        pg_pool_peak_total: Math.max(maxPoolTotal, appPool.totalCount),
        pg_pool_peak_waiting: maxPoolWaiting,
        pg_active_db_connections: pgStat.rows[0].active_connections,
        sample_failures: sampleFailureStatuses,
      });
    }

    const report = {
      engine: 'POSTGRESQL_18.6_RLS',
      executed_at: new Date().toISOString(),
      tiers: tierResults,
    };

    const outPath = path.join(ROOT, 'tests/sustained_benchmark_results.json');
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));

    const totalErrors = tierResults.reduce((acc, r) => acc + r.error_count, 0);
    if (totalErrors > 0) process.exitCode = 1;
  } finally {
    await shutdown();
  }
}

runBenchmark().catch((err) => {
  console.error(err);
  process.exit(1);
});
