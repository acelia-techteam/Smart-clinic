/**
 * Smart Clinic OS — Grafana k6 Multi-Tier Sustained Load Profile (Reference Script)
 *
 * Models concurrent load across 10 -> 50 -> 100 -> 500 active clinic tenants.
 * Executed locally via tests/load_sustained_tiers.mjs (Node harness) because k6 CLI
 * is not pre-installed on this Windows workstation; deploy directly to CI/Linux runners with k6 installed.
 */
import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  stages: [
    { duration: '30s', target: 10 },   // Tier 1: 10 active clinics
    { duration: '60s', target: 50 },   // Tier 2: 50 active clinics
    { duration: '90s', target: 100 },  // Tier 3: 100 active clinics
    { duration: '120s', target: 500 }, // Tier 4: 500 active clinics spike
    { duration: '30s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<250', 'p(99)<600'],
  },
};

const BASE_URL = __ENV.API_BASE_URL || 'http://127.0.0.1:5050/api/v1';

export function setup() {
  const res = http.post(
    `${BASE_URL}/auth/login-password`,
    JSON.stringify({ identifier: 'patient@smartclinicos.in', password: 'SmartClinic@2026' }),
    { headers: { 'Content-Type': 'application/json' } }
  );
  return { token: res.json('data.access_token') };
}

export default function (data) {
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${data.token}`,
  };
  const disc = http.get(`${BASE_URL}/discovery/clinics?q=Care`);
  check(disc, { 'discovery 200': (r) => r.status === 200 });

  const docs = http.get(`${BASE_URL}/discovery/doctors`);
  check(docs, { 'doctors 200': (r) => r.status === 200 });

  const q = http.get(`${BASE_URL}/patient/queue-ticket`, { headers });
  check(q, { 'queue ticket 200': (r) => r.status === 200 });

  sleep(0.5);
}
