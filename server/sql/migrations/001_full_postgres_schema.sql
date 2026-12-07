-- Smart Clinic OS — Full Production PostgreSQL Schema (Migration 001)
-- Covers all 87 tables across Phases 0-11, gap resolution, FCM device tokens, DLQ & DLT templates.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- PHASE 1: Identity, RBAC, Tenancy & Audit
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  phone_number TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE,
  password_hash TEXT,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'PATIENT',
  language_pref TEXT NOT NULL DEFAULT 'en',
  theme_pref TEXT NOT NULL DEFAULT 'system',
  mfa_enabled SMALLINT NOT NULL DEFAULT 0 CHECK (mfa_enabled IN (0, 1)),
  email_verified SMALLINT NOT NULL DEFAULT 0 CHECK (email_verified IN (0, 1)),
  is_active SMALLINT NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  is_verified SMALLINT NOT NULL DEFAULT 1 CHECK (is_verified IN (0, 1)),
  is_suspended SMALLINT NOT NULL DEFAULT 0 CHECK (is_suspended IN (0, 1)),
  suspension_reason TEXT,
  dpdp_consent_accepted SMALLINT NOT NULL DEFAULT 0 CHECK (dpdp_consent_accepted IN (0, 1)),
  dpdp_consent_at TIMESTAMPTZ,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS roles (
  id TEXT PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  description TEXT,
  is_system_role SMALLINT NOT NULL DEFAULT 1 CHECK (is_system_role IN (0, 1)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS permissions (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  description TEXT,
  category TEXT NOT NULL DEFAULT 'general'
);

CREATE TABLE IF NOT EXISTS role_permissions (
  id TEXT PRIMARY KEY,
  role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id TEXT NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  UNIQUE(role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS clinics (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  clinic_type TEXT NOT NULL DEFAULT 'POLYCLINIC',
  legal_entity_name TEXT,
  gstin TEXT,
  registration_number TEXT,
  website TEXT,
  established_year INTEGER,
  email TEXT,
  phone TEXT,
  address TEXT,
  city TEXT,
  state TEXT,
  postal_code TEXT,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  logo_url TEXT,
  brand_color TEXT DEFAULT '#00875F',
  rx_header_note TEXT,
  verification_status TEXT NOT NULL DEFAULT 'DRAFT',
  rejection_reason TEXT,
  suspension_reason TEXT,
  is_active SMALLINT NOT NULL DEFAULT 0 CHECK (is_active IN (0, 1)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS clinic_memberships (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id TEXT NOT NULL REFERENCES roles(id),
  branch_id TEXT,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  custom_permissions_json TEXT DEFAULT '[]',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(clinic_id, user_id, role_id)
);

CREATE TABLE IF NOT EXISTS otp_verifications (
  id TEXT PRIMARY KEY,
  phone_number TEXT NOT NULL,
  otp_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  resend_available_at TIMESTAMPTZ NOT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  is_verified SMALLINT NOT NULL DEFAULT 0 CHECK (is_verified IN (0, 1)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS jwt_blacklist (
  jti TEXT PRIMARY KEY,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT,
  actor_name TEXT,
  actor_role TEXT,
  clinic_id TEXT,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  request_id TEXT,
  ip_address TEXT,
  details_json TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- PHASE 2: Onboarding, Verification, Branches & Doctors
CREATE TABLE IF NOT EXISTS clinic_documents (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  document_type TEXT NOT NULL,
  file_name TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  file_size INTEGER NOT NULL DEFAULT 0,
  mime_type TEXT NOT NULL DEFAULT 'application/pdf',
  uploaded_by_user_id TEXT,
  verification_status TEXT NOT NULL DEFAULT 'PENDING',
  rejection_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS clinic_verification_history (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  admin_user_id TEXT,
  from_status TEXT,
  to_status TEXT NOT NULL,
  reason TEXT,
  admin_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS clinic_correction_requests (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  admin_user_id TEXT,
  field_name TEXT NOT NULL,
  comments TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN',
  resolution_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS clinic_branches (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  is_main_branch SMALLINT NOT NULL DEFAULT 0 CHECK (is_main_branch IN (0, 1)),
  phone TEXT,
  email TEXT,
  address TEXT NOT NULL,
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  postal_code TEXT NOT NULL,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  operating_status TEXT NOT NULL DEFAULT 'OPEN',
  is_active SMALLINT NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS clinic_branch_schedules (
  id TEXT PRIMARY KEY,
  branch_id TEXT NOT NULL REFERENCES clinic_branches(id) ON DELETE CASCADE,
  day_of_week INTEGER NOT NULL,
  opening_time TEXT NOT NULL,
  closing_time TEXT NOT NULL,
  break_start_time TEXT,
  break_end_time TEXT,
  is_closed SMALLINT NOT NULL DEFAULT 0 CHECK (is_closed IN (0, 1)),
  UNIQUE(branch_id, day_of_week)
);

CREATE TABLE IF NOT EXISTS doctor_profiles (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  primary_branch_id TEXT REFERENCES clinic_branches(id),
  full_name TEXT NOT NULL,
  qualification TEXT NOT NULL,
  specialty TEXT NOT NULL,
  medical_registration_number TEXT NOT NULL,
  registration_council TEXT NOT NULL,
  experience_years INTEGER NOT NULL DEFAULT 5,
  consultation_fee NUMERIC(12, 2) NOT NULL DEFAULT 500.00,
  teleconsult_fee NUMERIC(12, 2) NOT NULL DEFAULT 400.00,
  consultation_duration_minutes INTEGER NOT NULL DEFAULT 15,
  bio TEXT,
  languages_json TEXT DEFAULT '["English","Hindi"]',
  rating_avg DOUBLE PRECISION NOT NULL DEFAULT 4.8,
  rating_count INTEGER NOT NULL DEFAULT 0,
  verification_status TEXT NOT NULL DEFAULT 'PENDING',
  rejection_reason TEXT,
  is_active SMALLINT NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  is_available_now SMALLINT NOT NULL DEFAULT 1 CHECK (is_available_now IN (0, 1)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS doctor_credentials (
  id TEXT PRIMARY KEY,
  doctor_profile_id TEXT NOT NULL REFERENCES doctor_profiles(id) ON DELETE CASCADE,
  credential_type TEXT NOT NULL,
  file_name TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  file_size INTEGER NOT NULL DEFAULT 0,
  mime_type TEXT NOT NULL DEFAULT 'application/pdf',
  verification_status TEXT NOT NULL DEFAULT 'PENDING',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS doctor_verification_history (
  id TEXT PRIMARY KEY,
  doctor_profile_id TEXT NOT NULL REFERENCES doctor_profiles(id) ON DELETE CASCADE,
  admin_user_id TEXT,
  from_status TEXT,
  to_status TEXT NOT NULL,
  reason TEXT,
  admin_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS doctor_schedules (
  id TEXT PRIMARY KEY,
  doctor_profile_id TEXT NOT NULL REFERENCES doctor_profiles(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES clinic_branches(id) ON DELETE CASCADE,
  day_of_week INTEGER NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  break_start_time TEXT,
  break_end_time TEXT,
  is_available SMALLINT NOT NULL DEFAULT 1 CHECK (is_available IN (0, 1))
);

-- PHASE 3: Patients, Appointments, Consultations & Payments
CREATE TABLE IF NOT EXISTS patients (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id),
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  schid TEXT NOT NULL,
  abha_id TEXT,
  full_name TEXT NOT NULL,
  phone_number TEXT NOT NULL,
  email TEXT,
  gender TEXT DEFAULT 'Other',
  date_of_birth TEXT,
  age INTEGER,
  blood_group TEXT,
  address TEXT,
  city TEXT,
  emergency_contact_name TEXT,
  emergency_contact_phone TEXT,
  chronic_conditions TEXT DEFAULT '',
  allergies TEXT DEFAULT '',
  past_medical_history TEXT DEFAULT '',
  registered_by_user_id TEXT,
  is_active SMALLINT NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(clinic_id, phone_number)
);

CREATE TABLE IF NOT EXISTS patient_dependents (
  id TEXT PRIMARY KEY,
  patient_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  relationship TEXT NOT NULL,
  gender TEXT NOT NULL,
  date_of_birth TEXT NOT NULL,
  blood_group TEXT,
  allergies TEXT DEFAULT '',
  is_minor SMALLINT NOT NULL DEFAULT 0 CHECK (is_minor IN (0, 1)),
  guardian_consent_signed SMALLINT NOT NULL DEFAULT 0 CHECK (guardian_consent_signed IN (0, 1)),
  guardian_name TEXT,
  guardian_consent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS appointments (
  id TEXT PRIMARY KEY,
  booking_ref TEXT UNIQUE NOT NULL,
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES clinic_branches(id),
  doctor_id TEXT NOT NULL REFERENCES doctor_profiles(id),
  patient_id TEXT NOT NULL REFERENCES patients(id),
  dependent_id TEXT REFERENCES patient_dependents(id),
  appointment_date DATE NOT NULL,
  appointment_time TEXT,
  booking_type TEXT NOT NULL DEFAULT 'FIXED_SLOT',
  appointment_source TEXT NOT NULL DEFAULT 'ONLINE',
  is_teleconsultation SMALLINT NOT NULL DEFAULT 0 CHECK (is_teleconsultation IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'CONFIRMED',
  consultation_fee NUMERIC(12, 2) NOT NULL DEFAULT 500.00,
  chief_complaint TEXT,
  appointment_notes TEXT,
  cancellation_reason TEXT,
  checked_in_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_by_user_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS consultation_notes (
  id TEXT PRIMARY KEY,
  appointment_id TEXT UNIQUE NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  doctor_id TEXT NOT NULL,
  patient_id TEXT NOT NULL,
  vitals_json TEXT DEFAULT '{}',
  symptoms TEXT DEFAULT '',
  clinical_notes TEXT DEFAULT '',
  diagnosis_summary TEXT DEFAULT '',
  icd10_code TEXT DEFAULT '',
  follow_up_date TEXT,
  follow_up_notes TEXT DEFAULT '',
  is_draft SMALLINT NOT NULL DEFAULT 1 CHECK (is_draft IN (0, 1)),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payment_records (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  patient_id TEXT NOT NULL REFERENCES patients(id),
  appointment_id TEXT REFERENCES appointments(id),
  receipt_number TEXT UNIQUE NOT NULL,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
  payment_method TEXT NOT NULL DEFAULT 'UPI',
  payment_status TEXT NOT NULL DEFAULT 'COMPLETED',
  payment_reference TEXT,
  notes TEXT,
  recorded_by_user_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payment_adjustments (
  id TEXT PRIMARY KEY,
  payment_record_id TEXT NOT NULL REFERENCES payment_records(id) ON DELETE CASCADE,
  adjustment_type TEXT NOT NULL,
  adjustment_amount NUMERIC(12, 2) NOT NULL,
  reason TEXT NOT NULL,
  authorized_by_user_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS clinic_expenses (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  branch_id TEXT,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
  expense_date DATE NOT NULL,
  notes TEXT,
  recorded_by_user_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- PHASE 4 & 7: Hybrid Queue Engine & Traffic Intelligence
CREATE TABLE IF NOT EXISTS queue_policies (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES clinic_branches(id) ON DELETE CASCADE,
  doctor_id TEXT NOT NULL REFERENCES doctor_profiles(id) ON DELETE CASCADE,
  allow_live_queue SMALLINT NOT NULL DEFAULT 1 CHECK (allow_live_queue IN (0, 1)),
  allow_walk_ins SMALLINT NOT NULL DEFAULT 1 CHECK (allow_walk_ins IN (0, 1)),
  max_daily_capacity INTEGER NOT NULL DEFAULT 60,
  avg_consultation_minutes INTEGER NOT NULL DEFAULT 15,
  grace_period_minutes INTEGER NOT NULL DEFAULT 15,
  auto_call_next SMALLINT NOT NULL DEFAULT 0 CHECK (auto_call_next IN (0, 1)),
  min_advance_booking_hours INTEGER NOT NULL DEFAULT 1,
  max_advance_booking_days INTEGER NOT NULL DEFAULT 30,
  UNIQUE(clinic_id, branch_id, doctor_id)
);

CREATE TABLE IF NOT EXISTS queue_sessions (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL,
  doctor_id TEXT NOT NULL,
  session_date DATE NOT NULL,
  is_paused SMALLINT NOT NULL DEFAULT 0 CHECK (is_paused IN (0, 1)),
  pause_reason TEXT,
  doctor_delay_minutes INTEGER NOT NULL DEFAULT 0,
  delay_reason TEXT,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(clinic_id, branch_id, doctor_id, session_date)
);

CREATE TABLE IF NOT EXISTS queue_token_counters (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL,
  doctor_id TEXT NOT NULL,
  counter_date DATE NOT NULL,
  prefix TEXT NOT NULL DEFAULT 'A',
  current_counter INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(clinic_id, branch_id, doctor_id, counter_date)
);

CREATE TABLE IF NOT EXISTS queue_entries (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES queue_sessions(id) ON DELETE CASCADE,
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL,
  doctor_id TEXT NOT NULL,
  appointment_id TEXT UNIQUE NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  patient_id TEXT NOT NULL REFERENCES patients(id),
  token_number TEXT NOT NULL,
  token_sequence INTEGER NOT NULL,
  booking_type TEXT NOT NULL,
  queue_status TEXT NOT NULL DEFAULT 'WAITING',
  journey_stage TEXT NOT NULL DEFAULT 'WAITING_AT_HOME',
  priority_flag SMALLINT NOT NULL DEFAULT 0 CHECK (priority_flag IN (0, 1)),
  priority_reason TEXT,
  priority_assigned_by_id TEXT,
  estimated_wait_minutes INTEGER NOT NULL DEFAULT 15,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  called_at TIMESTAMPTZ,
  consultation_started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS queue_state_history (
  id TEXT PRIMARY KEY,
  queue_entry_id TEXT NOT NULL REFERENCES queue_entries(id) ON DELETE CASCADE,
  actor_user_id TEXT,
  from_status TEXT,
  to_status TEXT NOT NULL,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS queue_pause_history (
  id TEXT PRIMARY KEY,
  queue_session_id TEXT NOT NULL REFERENCES queue_sessions(id) ON DELETE CASCADE,
  actor_user_id TEXT,
  pause_reason TEXT,
  paused_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resumed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS traffic_route_snapshots (
  id TEXT PRIMARY KEY,
  cache_key_hash TEXT UNIQUE NOT NULL,
  origin_lat DOUBLE PRECISION NOT NULL,
  origin_lng DOUBLE PRECISION NOT NULL,
  dest_lat DOUBLE PRECISION NOT NULL,
  dest_lng DOUBLE PRECISION NOT NULL,
  distance_km DOUBLE PRECISION NOT NULL,
  duration_seconds INTEGER NOT NULL,
  traffic_condition TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'FALLBACK_ESTIMATE',
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS departure_recommendations (
  id TEXT PRIMARY KEY,
  appointment_id TEXT UNIQUE NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  patient_id TEXT NOT NULL,
  origin_lat DOUBLE PRECISION,
  origin_lng DOUBLE PRECISION,
  origin_address TEXT,
  arrival_buffer_minutes INTEGER NOT NULL DEFAULT 15,
  traffic_duration_seconds INTEGER NOT NULL,
  traffic_condition TEXT NOT NULL,
  traffic_source TEXT NOT NULL,
  expected_turn_at TIMESTAMPTZ NOT NULL,
  recommended_departure_at TIMESTAMPTZ NOT NULL,
  status_code TEXT NOT NULL,
  confidence TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS delay_event_logs (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  doctor_id TEXT NOT NULL,
  branch_id TEXT,
  delay_minutes INTEGER NOT NULL,
  reason TEXT NOT NULL,
  created_by_user_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS automation_settings (
  id TEXT PRIMARY KEY,
  clinic_id TEXT UNIQUE NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  reminders_enabled SMALLINT NOT NULL DEFAULT 1 CHECK (reminders_enabled IN (0, 1)),
  reminder_intervals_json TEXT NOT NULL DEFAULT '[24, 2, 0]',
  queue_alerts_enabled SMALLINT NOT NULL DEFAULT 1 CHECK (queue_alerts_enabled IN (0, 1)),
  turn_approaching_threshold INTEGER NOT NULL DEFAULT 3,
  delay_alerts_enabled SMALLINT NOT NULL DEFAULT 1 CHECK (delay_alerts_enabled IN (0, 1)),
  delay_threshold_minutes INTEGER NOT NULL DEFAULT 10,
  traffic_departure_enabled SMALLINT NOT NULL DEFAULT 1 CHECK (traffic_departure_enabled IN (0, 1)),
  default_arrival_buffer_minutes INTEGER NOT NULL DEFAULT 15,
  whatsapp_enabled SMALLINT NOT NULL DEFAULT 1 CHECK (whatsapp_enabled IN (0, 1)),
  sms_enabled SMALLINT NOT NULL DEFAULT 1 CHECK (sms_enabled IN (0, 1)),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS automation_job_logs (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL,
  idempotency_key TEXT UNIQUE NOT NULL,
  channel TEXT NOT NULL,
  recipient TEXT NOT NULL,
  template_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'SENT',
  payload_json TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notification_preferences (
  id TEXT PRIMARY KEY,
  user_id TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  whatsapp_opt_in SMALLINT NOT NULL DEFAULT 1 CHECK (whatsapp_opt_in IN (0, 1)),
  sms_opt_in SMALLINT NOT NULL DEFAULT 1 CHECK (sms_opt_in IN (0, 1)),
  push_opt_in SMALLINT NOT NULL DEFAULT 1 CHECK (push_opt_in IN (0, 1)),
  quiet_hours_start TEXT DEFAULT '22:00',
  quiet_hours_end TEXT DEFAULT '07:00',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  clinic_id TEXT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'QUEUE',
  action_url TEXT,
  is_read SMALLINT NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- PHASE 6 & 10: EHR, Prescriptions, Documents, Sharing, AI, Teleconsult, ABDM, Labs, Pharmacy
CREATE TABLE IF NOT EXISTS prescriptions (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  appointment_id TEXT REFERENCES appointments(id),
  patient_id TEXT NOT NULL REFERENCES patients(id),
  doctor_id TEXT NOT NULL REFERENCES doctor_profiles(id),
  prescription_number TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT',
  current_version_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS prescription_versions (
  id TEXT PRIMARY KEY,
  prescription_id TEXT NOT NULL REFERENCES prescriptions(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  diagnosis TEXT NOT NULL,
  diagnosis_type TEXT NOT NULL DEFAULT 'PROVISIONAL',
  chief_complaints TEXT DEFAULT '',
  clinical_history TEXT DEFAULT '',
  examination_findings TEXT DEFAULT '',
  treatment_plan TEXT DEFAULT '',
  advice_and_precautions TEXT DEFAULT '',
  follow_up_instructions TEXT DEFAULT '',
  follow_up_date TEXT,
  correction_reason TEXT,
  void_reason TEXT,
  pdf_storage_path TEXT,
  document_checksum TEXT,
  verification_token TEXT UNIQUE,
  is_latest SMALLINT NOT NULL DEFAULT 1 CHECK (is_latest IN (0, 1)),
  finalized_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS prescription_medications (
  id TEXT PRIMARY KEY,
  version_id TEXT NOT NULL REFERENCES prescription_versions(id) ON DELETE CASCADE,
  medicine_name TEXT NOT NULL,
  generic_name TEXT DEFAULT '',
  dosage TEXT NOT NULL,
  route TEXT NOT NULL DEFAULT 'ORAL',
  frequency TEXT NOT NULL,
  duration TEXT NOT NULL,
  food_instructions TEXT NOT NULL DEFAULT 'AFTER_FOOD',
  additional_instructions TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS medical_documents (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  patient_id TEXT NOT NULL REFERENCES patients(id),
  appointment_id TEXT,
  title TEXT NOT NULL,
  document_type TEXT NOT NULL DEFAULT 'LAB_REPORT',
  file_storage_path TEXT NOT NULL,
  file_size_bytes INTEGER NOT NULL DEFAULT 0,
  mime_type TEXT NOT NULL DEFAULT 'application/pdf',
  document_checksum TEXT NOT NULL,
  notes TEXT DEFAULT '',
  uploaded_by_user_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS follow_up_records (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  patient_id TEXT NOT NULL,
  doctor_id TEXT NOT NULL,
  appointment_id TEXT,
  scheduled_date TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'SCHEDULED',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS referrals (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  patient_id TEXT NOT NULL,
  from_doctor_id TEXT NOT NULL,
  referred_to_specialty TEXT NOT NULL,
  referred_to_doctor_or_facility TEXT NOT NULL,
  clinical_reason TEXT NOT NULL,
  urgency TEXT NOT NULL DEFAULT 'ROUTINE',
  status TEXT NOT NULL DEFAULT 'ISSUED',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS medical_record_shares (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  share_token TEXT UNIQUE NOT NULL,
  recipient_name TEXT NOT NULL,
  categories_json TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  is_revoked SMALLINT NOT NULL DEFAULT 0 CHECK (is_revoked IN (0, 1)),
  view_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS record_access_logs (
  id TEXT PRIMARY KEY,
  share_id TEXT NOT NULL REFERENCES medical_record_shares(id) ON DELETE CASCADE,
  ip_address TEXT,
  user_agent TEXT,
  accessed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_consultation_drafts (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  appointment_id TEXT,
  doctor_id TEXT NOT NULL,
  patient_id TEXT,
  dictation_text TEXT NOT NULL,
  soap_json TEXT NOT NULL,
  missing_vitals_json TEXT NOT NULL DEFAULT '[]',
  differential_diagnoses_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'DRAFT',
  approved_by_doctor_id TEXT,
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_lab_report_extractions (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  patient_id TEXT,
  document_id TEXT,
  raw_text TEXT NOT NULL,
  extracted_metrics_json TEXT NOT NULL,
  confidence_score DOUBLE PRECISION NOT NULL DEFAULT 0.91,
  status TEXT NOT NULL DEFAULT 'DRAFT',
  verified_by_doctor_id TEXT,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS teleconsultation_rooms (
  id TEXT PRIMARY KEY,
  room_code TEXT UNIQUE NOT NULL,
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  appointment_id TEXT NOT NULL REFERENCES appointments(id),
  doctor_id TEXT NOT NULL,
  patient_id TEXT NOT NULL,
  doctor_token TEXT NOT NULL,
  patient_token TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'WAITING_ROOM',
  ice_servers_json TEXT NOT NULL,
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS abdm_integrations (
  id TEXT PRIMARY KEY,
  clinic_id TEXT UNIQUE NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  facility_id TEXT,
  hip_id TEXT,
  status TEXT NOT NULL DEFAULT 'SANDBOX_CONNECTED',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS abdm_consents (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  patient_id TEXT NOT NULL,
  abha_address TEXT NOT NULL,
  purpose_code TEXT NOT NULL DEFAULT 'CAREMGT',
  hi_types_json TEXT NOT NULL DEFAULT '["OPConsultation","DiagnosticReport","Prescription"]',
  status TEXT NOT NULL DEFAULT 'REQUESTED',
  expiry_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS diagnostic_laboratories (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  catalog_json TEXT NOT NULL,
  is_active SMALLINT NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))
);

CREATE TABLE IF NOT EXISTS diagnostic_lab_orders (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  patient_id TEXT NOT NULL,
  doctor_id TEXT NOT NULL,
  appointment_id TEXT,
  lab_code TEXT NOT NULL,
  barcode TEXT UNIQUE NOT NULL,
  tests_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ORDER_PLACED',
  result_pdf_url TEXT,
  result_summary_json TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pharmacy_partners (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  delivery_eta_mins INTEGER NOT NULL DEFAULT 45,
  is_active SMALLINT NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))
);

CREATE TABLE IF NOT EXISTS pharmacy_orders (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  patient_id TEXT NOT NULL,
  prescription_id TEXT,
  partner_code TEXT NOT NULL,
  items_json TEXT NOT NULL,
  total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  delivery_address TEXT,
  status TEXT NOT NULL DEFAULT 'ORDER_CREATED',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- PHASE 8: Subscriptions, GST Invoices, Webhooks
CREATE TABLE IF NOT EXISTS subscription_plans (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  monthly_price_inr NUMERIC(12, 2) NOT NULL,
  annual_price_inr NUMERIC(12, 2) NOT NULL,
  max_branches INTEGER NOT NULL,
  max_doctors INTEGER NOT NULL,
  max_staff INTEGER NOT NULL,
  max_monthly_appointments INTEGER NOT NULL,
  storage_limit_gb INTEGER NOT NULL,
  features_json TEXT NOT NULL,
  is_active SMALLINT NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))
);

CREATE TABLE IF NOT EXISTS clinic_subscriptions (
  id TEXT PRIMARY KEY,
  clinic_id TEXT UNIQUE NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL REFERENCES subscription_plans(id),
  billing_interval TEXT NOT NULL DEFAULT 'MONTHLY',
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  current_period_start TIMESTAMPTZ NOT NULL,
  current_period_end TIMESTAMPTZ NOT NULL,
  cancel_at_period_end SMALLINT NOT NULL DEFAULT 0 CHECK (cancel_at_period_end IN (0, 1)),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS billing_profiles (
  id TEXT PRIMARY KEY,
  clinic_id TEXT UNIQUE NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  legal_business_name TEXT NOT NULL,
  gstin TEXT,
  pan TEXT,
  place_of_supply TEXT NOT NULL DEFAULT '29',
  billing_address TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS subscription_payments (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL,
  billing_interval TEXT NOT NULL,
  razorpay_order_id TEXT UNIQUE NOT NULL,
  razorpay_payment_id TEXT,
  base_amount_inr NUMERIC(12, 2) NOT NULL,
  gst_amount_inr NUMERIC(12, 2) NOT NULL,
  total_amount_inr NUMERIC(12, 2) NOT NULL,
  status TEXT NOT NULL DEFAULT 'CREATED',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS subscription_invoices (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  payment_id TEXT NOT NULL REFERENCES subscription_payments(id),
  invoice_number TEXT UNIQUE NOT NULL,
  base_amount NUMERIC(12, 2) NOT NULL,
  cgst_amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  sgst_amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  igst_amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  total_amount NUMERIC(12, 2) NOT NULL,
  place_of_supply TEXT NOT NULL,
  pdf_path TEXT,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payment_webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS subscription_audit_logs (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL,
  actor_user_id TEXT,
  action TEXT NOT NULL,
  reason TEXT NOT NULL,
  details_json TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- PHASE 9: Home Healthcare Marketplace & Providers
CREATE TABLE IF NOT EXISTS healthcare_service_categories (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  icon_name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS healthcare_services (
  id TEXT PRIMARY KEY,
  category_code TEXT NOT NULL REFERENCES healthcare_service_categories(code),
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  base_price NUMERIC(12, 2) NOT NULL,
  duration_minutes INTEGER NOT NULL,
  sac_code TEXT NOT NULL DEFAULT '999312',
  checklist_json TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS healthcare_provider_profiles (
  id TEXT PRIMARY KEY,
  user_id TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  specialty TEXT NOT NULL,
  council_registration_number TEXT UNIQUE NOT NULL,
  qualification TEXT NOT NULL,
  experience_years INTEGER NOT NULL DEFAULT 5,
  city TEXT NOT NULL DEFAULT 'Bengaluru',
  service_radius_km INTEGER NOT NULL DEFAULT 10,
  postal_codes_json TEXT NOT NULL DEFAULT '["560038","560034","560102"]',
  payout_upi_id TEXT,
  bank_account_masked TEXT DEFAULT 'HDFC •••• 4821',
  verification_status TEXT NOT NULL DEFAULT 'DRAFT',
  rejection_reason TEXT,
  rating_avg DOUBLE PRECISION NOT NULL DEFAULT 4.8,
  rating_count INTEGER NOT NULL DEFAULT 0,
  daily_quota INTEGER NOT NULL DEFAULT 6,
  is_available SMALLINT NOT NULL DEFAULT 1 CHECK (is_available IN (0, 1)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS provider_credentials (
  id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL REFERENCES healthcare_provider_profiles(id) ON DELETE CASCADE,
  credential_type TEXT NOT NULL,
  file_name TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  verification_status TEXT NOT NULL DEFAULT 'PENDING',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS provider_services (
  id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL REFERENCES healthcare_provider_profiles(id) ON DELETE CASCADE,
  service_code TEXT NOT NULL REFERENCES healthcare_services(code),
  custom_price NUMERIC(12, 2),
  is_active SMALLINT NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  UNIQUE(provider_id, service_code)
);

CREATE TABLE IF NOT EXISTS provider_availability (
  id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL REFERENCES healthcare_provider_profiles(id) ON DELETE CASCADE,
  day_of_week INTEGER NOT NULL,
  start_time TEXT NOT NULL DEFAULT '09:00',
  end_time TEXT NOT NULL DEFAULT '18:00',
  is_available SMALLINT NOT NULL DEFAULT 1 CHECK (is_available IN (0, 1)),
  UNIQUE(provider_id, day_of_week)
);

CREATE TABLE IF NOT EXISTS home_visit_bookings (
  id TEXT PRIMARY KEY,
  booking_ref TEXT UNIQUE NOT NULL,
  patient_user_id TEXT NOT NULL REFERENCES users(id),
  patient_name TEXT NOT NULL,
  patient_phone TEXT NOT NULL,
  service_code TEXT NOT NULL REFERENCES healthcare_services(code),
  provider_id TEXT REFERENCES healthcare_provider_profiles(id),
  assignment_mode TEXT NOT NULL DEFAULT 'PATIENT_SELECTED',
  scheduled_date DATE NOT NULL,
  scheduled_time TEXT NOT NULL,
  postal_code TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT 'Bengaluru',
  street_address TEXT NOT NULL,
  distance_km DOUBLE PRECISION NOT NULL DEFAULT 5.2,
  service_fee NUMERIC(12, 2) NOT NULL,
  travel_charge NUMERIC(12, 2) NOT NULL,
  gst_amount NUMERIC(12, 2) NOT NULL,
  total_payable NUMERIC(12, 2) NOT NULL,
  platform_commission NUMERIC(12, 2) NOT NULL,
  provider_payout NUMERIC(12, 2) NOT NULL,
  arrival_otp TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'REQUESTED',
  cancellation_reason TEXT,
  refund_status TEXT DEFAULT 'NONE',
  settlement_status TEXT DEFAULT 'ESCROW_HELD',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS home_visit_status_history (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES home_visit_bookings(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor_user_id TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS home_visit_service_records (
  id TEXT PRIMARY KEY,
  booking_id TEXT UNIQUE NOT NULL REFERENCES home_visit_bookings(id) ON DELETE CASCADE,
  provider_id TEXT NOT NULL,
  vitals_json TEXT NOT NULL,
  observations TEXT NOT NULL,
  checklist_json TEXT NOT NULL,
  follow_up_recommendation TEXT,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS provider_reviews (
  id TEXT PRIMARY KEY,
  booking_id TEXT UNIQUE NOT NULL REFERENCES home_visit_bookings(id) ON DELETE CASCADE,
  provider_id TEXT NOT NULL REFERENCES healthcare_provider_profiles(id),
  patient_user_id TEXT NOT NULL,
  rating INTEGER NOT NULL,
  comment TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS provider_complaints (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES home_visit_bookings(id),
  user_id TEXT NOT NULL,
  subject TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN',
  resolution_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- PHASE 10 & 11: Platform Ops, Integrations, Feature Flags, Support, Marketing
CREATE TABLE IF NOT EXISTS platform_integrations (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  masked_key TEXT NOT NULL,
  is_active SMALLINT NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  last_sync_at TIMESTAMPTZ,
  health_status TEXT NOT NULL DEFAULT 'HEALTHY'
);

CREATE TABLE IF NOT EXISTS feature_flags (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  is_enabled SMALLINT NOT NULL DEFAULT 1 CHECK (is_enabled IN (0, 1)),
  rollout_pct INTEGER NOT NULL DEFAULT 100,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS platform_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  ticket_ref TEXT UNIQUE NOT NULL,
  user_id TEXT NOT NULL,
  clinic_id TEXT,
  role TEXT NOT NULL,
  subject TEXT NOT NULL,
  category TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'MEDIUM',
  status TEXT NOT NULL DEFAULT 'OPEN',
  description TEXT NOT NULL,
  admin_reply TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public_inquiries (
  id TEXT PRIMARY KEY,
  inquiry_type TEXT NOT NULL,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  clinic_name TEXT,
  city TEXT,
  message TEXT,
  status TEXT NOT NULL DEFAULT 'NEW',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS blog_posts (
  slug TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  excerpt TEXT NOT NULL,
  content_markdown TEXT NOT NULL,
  author_name TEXT NOT NULL,
  read_time_mins INTEGER NOT NULL DEFAULT 5,
  published_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- GAP RESOLUTION & PRODUCTION TABLES
CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  description TEXT NOT NULL,
  checksum TEXT,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pharmacy_inventory (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  medicine_name TEXT NOT NULL,
  generic_name TEXT,
  batch_no TEXT NOT NULL,
  expiry_date DATE NOT NULL,
  stock_qty INTEGER NOT NULL DEFAULT 0,
  reorder_level INTEGER NOT NULL DEFAULT 20,
  unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  schedule_class TEXT NOT NULL DEFAULT 'OTC',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(clinic_id, medicine_name, batch_no)
);

CREATE TABLE IF NOT EXISTS coupons (
  code TEXT PRIMARY KEY,
  description TEXT NOT NULL,
  discount_pct INTEGER NOT NULL,
  max_uses INTEGER NOT NULL DEFAULT 100,
  used_count INTEGER NOT NULL DEFAULT 0,
  is_active SMALLINT NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS signed_download_tokens (
  token TEXT PRIMARY KEY,
  resource_type TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  clinic_id TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- PRODUCTION MESSAGING, FCM, DEAD LETTER QUEUE & ARCHIVE TABLES
CREATE TABLE IF NOT EXISTS device_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform TEXT NOT NULL DEFAULT 'ANDROID',
  fcm_token TEXT UNIQUE NOT NULL,
  device_label TEXT,
  is_active SMALLINT NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  last_refreshed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS dead_letter_jobs (
  id TEXT PRIMARY KEY,
  queue_name TEXT NOT NULL,
  job_name TEXT NOT NULL,
  job_id TEXT NOT NULL,
  clinic_id TEXT,
  payload_json TEXT NOT NULL,
  error_message TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'FAILED_DLQ',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS dlt_templates (
  id TEXT PRIMARY KEY,
  template_code TEXT UNIQUE NOT NULL,
  dlt_template_id TEXT NOT NULL,
  sender_id TEXT NOT NULL DEFAULT 'SMRTCL',
  channel TEXT NOT NULL DEFAULT 'SMS',
  body_template TEXT NOT NULL,
  is_approved SMALLINT NOT NULL DEFAULT 0 CHECK (is_approved IN (0, 1)),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ATOMIC CONCURRENCY CONSTRAINTS & PERFORMANCE INDEXES
CREATE UNIQUE INDEX IF NOT EXISTS uq_appointments_active_slot
  ON appointments (doctor_id, appointment_date, appointment_time)
  WHERE booking_type = 'FIXED_SLOT' AND appointment_time IS NOT NULL AND status NOT IN ('CANCELLED', 'NO_SHOW');

CREATE UNIQUE INDEX IF NOT EXISTS uq_queue_entry_token_per_session
  ON queue_entries (session_id, token_number);

CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_ref_nonnull
  ON payment_records (clinic_id, payment_reference)
  WHERE payment_reference IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_sub_payments_rzp_pid
  ON subscription_payments (razorpay_payment_id)
  WHERE razorpay_payment_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_pg_appointments_clinic_date ON appointments (clinic_id, appointment_date);
CREATE INDEX IF NOT EXISTS idx_pg_appointments_patient ON appointments (patient_id, appointment_date DESC);
CREATE INDEX IF NOT EXISTS idx_pg_patients_clinic_name ON patients (clinic_id, full_name);
CREATE INDEX IF NOT EXISTS idx_pg_queue_entries_clinic_status ON queue_entries (clinic_id, doctor_id, queue_status);
CREATE INDEX IF NOT EXISTS idx_pg_inventory_expiry ON pharmacy_inventory (clinic_id, expiry_date);
CREATE INDEX IF NOT EXISTS idx_pg_audit_clinic_time ON audit_logs (clinic_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pg_notifications_user ON notifications (user_id, is_read, created_at DESC);
