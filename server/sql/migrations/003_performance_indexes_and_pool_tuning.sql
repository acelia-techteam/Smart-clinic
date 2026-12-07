-- Smart Clinic OS — Migration 003: EXPLAIN ANALYZE Composite Index Optimization & Multi-Tenant Query Tuning
-- Derived from live PostgreSQL 18.6 query plan inspection across 500 clinics.

-- 1. Eliminate Seq Scan + quicksort on clinic payment history / reconciliation lookups
CREATE INDEX IF NOT EXISTS idx_pg_payments_clinic_created
  ON payment_records (clinic_id, created_at DESC);

-- 2. Direct composite lookups for patient walk-in / online booking / duplicate checks
CREATE INDEX IF NOT EXISTS idx_pg_patients_clinic_phone
  ON patients (clinic_id, phone_number);

CREATE INDEX IF NOT EXISTS idx_pg_patients_clinic_user
  ON patients (clinic_id, user_id);

-- 3. Composite queue live board & doctor session lookup
CREATE INDEX IF NOT EXISTS idx_pg_queue_clinic_doc_status
  ON queue_entries (clinic_id, doctor_id, queue_status);

-- 4. Discovery verified active doctors lookup (eliminates Seq Scan + post-filter)
CREATE INDEX IF NOT EXISTS idx_pg_doctors_verified_active
  ON doctor_profiles (verification_status, is_active, clinic_id);

-- 5. Marketplace provider dashboard & patient home-visit history (eliminates Seq Scan + sort)
CREATE INDEX IF NOT EXISTS idx_pg_home_visits_provider_created
  ON home_visit_bookings (provider_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_pg_home_visits_patient_created
  ON home_visit_bookings (patient_user_id, created_at DESC);

-- 6. Prescriptions patient vault & doctor workspace ordering
CREATE INDEX IF NOT EXISTS idx_pg_rx_clinic_patient_created
  ON prescriptions (clinic_id, patient_id, created_at DESC);

-- 7. Notifications inbox fast feed
CREATE INDEX IF NOT EXISTS idx_pg_notifications_user_created
  ON notifications (user_id, created_at DESC);

-- 8. Middleware tenant membership lookup optimization
CREATE INDEX IF NOT EXISTS idx_pg_memberships_user_clinic_active
  ON clinic_memberships (user_id, clinic_id, status);
