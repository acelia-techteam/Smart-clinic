# SMART CLINIC OS — PERFORMANCE & CONCURRENCY TEST REPORT

## 1. Benchmark Scope & Engines Executed
All benchmarks were executed against **live isolated PostgreSQL 18.6 (`scos_app` with `ENABLE ROW LEVEL SECURITY`)** (`127.0.0.1:5433`) on this Windows workstation (`12th Gen i5-12500H`, `15.69 GB` RAM, `Node v24.14.0`).

## 2. Observed Post-Edit Metrics Summary

1. **Query Index Optimization (`003_performance_indexes_and_pool_tuning.sql` via `EXPLAIN (ANALYZE, BUFFERS)` across 503 Clinics):**
   - `payment_records` recent query improved from `Seq Scan + Sort (0.187 ms)` to **`Index Scan using idx_pg_payments_clinic_created (0.027 ms)`** (~6.9x faster); `appointments` (`0.052 ms`), `queue_entries` (`0.055 ms`), `patients` (`0.034 ms`) all execute via Index Scans.
   - Collapsed redundant `authenticate()` / `requireTenant()` queries + added `60s` `rolePermCache`, HTTP `503 SERVICE_BUSY_BACKPRESSURE` (`checkPoolBackpressure`), `/metrics` pool gauges, and [deploy/pgbouncer.ini](file:///d:/clinicO/deploy/pgbouncer.ini).
2. **Sustained Multi-Clinic Burst Tiers (`node d:\clinicO\tests\load_sustained_tiers.mjs` on PostgreSQL 18.6 — `PG_POOL_MAX=45` vs `25`):**
   - **10 Clinics (`10` workers, `200` reqs):** `145.94 RPS`, `p95: 175.48 ms`, `0` errors (`pg_pool_peak_waiting: 0`).
   - **50 Clinics (`25` workers, `400` reqs):** `200.90 RPS`, `p95: 336.20 ms`, `0` errors (`pg_pool_peak_waiting: 0`).
   - **100 Clinics (`40` workers, `600` reqs):** `200.97 RPS`, `p95: 582.83 ms`, `0` errors (`pg_pool_peak_waiting: 15 -> 0` eliminated cleanly).
   - **500 Clinics (`64` workers, `1,000` reqs):** `207.46 RPS`, `p95: 856.43 ms`, **`2` (16-bit `rcpNo` fixed) -> `0` errors**, (`pg_pool_peak_waiting: 39 -> 19` halved cleanly).
   - *Capacity caveat:* These local 4–5s burst runs are not multi-hour or native `k6` production soak certification (`BLK-002`).
3. **Database Physical PITR & Logical Recovery RTO:**
   - **Physical `pg_basebackup` + WAL PITR (`verifyPitrRecovery.js`):** `base_backup_ms: 3527`, `12` archived WAL segments, **`rto_ms: 9178`**, `keep_row_recovered: true`, `post_target_row_excluded: true`.
   - **Logical `pg_dump -Fc` + `pg_restore` (`backupRestore.js`):** `287,750 bytes`, SHA-256 verified, `row_parity_verified: true`, `18` WAL segments, **`rto_ms: 1066`**.
   - Full comparison in [LOAD_TESTING_AND_BENCHMARKS.md](file:///d:/clinicO/docs/LOAD_TESTING_AND_BENCHMARKS.md) & [BACKUP_AND_DR_VERIFICATION.md](file:///d:/clinicO/docs/BACKUP_AND_DR_VERIFICATION.md).
