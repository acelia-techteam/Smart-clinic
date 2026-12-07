-- Smart Clinic OS — Production PostgreSQL 16 Multi-Tenant Schema & Row-Level Security (RLS)
-- Architecture Decision ADR-002: Database-enforced tenant isolation paired with JWT clinic_id claims.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Application session helper:
-- Middleware sets `SET LOCAL app.current_clinic_id = '<clinic_id>';`
-- and `SET LOCAL app.bypass_rls = 'true';` only for verified platform Super/Support/Finance admins.

CREATE TABLE IF NOT EXISTS clinics (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  clinic_type TEXT NOT NULL DEFAULT 'GENERAL',
  verification_status TEXT NOT NULL DEFAULT 'DRAFT',
  city TEXT,
  state TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS clinic_branches (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  is_main_branch BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS patients (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  schid TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  phone_number TEXT NOT NULL,
  gender TEXT,
  age INTEGER,
  allergies_text TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS appointments (
  id TEXT PRIMARY KEY,
  booking_ref TEXT UNIQUE NOT NULL,
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES clinic_branches(id),
  doctor_id TEXT NOT NULL,
  patient_id TEXT NOT NULL REFERENCES patients(id),
  appointment_date DATE NOT NULL,
  appointment_time TEXT,
  booking_type TEXT NOT NULL DEFAULT 'FIXED_SLOT',
  is_teleconsultation BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'CONFIRMED',
  consultation_fee NUMERIC(10, 2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS prescriptions (
  id TEXT PRIMARY KEY,
  prescription_number TEXT UNIQUE NOT NULL,
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  appointment_id TEXT NOT NULL REFERENCES appointments(id),
  patient_id TEXT NOT NULL REFERENCES patients(id),
  doctor_id TEXT NOT NULL,
  diagnosis TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT',
  sha256_hash TEXT,
  qr_verify_token TEXT UNIQUE,
  finalized_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pharmacy_inventory (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  medicine_name TEXT NOT NULL,
  batch_no TEXT NOT NULL,
  expiry_date DATE NOT NULL,
  stock_qty INTEGER NOT NULL DEFAULT 0,
  schedule_class TEXT NOT NULL DEFAULT 'OTC',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (clinic_id, medicine_name, batch_no)
);

-- Enable Row-Level Security on all tenant-scoped tables
ALTER TABLE clinic_branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE prescriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE pharmacy_inventory ENABLE ROW LEVEL SECURITY;

-- Enforce tenant isolation policies
CREATE POLICY tenant_isolation_branches ON clinic_branches
  USING (
    current_setting('app.bypass_rls', true) = 'true'
    OR clinic_id = current_setting('app.current_clinic_id', true)
  )
  WITH CHECK (clinic_id = current_setting('app.current_clinic_id', true));

CREATE POLICY tenant_isolation_patients ON patients
  USING (
    current_setting('app.bypass_rls', true) = 'true'
    OR clinic_id = current_setting('app.current_clinic_id', true)
  )
  WITH CHECK (clinic_id = current_setting('app.current_clinic_id', true));

CREATE POLICY tenant_isolation_appointments ON appointments
  USING (
    current_setting('app.bypass_rls', true) = 'true'
    OR clinic_id = current_setting('app.current_clinic_id', true)
  )
  WITH CHECK (clinic_id = current_setting('app.current_clinic_id', true));

CREATE POLICY tenant_isolation_prescriptions ON prescriptions
  USING (
    current_setting('app.bypass_rls', true) = 'true'
    OR clinic_id = current_setting('app.current_clinic_id', true)
  )
  WITH CHECK (clinic_id = current_setting('app.current_clinic_id', true));

CREATE POLICY tenant_isolation_inventory ON pharmacy_inventory
  USING (
    current_setting('app.bypass_rls', true) = 'true'
    OR clinic_id = current_setting('app.current_clinic_id', true)
  )
  WITH CHECK (clinic_id = current_setting('app.current_clinic_id', true));

CREATE INDEX IF NOT EXISTS idx_pg_patients_clinic_phone ON patients(clinic_id, phone_number);
CREATE INDEX IF NOT EXISTS idx_pg_appts_clinic_date ON appointments(clinic_id, appointment_date);
CREATE INDEX IF NOT EXISTS idx_pg_rx_clinic_status ON prescriptions(clinic_id, status);
