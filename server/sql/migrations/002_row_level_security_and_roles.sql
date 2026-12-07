-- Smart Clinic OS — PostgreSQL 18 Row-Level Security & Least-Privilege App Role (Migration 002)
-- Enforces strict database-layer tenant boundary across pooled connections.
-- Runtime role `scos_app` runs with NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS.

-- Ensure least-privilege grants on scos_app when present
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'scos_app') THEN
    REVOKE CREATE ON SCHEMA public FROM PUBLIC;
    GRANT USAGE ON SCHEMA public TO scos_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO scos_app;
    REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public FROM scos_app;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO scos_app;
  END IF;
END $$;

-- 1. Pure clinic-scoped tables (require app.bypass_rls = 'true' OR matching app.current_clinic_id)
DO $$
DECLARE
  t TEXT;
  clinic_tables TEXT[] := ARRAY[
    'clinic_documents',
    'clinic_verification_history',
    'clinic_correction_requests',
    'clinic_branches',
    'doctor_profiles',
    'payment_records',
    'clinic_expenses',
    'queue_policies',
    'queue_sessions',
    'queue_token_counters',
    'delay_event_logs',
    'automation_settings',
    'ai_consultation_drafts',
    'ai_lab_report_extractions',
    'abdm_integrations',
    'clinic_subscriptions',
    'billing_profiles',
    'subscription_payments',
    'subscription_invoices',
    'pharmacy_inventory'
  ];
BEGIN
  FOREACH t IN ARRAY clinic_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_rls_%I ON %I', t, t);
    EXECUTE format($p$
      CREATE POLICY tenant_rls_%I ON %I
        USING (
          current_setting('app.bypass_rls', true) = 'true'
          OR clinic_id = NULLIF(current_setting('app.current_clinic_id', true), '')
        )
        WITH CHECK (
          current_setting('app.bypass_rls', true) = 'true'
          OR clinic_id = NULLIF(current_setting('app.current_clinic_id', true), '')
        )
    $p$, t, t);
  END LOOP;
END $$;

-- 2. Patients table: Clinic staff strictly isolated by clinic_id; Patient role sees only own user_id records
ALTER TABLE patients ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_rls_patients ON patients;
CREATE POLICY tenant_rls_patients ON patients
  USING (
    current_setting('app.bypass_rls', true) = 'true'
    OR clinic_id = NULLIF(current_setting('app.current_clinic_id', true), '')
    OR (
      current_setting('app.current_role', true) = 'PATIENT'
      AND user_id = NULLIF(current_setting('app.current_user_id', true), '')
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'true'
    OR clinic_id = NULLIF(current_setting('app.current_clinic_id', true), '')
    OR (
      current_setting('app.current_role', true) = 'PATIENT'
      AND user_id = NULLIF(current_setting('app.current_user_id', true), '')
    )
  );

-- 3. Clinical & Operational Patient-Linked Tables:
--    Clinic staff strictly isolated by clinic_id; PATIENT role may read/write only own patient_id records
DO $$
DECLARE
  pt TEXT;
  patient_linked_tables TEXT[] := ARRAY[
    'appointments',
    'consultation_notes',
    'queue_entries',
    'prescriptions',
    'medical_documents',
    'follow_up_records',
    'referrals',
    'teleconsultation_rooms',
    'abdm_consents',
    'diagnostic_lab_orders',
    'pharmacy_orders'
  ];
BEGIN
  FOREACH pt IN ARRAY patient_linked_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', pt);
    EXECUTE format('DROP POLICY IF EXISTS tenant_rls_%I ON %I', pt, pt);
    EXECUTE format($q$
      CREATE POLICY tenant_rls_%I ON %I
        USING (
          current_setting('app.bypass_rls', true) = 'true'
          OR clinic_id = NULLIF(current_setting('app.current_clinic_id', true), '')
          OR (
            current_setting('app.current_role', true) = 'PATIENT'
            AND EXISTS (
              SELECT 1 FROM patients p
              WHERE p.id = %I.patient_id
                AND p.user_id = NULLIF(current_setting('app.current_user_id', true), '')
            )
          )
        )
        WITH CHECK (
          current_setting('app.bypass_rls', true) = 'true'
          OR clinic_id = NULLIF(current_setting('app.current_clinic_id', true), '')
          OR (
            current_setting('app.current_role', true) = 'PATIENT'
            AND EXISTS (
              SELECT 1 FROM patients p
              WHERE p.id = %I.patient_id
                AND p.user_id = NULLIF(current_setting('app.current_user_id', true), '')
            )
          )
        )
    $q$, pt, pt, pt, pt);
  END LOOP;
END $$;

-- 4. Clinic memberships: User can see own memberships OR clinic admin sees members in active clinic
ALTER TABLE clinic_memberships ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_rls_clinic_memberships ON clinic_memberships;
CREATE POLICY tenant_rls_clinic_memberships ON clinic_memberships
  USING (
    current_setting('app.bypass_rls', true) = 'true'
    OR clinic_id = NULLIF(current_setting('app.current_clinic_id', true), '')
    OR user_id = NULLIF(current_setting('app.current_user_id', true), '')
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'true'
    OR clinic_id = NULLIF(current_setting('app.current_clinic_id', true), '')
  );
