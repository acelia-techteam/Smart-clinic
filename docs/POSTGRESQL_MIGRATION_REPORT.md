# SMART CLINIC OS — POSTGRESQL 18.6 MIGRATION, INDEX AUDIT & PITR REPORT

**Database Engine:** PostgreSQL `18.6` (`C:\Program Files\PostgreSQL\18\bin`)  
**Isolation Configuration:** Isolated cluster at `d:\clinicO\.pgdata` on port **`5433`** (host service `postgresql-x64-18` on `5432` completely untouched).

---

## 1. Exact 86-Table Inventory Reconciliation (Original SQLite `83` -> PostgreSQL `86`)

An exact table-by-table inspection against `pg_tables` (`schemaname='public'`) and the legacy pre-migration snapshot (`D:\clinicO\server\data\backups\pre_pg_migration_2026-12-05T22-47-34-327Z.db`) confirmed **`86` live PostgreSQL tables** (fixing an earlier `87`-line regex artifact on DDL text) reconciled as follows:

- **Migrated Source Tables (`80` Tables in `MIGRATION_TABLES`, `466` rows migrated, `0` mismatches):**
  Includes all `79` clinical, clinic, onboarding, queue, prescription, billing, marketplace, and CMS tables PLUS newly reconciled **`audit_logs` (`73` legacy SQLite rows backfilled safely with `ON CONFLICT DO NOTHING`)**.
- **Intentionally Excluded / PostgreSQL-Native Tables (`6` Tables):**
  1. `schema_migrations` (`2` PG rows / `6` SQLite rows) — Engine-specific DDL migration tracker; copying SQLite rows would corrupt PG migration versions.
  2. `otp_verifications` (`0` rows) — Ephemeral 5–10 min OTP challenges; stale OTPs should expire, not migrate.
  3. `jwt_blacklist` (`0` rows) — Ephemeral revoked JTI cache (zero active rows at cutover).
  4. `dead_letter_jobs` — PG 18+ BullMQ durable DLQ table (`0` SQLite equivalent).
  5. `device_tokens` — PG 18+ FCM device registration table (`0` SQLite equivalent).
  6. `dlt_templates` (`3` seeded rows) — PG 18+ TRAI DLT registry initialized via `ensureDefaultDltTemplates()`.
- **Exact INR Ledger Parity (`financial_parity_verified: true`):**
  `payment_records = 1800` | `subscription_payments = 5898.82` | `home_visit_bookings = 2006`.

---

## 2. Role Security, Constraints, Indexes & RLS Enforcement

- **Database Schema Stats (`smartclinicos_test`):** `86` tables, `89` foreign key constraints, `96` unique constraints, `145`+ indexes, and **`33` tenant-scoped tables with `ENABLE ROW LEVEL SECURITY`** (`relrowsecurity = true`).
- **Role Design Note (`ENABLE` vs `FORCE`):** All application connections use **`scos_app`** (`rolsuper = false`, `rolbypassrls = false`, `rolcreatedb = false`, `rolcreaterole = false`), which does **not** own any table (`scos_owner` owns all 86 tables). Therefore, `ENABLE ROW LEVEL SECURITY` strictly blocks cross-clinic access for `scos_app` across all clinical, financial, administrative, and marketplace tables (`SQLSTATE 42501`), while allowing `scos_owner` `pg_dump` / maintenance runs cleanly without `--enable-row-security` issues.
- **Cross-Domain RLS Proof (`pg_rls_and_integrations.test.mjs`):** Confirmed `42501` denial on cross-tenant `INSERT` (`patients`, `pharmacy_inventory`, `clinic_expenses`, `payment_records`), strict `cln_pulse` vs `cln_careplus` read isolation, and empty session settings across pooled `pg.Pool` reuse.

---

## 3. Query Optimization (`EXPLAIN (ANALYZE, BUFFERS)`) & Pool Contention Investigation

### A. Before vs After Migration `003_performance_indexes_and_pool_tuning.sql` (on 503 Populated Clinics)
- **`payment_records` recent clinic ledger (`payments_clinic_recent`):**
  - *Before:* `Seq Scan on payment_records` + `Sort` (`0.187 ms`).
  - *After (`idx_pg_payments_clinic_created`):* **`Index Scan using idx_pg_payments_clinic_created`** with **zero sort** (`0.027 ms`, **~6.9x faster**).
- **`queue_entries` active queue (`queue_entries_clinic_status`):** Uses **`Index Scan using idx_pg_queue_clinic_doc_status`** (`0.055 ms`).
- **`appointments` daily schedule (`appointments_clinic_date`):** Uses **`Index Scan using idx_pg_appointments_clinic_date`** (`0.052 ms`).
- **`patients` tenant lookup (`patients_phone_lookup`):** Index Scan (`0.034 ms`).
- **`doctor_profiles` broad `%General%` discovery:** Chooses optimal `Hash Join` (`0.812 ms`) across 503 clinics when selectivity returns 501/504 rows.

### B. Root Cause & Resolution of Pool Waiting (`15` @ 100 Clinics / `39` @ 500 Clinics)
1. **Duplicate Auth Queries Removed:** `authenticate()` previously ran 2 separate pool checkouts (`jwt_blacklist` + `users`), and `requireTenant()` scanned `clinic_memberships` twice plus `role_permissions`. Collapsed auth into 1 query (`EXISTS` subquery), wrapped `requireTenant()` into 1 transaction, and cached static `role_permissions` in RAM (`60s` TTL).
2. **Little's Law & Right-Sized Pooling:** At `PG_POOL_MAX=25`, `40` concurrent workers yield `40 - 25 = 15` queued waiters and `64` workers yield `64 - 25 = 39` waiters. Raising local `PG_POOL_MAX=45` eliminated queue waiting at `100` clinics (`15 -> 0`) and halved peak waiting at `500` clinics (`39 -> 19`) with `0` errors across all `2,200` requests.
3. **Production Backpressure & PgBouncer:** Added Express `checkPoolBackpressure` middleware returning fast HTTP `503 SERVICE_BUSY_BACKPRESSURE` (`Retry-After: 2`) when `waitingCount >= PG_MAX_WAITING_QUEUE`, exposed PG pool gauges on `/metrics`, and authored [deploy/pgbouncer.ini](file:///d:/clinicO/deploy/pgbouncer.ini) (`pool_mode = transaction`, `default_pool_size = 25`, `max_client_conn = 500`) for multi-pod scaling.
