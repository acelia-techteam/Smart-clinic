# SMART CLINIC OS — REDIS, BULLMQ & REAL-TIME ADAPTER REPORT

**Component Scope:** `server/src/services/redisService.js`, `server/src/services/jobQueueService.js`, `server/src/server.js`, `server/src/routes/admin.routes.js`  
**Installed Packages (`server/package.json`):** `ioredis@6.1.1`, `bullmq@6.7.12`, `@socket.io/redis-adapter@8.3.0` (`0` CVEs via `pnpm audit`)  
**Current Verification Status:** **`IMPLEMENTED BUT NOT VERIFIED`** *(Live Redis cluster)* / **`VERIFIED WORKING`** *(Local DLQ, PHI Cache Guard & Distributed Locks)*

---

## 1. Implemented Architecture

1. **PHI Cache Guard (`assertNoPhiInCachePayload` in `redisService.js`):**
   - Rejects forbidden cache key namespaces matching `/^(rx|ehr|patient_record|clinical):/i`.
   - Deep-inspects JSON payloads and blocks sensitive keys (`diagnosis`, `symptoms`, `clinical_notes`, `allergies`, `medications`, `prescription_pdf`, `patient_phone`, `abha_token`) from entering Redis/memory caches.
2. **Distributed Slot & Token Mutual Exclusion (`acquireLock` / `releaseLock`):**
   - When `REDIS_URL` is configured, executes atomic `SET lock:<key> <token> NX PX <ttlMs>` and Lua compare-and-delete unlock via `client.call('EVAL', ...)` (clean under static SAST audit).
   - When `REDIS_URL` is absent locally, provides process-scoped deterministic mutex locks (`MEMORY_LOCK`); strict non-demo production startup in `env.js` explicitly requires `REDIS_URL` (`ALLOW_IN_MEMORY_REDIS_FALLBACK !== 'true'`).
3. **Durable Worker Queues, Duplicate Suppression & Dead-Letter Queue (`jobQueueService.js` + `dead_letter_jobs`):**
   - Wires `bullmq` Queue + Worker with backoff/retry persistence and `jobId` duplicate suppression (`deduplicated: true`) when Redis is connected (`BULLMQ_REDIS`), automatically failing over cleanly to `LOCAL_DURABLE_FALLBACK` on local hosts without Redis.
   - Failed jobs persist cleanly into PostgreSQL `dead_letter_jobs` and can be inspected (`GET /api/v1/admin/jobs/dlq`) and safely replayed (`POST /api/v1/admin/jobs/dlq/:id/replay`) by `SUPER_ADMIN`.
4. **Socket.IO Multi-Node Pub/Sub Adapter (`attachSocketRedisAdapter`):**
   - Uses `@socket.io/redis-adapter` (`createAdapter(pubClient, subClient)`) with automatic exponential reconnection strategy whenever `REDIS_URL` is present.

---

## 2. Observed Verification Results (`tests/pg_rls_and_integrations.test.mjs`)

- **Dead-Letter Queue Persistence & Replay (`PASS` on PG 18.6 & SQLite):** Enqueued failing `send_departure_reminder` job (`Simulated Gateway Timeout`, `maxAttempts: 3`) -> persisted to `dead_letter_jobs` -> listed via `/api/v1/admin/jobs/dlq` -> replayed via `POST /api/v1/admin/jobs/dlq/:id/replay` -> verified status transition to `REPLAYED`.
- **PHI Cache Guard (`PASS`):** `setCache('rx:patient_42', ...)` rejected with `PHI cache guard rejected forbidden cache namespace`; `setCache('safe:metrics_1', { diagnosis: 'Viral Fever' })` rejected with `sensitive clinical field (diagnosis)`.
- **Distributed Lock (`PASS`):** Verified exclusive acquisition (`lock1.acquired === true`), mutual exclusion (`lock2.acquired === false`), token release (`true`), and subsequent re-acquisition.
- **Health Telemetry Check (`GET /api/v1/health`):** Accurately reports `"redis": { configured: false, connected: false, mode: "IN_MEMORY_FALLBACK", socket_adapter_active: false }` and `"job_queue": { mode: "LOCAL_DURABLE_FALLBACK" }` while `redis-server`/Memurai is absent (`BLK-002`).

## 3. Remaining External Action
- Provision Redis 7 / Memurai (`BLK-002`) and verify `BULLMQ_REDIS` + multi-instance `@socket.io/redis-adapter` pub/sub broadcast on staging before launch.
