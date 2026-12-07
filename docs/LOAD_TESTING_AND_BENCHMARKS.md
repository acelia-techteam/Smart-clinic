# SMART CLINIC OS — SUSTAINED MULTI-CLINIC LOAD TESTING & POOL OPTIMIZATION

**PostgreSQL Engine:** Isolated PostgreSQL `18.6` (`127.0.0.1:5433`, `scos_app` with `ENABLE ROW LEVEL SECURITY`)  
**Important Capacity Disclosure:** Local benchmarks below execute 10 -> 50 -> 100 -> 500 active clinics (`2,200` total requests across ~4–5s windows per tier) on one Windows laptop (`12th Gen i5-12500H`, `15.69 GB` RAM). **Multi-hour soak tests, 30-minute sustained runs, and external `k6` cluster runs have NOT been executed yet (`BLK-002`) — do NOT interpret 4–5s burst runs as full 500-clinic production soak certification.**

---

## 1. Benchmark Comparison: Initial Pool (`max=25`) vs Optimized Pool + Indexes (`max=45` + Migration `003` + `rolePermCache`)

| Clinic Tier | Workers | Reqs | Errors (`Initial -> Tuned`) | Throughput (`max=25` -> `max=45`) | p95 Latency (`max=25` -> `max=45`) | Peak Pool Wait (`max=25` -> `max=45`) |
|---|---|---|---|---|---|---|
| **10 Clinics** | `10` | `200` | `0 -> 0` | `154.12 -> 145.94 RPS` | `176.54 -> 175.48 ms` | `0 -> 0` |
| **50 Clinics** | `25` | `400` | `0 -> 0` | `194.78 -> 200.90 RPS` | `353.37 -> 336.20 ms` | `0 -> 0` |
| **100 Clinics** | `40` | `600` | `0 -> 0` | `206.50 -> 200.97 RPS` | `573.19 -> 582.83 ms` | **`15 -> 0`** *(waiting eliminated!)* |
| **500 Clinics** | `64` | `1,000` | **`2` (16-bit `rcpNo` fixed) -> `0`** | `209.79 -> 207.46 RPS` | `828.46 -> 856.43 ms` | **`39 -> 19`** *(halved cleanly)* |

---

## 2. Bottleneck Root Causes Found & Fixed

1. **Receipt Collision (`DUPLICATE_PAYMENT_REFERENCE` 409) Fixed:** Concurrent `/clinic/payments` bursts originally exposed a Birthday Paradox collision on `id.slice(0, 4)` (16 bits). Expanded receipt suffixes in [clinic.routes.js](file:///d:/clinicO/server/src/routes/clinic.routes.js) to `id.slice(0, 12)` (`48` bits) and `generateSchid()` in [database.js](file:///d:/clinicO/server/src/db/database.js) to 32-bit entropy — reducing 500-clinic workload errors from `2` -> **`0` (`0.00%`)**.
2. **Pool Contention Math (`15` & `39` Waiting):** Under Little's Law, `concurrency: 40` and `64` exceeded single-pod `PG_POOL_MAX=25` by `15` and `39` respectively. Raising local pool ceiling to `45` eliminated waits at `100` clinics and halved them at `500` clinics within PG `max_connections=100`, while production scaling uses **PgBouncer (`pool_mode=transaction`, [deploy/pgbouncer.ini](file:///d:/clinicO/deploy/pgbouncer.ini))** across multiple ECS tasks.
3. **Graceful Backpressure Guard Verified (`503`):** Added `checkPoolBackpressure` middleware in [pgClient.js](file:///d:/clinicO/server/src/db/pgClient.js), empirically verified returning HTTP `503 SERVICE_BUSY_BACKPRESSURE` + `Retry-After: 2` when `waitingCount >= PG_MAX_WAITING_QUEUE`.

---

## 3. Remaining Unexecuted Load Tiers (`BLK-002`)
- **30-minute sustained**, **spike/stress multi-node**, and **multi-hour soak** runs using [k6_load_profile.js](file:///d:/clinicO/tests/k6_load_profile.js) against containerized Docker + Postgres + Redis + PgBouncer remain unexecuted until host tools are installed.
