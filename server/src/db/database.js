const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { AsyncLocalStorage } = require('async_hooks');
const env = require('../config/env');
const {
  getActiveDatabaseUrl,
  getPgPool,
  translateSqlForPg,
  sanitizePgParams,
  applyTenantSettings,
  withPgTransaction,
} = require('./pgClient');

const tenantStorage = new AsyncLocalStorage();
let sqliteInstance = null;
let sqliteDbPath = '';

function isPostgresEngine() {
  return Boolean(getActiveDatabaseUrl());
}

function getTenantContext() {
  return tenantStorage.getStore() || { clinicId: '', userId: '', role: 'PUBLIC', bypassRls: false, txClient: null };
}

function setRequestTenantContext(partial = {}) {
  const store = tenantStorage.getStore();
  if (store) {
    Object.assign(store, partial);
  }
}

function runWithTenantContext(ctx, fn) {
  const parent = tenantStorage.getStore() || {};
  return tenantStorage.run({
    clinicId: ctx.clinicId !== undefined ? ctx.clinicId : (parent.clinicId || ''),
    userId: ctx.userId !== undefined ? ctx.userId : (parent.userId || ''),
    role: ctx.role !== undefined ? ctx.role : (parent.role || 'PUBLIC'),
    bypassRls: ctx.bypassRls !== undefined ? Boolean(ctx.bypassRls) : Boolean(parent.bypassRls),
    txClient: ctx.txClient !== undefined ? ctx.txClient : (parent.txClient || null),
  }, fn);
}

function withSystemRlsBypass(fn) {
  return runWithTenantContext({ bypassRls: true }, fn);
}

function ensureDirs() {
  const activeSqlitePath = process.env.DB_PATH || env.DB_PATH;
  const dirs = [
    path.dirname(activeSqlitePath),
    env.STORAGE_DIR,
    path.join(env.STORAGE_DIR, 'documents'),
    path.join(env.STORAGE_DIR, 'prescriptions'),
    path.join(env.STORAGE_DIR, 'invoices'),
    path.join(env.STORAGE_DIR, 'receipts'),
  ];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

function createPgHandle(boundClient = null) {
  const executeQuery = async (sql, params) => {
    const pgSql = translateSqlForPg(sql);
    const cleanParams = sanitizePgParams(params);
    const ctx = getTenantContext();
    const activeTxClient = boundClient || ctx.txClient;

    if (activeTxClient) {
      return activeTxClient.query(pgSql, cleanParams);
    }

    const p = getPgPool();
    if (!p) throw new Error('PostgreSQL connection pool unavailable');
    const client = await p.connect();
    try {
      await client.query('BEGIN');
      await applyTenantSettings(client, ctx);
      const res = await client.query(pgSql, cleanParams);
      await client.query('COMMIT');
      return res;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch (_) {
        // ignore rollback error
      }
      throw err;
    } finally {
      client.release();
    }
  };

  return {
    engine: 'postgres',
    prepare(sql) {
      return {
        async get(...params) {
          const res = await executeQuery(sql, params);
          return res.rows[0];
        },
        async all(...params) {
          const res = await executeQuery(sql, params);
          return res.rows;
        },
        async run(...params) {
          const res = await executeQuery(sql, params);
          return { changes: res.rowCount || 0, rows: res.rows || [] };
        },
      };
    },
    async exec(sql) {
      const ctx = getTenantContext();
      const activeTxClient = boundClient || ctx.txClient;
      if (activeTxClient) {
        await activeTxClient.query(sql);
        return;
      }
      const p = getPgPool();
      await p.query(sql);
    },
  };
}

function getSqliteRaw() {
  if (!env.IS_DEMO_ENV && process.env.ALLOW_SQLITE_FALLBACK !== 'true') {
    throw new Error('SQLite runtime is strictly disabled in production; configure PostgreSQL DATABASE_URL.');
  }
  const activeDbPath = process.env.DB_PATH || env.DB_PATH;
  if (sqliteInstance && sqliteDbPath === activeDbPath) return sqliteInstance;
  if (sqliteInstance) {
    try {
      sqliteInstance.close();
    } catch (_) {
      // ignore close
    }
    sqliteInstance = null;
  }
  ensureDirs();
  // Lazy-load node:sqlite strictly for approved non-production dev/test fallback
  const { DatabaseSync } = require('node:sqlite');
  sqliteInstance = new DatabaseSync(activeDbPath);
  sqliteInstance.exec('PRAGMA journal_mode = WAL;');
  sqliteInstance.exec('PRAGMA foreign_keys = ON;');
  sqliteInstance.exec('PRAGMA busy_timeout = 5000;');
  sqliteDbPath = activeDbPath;
  initSqliteSchema(sqliteInstance);
  return sqliteInstance;
}

function createSqliteAsyncHandle() {
  const raw = getSqliteRaw();
  return {
    engine: 'sqlite',
    raw,
    prepare(sql) {
      const stmt = raw.prepare(sql);
      return {
        async get(...params) {
          return stmt.get(...params.map((p) => (p === undefined ? null : p)));
        },
        async all(...params) {
          return stmt.all(...params.map((p) => (p === undefined ? null : p)));
        },
        async run(...params) {
          return stmt.run(...params.map((p) => (p === undefined ? null : p)));
        },
      };
    },
    async exec(sql) {
      return raw.exec(sql);
    },
  };
}

function getDb() {
  ensureDirs();
  if (isPostgresEngine()) {
    const ctx = getTenantContext();
    return createPgHandle(ctx.txClient || null);
  }
  return createSqliteAsyncHandle();
}

// For serial numbers held in a platform-wide UNIQUE column: row-level security would otherwise
// count only the current clinic's rows. Call inside withTransaction; the lock serialises callers.
async function countRowsAcrossTenants(tx, table) {
  const countSql = `SELECT COUNT(*) as c FROM ${table}`;
  if (!isPostgresEngine()) return Number((await tx.prepare(countSql).get()).c);
  await tx.prepare('SELECT pg_advisory_xact_lock(hashtext(?))').get(table);
  const previous = (await tx.prepare("SELECT current_setting('app.bypass_rls', true) as v").get()).v;
  await tx.prepare("SELECT set_config('app.bypass_rls', 'true', true)").get();
  const { c } = await tx.prepare(countSql).get();
  await tx.prepare("SELECT set_config('app.bypass_rls', ?, true)").get(previous || 'false');
  return Number(c);
}

function uuid() {
  return crypto.randomUUID();
}

function generateSchid() {
  const year = new Date().getFullYear();
  const rnd = crypto.randomInt(100000, 999999);
  const tag = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `SCH-${year}-${rnd}-${tag}`;
}

function nowIso() {
  return new Date().toISOString();
}

function todayDateStr() {
  return new Date().toISOString().slice(0, 10);
}

async function withTransaction(fn) {
  if (isPostgresEngine()) {
    const ctx = getTenantContext();
    if (ctx.txClient) {
      // Re-use active outer transaction
      return fn(createPgHandle(ctx.txClient));
    }
    return withPgTransaction(async (client) => {
      return runWithTenantContext({ txClient: client }, () => fn(createPgHandle(client)));
    }, ctx);
  }

  const db = createSqliteAsyncHandle();
  const raw = db.raw;
  if (raw.__inTx) {
    return fn(db);
  }
  raw.__inTx = true;
  raw.exec('BEGIN IMMEDIATE;');
  try {
    const result = await fn(db);
    raw.exec('COMMIT;');
    raw.__inTx = false;
    return result;
  } catch (err) {
    raw.__inTx = false;
    try {
      raw.exec('ROLLBACK;');
    } catch (_) {
      // ignore rollback error
    }
    throw err;
  }
}

function initSqliteSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      phone_number TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE,
      password_hash TEXT,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'PATIENT',
      language_pref TEXT NOT NULL DEFAULT 'en',
      theme_pref TEXT NOT NULL DEFAULT 'system',
      mfa_enabled INTEGER NOT NULL DEFAULT 0,
      email_verified INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      is_verified INTEGER NOT NULL DEFAULT 1,
      is_suspended INTEGER NOT NULL DEFAULT 0,
      suspension_reason TEXT,
      dpdp_consent_accepted INTEGER NOT NULL DEFAULT 0,
      dpdp_consent_at TEXT,
      last_login_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS roles (
      id TEXT PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      description TEXT,
      is_system_role INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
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
      latitude REAL,
      longitude REAL,
      logo_url TEXT,
      brand_color TEXT DEFAULT '#00875F',
      rx_header_note TEXT,
      verification_status TEXT NOT NULL DEFAULT 'DRAFT',
      rejection_reason TEXT,
      suspension_reason TEXT,
      is_active INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS clinic_memberships (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role_id TEXT NOT NULL REFERENCES roles(id),
      branch_id TEXT,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      custom_permissions_json TEXT DEFAULT '[]',
      created_at TEXT NOT NULL,
      UNIQUE(clinic_id, user_id, role_id)
    );

    CREATE TABLE IF NOT EXISTS otp_verifications (
      id TEXT PRIMARY KEY,
      phone_number TEXT NOT NULL,
      otp_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      resend_available_at TEXT NOT NULL,
      attempt_count INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 3,
      is_verified INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS jwt_blacklist (
      jti TEXT PRIMARY KEY,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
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
      created_at TEXT NOT NULL
    );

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
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS clinic_verification_history (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      admin_user_id TEXT,
      from_status TEXT,
      to_status TEXT NOT NULL,
      reason TEXT,
      admin_notes TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS clinic_correction_requests (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      admin_user_id TEXT,
      field_name TEXT NOT NULL,
      comments TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'OPEN',
      resolution_notes TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS clinic_branches (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      is_main_branch INTEGER NOT NULL DEFAULT 0,
      phone TEXT,
      email TEXT,
      address TEXT NOT NULL,
      city TEXT NOT NULL,
      state TEXT NOT NULL,
      postal_code TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      operating_status TEXT NOT NULL DEFAULT 'OPEN',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS clinic_branch_schedules (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL REFERENCES clinic_branches(id) ON DELETE CASCADE,
      day_of_week INTEGER NOT NULL,
      opening_time TEXT NOT NULL,
      closing_time TEXT NOT NULL,
      break_start_time TEXT,
      break_end_time TEXT,
      is_closed INTEGER NOT NULL DEFAULT 0,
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
      consultation_fee REAL NOT NULL DEFAULT 500,
      teleconsult_fee REAL NOT NULL DEFAULT 400,
      consultation_duration_minutes INTEGER NOT NULL DEFAULT 15,
      bio TEXT,
      languages_json TEXT DEFAULT '["English","Hindi"]',
      rating_avg REAL NOT NULL DEFAULT 4.8,
      rating_count INTEGER NOT NULL DEFAULT 0,
      verification_status TEXT NOT NULL DEFAULT 'PENDING',
      rejection_reason TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      is_available_now INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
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
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS doctor_verification_history (
      id TEXT PRIMARY KEY,
      doctor_profile_id TEXT NOT NULL REFERENCES doctor_profiles(id) ON DELETE CASCADE,
      admin_user_id TEXT,
      from_status TEXT,
      to_status TEXT NOT NULL,
      reason TEXT,
      admin_notes TEXT,
      created_at TEXT NOT NULL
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
      is_available INTEGER NOT NULL DEFAULT 1
    );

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
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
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
      is_minor INTEGER NOT NULL DEFAULT 0,
      guardian_consent_signed INTEGER NOT NULL DEFAULT 0,
      guardian_name TEXT,
      guardian_consent_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS appointments (
      id TEXT PRIMARY KEY,
      booking_ref TEXT UNIQUE NOT NULL,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      branch_id TEXT NOT NULL REFERENCES clinic_branches(id),
      doctor_id TEXT NOT NULL REFERENCES doctor_profiles(id),
      patient_id TEXT NOT NULL REFERENCES patients(id),
      dependent_id TEXT REFERENCES patient_dependents(id),
      appointment_date TEXT NOT NULL,
      appointment_time TEXT,
      booking_type TEXT NOT NULL DEFAULT 'FIXED_SLOT',
      appointment_source TEXT NOT NULL DEFAULT 'ONLINE',
      is_teleconsultation INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'CONFIRMED',
      consultation_fee REAL NOT NULL DEFAULT 500,
      chief_complaint TEXT,
      appointment_notes TEXT,
      cancellation_reason TEXT,
      checked_in_at TEXT,
      completed_at TEXT,
      created_by_user_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS consultation_notes (
      id TEXT PRIMARY KEY,
      appointment_id TEXT UNIQUE NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
      clinic_id TEXT NOT NULL,
      doctor_id TEXT NOT NULL,
      patient_id TEXT NOT NULL,
      vitals_json TEXT DEFAULT '{}',
      symptoms TEXT DEFAULT '',
      clinical_notes TEXT DEFAULT '',
      diagnosis_summary TEXT DEFAULT '',
      icd10_code TEXT DEFAULT '',
      follow_up_date TEXT,
      follow_up_notes TEXT DEFAULT '',
      is_draft INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payment_records (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      patient_id TEXT NOT NULL REFERENCES patients(id),
      appointment_id TEXT REFERENCES appointments(id),
      receipt_number TEXT UNIQUE NOT NULL,
      amount REAL NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'UPI',
      payment_status TEXT NOT NULL DEFAULT 'COMPLETED',
      payment_reference TEXT,
      notes TEXT,
      recorded_by_user_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payment_adjustments (
      id TEXT PRIMARY KEY,
      payment_record_id TEXT NOT NULL REFERENCES payment_records(id) ON DELETE CASCADE,
      adjustment_type TEXT NOT NULL,
      adjustment_amount REAL NOT NULL,
      reason TEXT NOT NULL,
      authorized_by_user_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS clinic_expenses (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      branch_id TEXT,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      amount REAL NOT NULL,
      expense_date TEXT NOT NULL,
      notes TEXT,
      recorded_by_user_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS queue_policies (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      branch_id TEXT NOT NULL REFERENCES clinic_branches(id) ON DELETE CASCADE,
      doctor_id TEXT NOT NULL REFERENCES doctor_profiles(id) ON DELETE CASCADE,
      allow_live_queue INTEGER NOT NULL DEFAULT 1,
      allow_walk_ins INTEGER NOT NULL DEFAULT 1,
      max_daily_capacity INTEGER NOT NULL DEFAULT 60,
      avg_consultation_minutes INTEGER NOT NULL DEFAULT 15,
      grace_period_minutes INTEGER NOT NULL DEFAULT 15,
      auto_call_next INTEGER NOT NULL DEFAULT 0,
      min_advance_booking_hours INTEGER NOT NULL DEFAULT 1,
      max_advance_booking_days INTEGER NOT NULL DEFAULT 30,
      walk_in_ratio_pct INTEGER NOT NULL DEFAULT 40,
      slot_ratio_pct INTEGER NOT NULL DEFAULT 60,
      patient_convenience_fee_inr REAL NOT NULL DEFAULT 0,
      UNIQUE(clinic_id, branch_id, doctor_id)
    );

    CREATE TABLE IF NOT EXISTS queue_sessions (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL,
      branch_id TEXT NOT NULL,
      doctor_id TEXT NOT NULL,
      session_date TEXT NOT NULL,
      is_paused INTEGER NOT NULL DEFAULT 0,
      pause_reason TEXT,
      doctor_delay_minutes INTEGER NOT NULL DEFAULT 0,
      delay_reason TEXT,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      created_at TEXT NOT NULL,
      UNIQUE(clinic_id, branch_id, doctor_id, session_date)
    );

    CREATE TABLE IF NOT EXISTS queue_token_counters (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL,
      branch_id TEXT NOT NULL,
      doctor_id TEXT NOT NULL,
      counter_date TEXT NOT NULL,
      prefix TEXT NOT NULL DEFAULT 'A',
      current_counter INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      UNIQUE(clinic_id, branch_id, doctor_id, counter_date)
    );

    CREATE TABLE IF NOT EXISTS queue_entries (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES queue_sessions(id) ON DELETE CASCADE,
      clinic_id TEXT NOT NULL,
      branch_id TEXT NOT NULL,
      doctor_id TEXT NOT NULL,
      appointment_id TEXT UNIQUE NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
      patient_id TEXT NOT NULL REFERENCES patients(id),
      token_number TEXT NOT NULL,
      token_sequence INTEGER NOT NULL,
      booking_type TEXT NOT NULL,
      queue_status TEXT NOT NULL DEFAULT 'WAITING',
      journey_stage TEXT NOT NULL DEFAULT 'WAITING_AT_HOME',
      priority_flag INTEGER NOT NULL DEFAULT 0,
      priority_reason TEXT,
      priority_assigned_by_id TEXT,
      estimated_wait_minutes INTEGER NOT NULL DEFAULT 15,
      issued_at TEXT NOT NULL,
      called_at TEXT,
      consultation_started_at TEXT,
      completed_at TEXT,
      cancelled_at TEXT
    );

    CREATE TABLE IF NOT EXISTS queue_state_history (
      id TEXT PRIMARY KEY,
      queue_entry_id TEXT NOT NULL REFERENCES queue_entries(id) ON DELETE CASCADE,
      actor_user_id TEXT,
      from_status TEXT,
      to_status TEXT NOT NULL,
      reason TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS queue_pause_history (
      id TEXT PRIMARY KEY,
      queue_session_id TEXT NOT NULL REFERENCES queue_sessions(id) ON DELETE CASCADE,
      actor_user_id TEXT,
      pause_reason TEXT,
      paused_at TEXT NOT NULL,
      resumed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS traffic_route_snapshots (
      id TEXT PRIMARY KEY,
      cache_key_hash TEXT UNIQUE NOT NULL,
      origin_lat REAL NOT NULL,
      origin_lng REAL NOT NULL,
      dest_lat REAL NOT NULL,
      dest_lng REAL NOT NULL,
      distance_km REAL NOT NULL,
      duration_seconds INTEGER NOT NULL,
      traffic_condition TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'FALLBACK_ESTIMATE',
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS departure_recommendations (
      id TEXT PRIMARY KEY,
      appointment_id TEXT UNIQUE NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
      patient_id TEXT NOT NULL,
      origin_lat REAL,
      origin_lng REAL,
      origin_address TEXT,
      arrival_buffer_minutes INTEGER NOT NULL DEFAULT 15,
      traffic_duration_seconds INTEGER NOT NULL,
      traffic_condition TEXT NOT NULL,
      traffic_source TEXT NOT NULL,
      expected_turn_at TEXT NOT NULL,
      recommended_departure_at TEXT NOT NULL,
      status_code TEXT NOT NULL,
      confidence TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS delay_event_logs (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL,
      doctor_id TEXT NOT NULL,
      branch_id TEXT,
      delay_minutes INTEGER NOT NULL,
      reason TEXT NOT NULL,
      created_by_user_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS automation_settings (
      id TEXT PRIMARY KEY,
      clinic_id TEXT UNIQUE NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      reminders_enabled INTEGER NOT NULL DEFAULT 1,
      reminder_intervals_json TEXT NOT NULL DEFAULT '[24, 2, 0]',
      queue_alerts_enabled INTEGER NOT NULL DEFAULT 1,
      turn_approaching_threshold INTEGER NOT NULL DEFAULT 3,
      delay_alerts_enabled INTEGER NOT NULL DEFAULT 1,
      delay_threshold_minutes INTEGER NOT NULL DEFAULT 10,
      traffic_departure_enabled INTEGER NOT NULL DEFAULT 1,
      default_arrival_buffer_minutes INTEGER NOT NULL DEFAULT 15,
      whatsapp_enabled INTEGER NOT NULL DEFAULT 1,
      sms_enabled INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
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
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notification_preferences (
      id TEXT PRIMARY KEY,
      user_id TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      whatsapp_opt_in INTEGER NOT NULL DEFAULT 1,
      sms_opt_in INTEGER NOT NULL DEFAULT 1,
      push_opt_in INTEGER NOT NULL DEFAULT 1,
      quiet_hours_start TEXT DEFAULT '22:00',
      quiet_hours_end TEXT DEFAULT '07:00',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      clinic_id TEXT,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'QUEUE',
      action_url TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS prescriptions (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL,
      appointment_id TEXT REFERENCES appointments(id),
      patient_id TEXT NOT NULL REFERENCES patients(id),
      doctor_id TEXT NOT NULL REFERENCES doctor_profiles(id),
      prescription_number TEXT UNIQUE NOT NULL,
      status TEXT NOT NULL DEFAULT 'DRAFT',
      current_version_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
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
      is_latest INTEGER NOT NULL DEFAULT 1,
      finalized_at TEXT,
      created_at TEXT NOT NULL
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
      clinic_id TEXT NOT NULL,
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
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS follow_up_records (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL,
      patient_id TEXT NOT NULL,
      doctor_id TEXT NOT NULL,
      appointment_id TEXT,
      scheduled_date TEXT NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'SCHEDULED',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS referrals (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL,
      patient_id TEXT NOT NULL,
      from_doctor_id TEXT NOT NULL,
      referred_to_specialty TEXT NOT NULL,
      referred_to_doctor_or_facility TEXT NOT NULL,
      clinical_reason TEXT NOT NULL,
      urgency TEXT NOT NULL DEFAULT 'ROUTINE',
      status TEXT NOT NULL DEFAULT 'ISSUED',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS medical_record_shares (
      id TEXT PRIMARY KEY,
      patient_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      share_token TEXT UNIQUE NOT NULL,
      recipient_name TEXT NOT NULL,
      categories_json TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      is_revoked INTEGER NOT NULL DEFAULT 0,
      view_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS record_access_logs (
      id TEXT PRIMARY KEY,
      share_id TEXT NOT NULL REFERENCES medical_record_shares(id) ON DELETE CASCADE,
      ip_address TEXT,
      user_agent TEXT,
      accessed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_consultation_drafts (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL,
      appointment_id TEXT,
      doctor_id TEXT NOT NULL,
      patient_id TEXT,
      dictation_text TEXT NOT NULL,
      soap_json TEXT NOT NULL,
      missing_vitals_json TEXT NOT NULL DEFAULT '[]',
      differential_diagnoses_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'DRAFT',
      approved_by_doctor_id TEXT,
      approved_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_lab_report_extractions (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL,
      patient_id TEXT,
      document_id TEXT,
      raw_text TEXT NOT NULL,
      extracted_metrics_json TEXT NOT NULL,
      confidence_score REAL NOT NULL DEFAULT 0.91,
      status TEXT NOT NULL DEFAULT 'DRAFT',
      verified_by_doctor_id TEXT,
      verified_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS teleconsultation_rooms (
      id TEXT PRIMARY KEY,
      room_code TEXT UNIQUE NOT NULL,
      clinic_id TEXT NOT NULL,
      appointment_id TEXT NOT NULL REFERENCES appointments(id),
      doctor_id TEXT NOT NULL,
      patient_id TEXT NOT NULL,
      doctor_token TEXT NOT NULL,
      patient_token TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'WAITING_ROOM',
      ice_servers_json TEXT NOT NULL,
      started_at TEXT,
      ended_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS abdm_integrations (
      id TEXT PRIMARY KEY,
      clinic_id TEXT UNIQUE NOT NULL,
      facility_id TEXT,
      hip_id TEXT,
      status TEXT NOT NULL DEFAULT 'SANDBOX_CONNECTED',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS abdm_consents (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL,
      patient_id TEXT NOT NULL,
      abha_address TEXT NOT NULL,
      purpose_code TEXT NOT NULL DEFAULT 'CAREMGT',
      hi_types_json TEXT NOT NULL DEFAULT '["OPConsultation","DiagnosticReport","Prescription"]',
      status TEXT NOT NULL DEFAULT 'REQUESTED',
      expiry_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS diagnostic_laboratories (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      catalog_json TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS diagnostic_lab_orders (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL,
      patient_id TEXT NOT NULL,
      doctor_id TEXT NOT NULL,
      appointment_id TEXT,
      lab_code TEXT NOT NULL,
      barcode TEXT UNIQUE NOT NULL,
      tests_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ORDER_PLACED',
      result_pdf_url TEXT,
      result_summary_json TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pharmacy_partners (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      delivery_eta_mins INTEGER NOT NULL DEFAULT 45,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS pharmacy_orders (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL,
      patient_id TEXT NOT NULL,
      prescription_id TEXT,
      partner_code TEXT NOT NULL,
      items_json TEXT NOT NULL,
      total_amount REAL NOT NULL DEFAULT 0,
      delivery_address TEXT,
      status TEXT NOT NULL DEFAULT 'ORDER_CREATED',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS subscription_plans (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      monthly_price_inr REAL NOT NULL,
      annual_price_inr REAL NOT NULL,
      max_branches INTEGER NOT NULL,
      max_doctors INTEGER NOT NULL,
      max_staff INTEGER NOT NULL,
      max_monthly_appointments INTEGER NOT NULL,
      storage_limit_gb INTEGER NOT NULL,
      features_json TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS clinic_subscriptions (
      id TEXT PRIMARY KEY,
      clinic_id TEXT UNIQUE NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      plan_id TEXT NOT NULL REFERENCES subscription_plans(id),
      billing_interval TEXT NOT NULL DEFAULT 'MONTHLY',
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      current_period_start TEXT NOT NULL,
      current_period_end TEXT NOT NULL,
      cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS billing_profiles (
      id TEXT PRIMARY KEY,
      clinic_id TEXT UNIQUE NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      legal_business_name TEXT NOT NULL,
      gstin TEXT,
      pan TEXT,
      place_of_supply TEXT NOT NULL DEFAULT '29',
      billing_address TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS subscription_payments (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL,
      plan_id TEXT NOT NULL,
      billing_interval TEXT NOT NULL,
      razorpay_order_id TEXT UNIQUE NOT NULL,
      razorpay_payment_id TEXT,
      base_amount_inr REAL NOT NULL,
      gst_amount_inr REAL NOT NULL,
      total_amount_inr REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'CREATED',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS subscription_invoices (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL,
      payment_id TEXT NOT NULL REFERENCES subscription_payments(id),
      invoice_number TEXT UNIQUE NOT NULL,
      base_amount REAL NOT NULL,
      cgst_amount REAL NOT NULL DEFAULT 0,
      sgst_amount REAL NOT NULL DEFAULT 0,
      igst_amount REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL,
      place_of_supply TEXT NOT NULL,
      pdf_path TEXT,
      issued_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payment_webhook_events (
      event_id TEXT PRIMARY KEY,
      event_type TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      processed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS subscription_audit_logs (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL,
      actor_user_id TEXT,
      action TEXT NOT NULL,
      reason TEXT NOT NULL,
      details_json TEXT,
      created_at TEXT NOT NULL
    );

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
      base_price REAL NOT NULL,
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
      rating_avg REAL NOT NULL DEFAULT 4.8,
      rating_count INTEGER NOT NULL DEFAULT 0,
      daily_quota INTEGER NOT NULL DEFAULT 6,
      is_available INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS provider_credentials (
      id TEXT PRIMARY KEY,
      provider_id TEXT NOT NULL REFERENCES healthcare_provider_profiles(id) ON DELETE CASCADE,
      credential_type TEXT NOT NULL,
      file_name TEXT NOT NULL,
      storage_path TEXT NOT NULL,
      verification_status TEXT NOT NULL DEFAULT 'PENDING',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS provider_services (
      id TEXT PRIMARY KEY,
      provider_id TEXT NOT NULL REFERENCES healthcare_provider_profiles(id) ON DELETE CASCADE,
      service_code TEXT NOT NULL REFERENCES healthcare_services(code),
      custom_price REAL,
      is_active INTEGER NOT NULL DEFAULT 1,
      UNIQUE(provider_id, service_code)
    );

    CREATE TABLE IF NOT EXISTS provider_availability (
      id TEXT PRIMARY KEY,
      provider_id TEXT NOT NULL REFERENCES healthcare_provider_profiles(id) ON DELETE CASCADE,
      day_of_week INTEGER NOT NULL,
      start_time TEXT NOT NULL DEFAULT '09:00',
      end_time TEXT NOT NULL DEFAULT '18:00',
      is_available INTEGER NOT NULL DEFAULT 1,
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
      scheduled_date TEXT NOT NULL,
      scheduled_time TEXT NOT NULL,
      postal_code TEXT NOT NULL,
      city TEXT NOT NULL DEFAULT 'Bengaluru',
      street_address TEXT NOT NULL,
      distance_km REAL NOT NULL DEFAULT 5.2,
      service_fee REAL NOT NULL,
      travel_charge REAL NOT NULL,
      gst_amount REAL NOT NULL,
      total_payable REAL NOT NULL,
      platform_commission REAL NOT NULL,
      provider_payout REAL NOT NULL,
      arrival_otp TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'REQUESTED',
      cancellation_reason TEXT,
      refund_status TEXT DEFAULT 'NONE',
      settlement_status TEXT DEFAULT 'ESCROW_HELD',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS home_visit_status_history (
      id TEXT PRIMARY KEY,
      booking_id TEXT NOT NULL REFERENCES home_visit_bookings(id) ON DELETE CASCADE,
      from_status TEXT,
      to_status TEXT NOT NULL,
      actor_user_id TEXT,
      notes TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS home_visit_service_records (
      id TEXT PRIMARY KEY,
      booking_id TEXT UNIQUE NOT NULL REFERENCES home_visit_bookings(id) ON DELETE CASCADE,
      provider_id TEXT NOT NULL,
      vitals_json TEXT NOT NULL,
      observations TEXT NOT NULL,
      checklist_json TEXT NOT NULL,
      follow_up_recommendation TEXT,
      completed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS provider_reviews (
      id TEXT PRIMARY KEY,
      booking_id TEXT UNIQUE NOT NULL REFERENCES home_visit_bookings(id) ON DELETE CASCADE,
      provider_id TEXT NOT NULL REFERENCES healthcare_provider_profiles(id),
      patient_user_id TEXT NOT NULL,
      rating INTEGER NOT NULL,
      comment TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS provider_complaints (
      id TEXT PRIMARY KEY,
      booking_id TEXT NOT NULL REFERENCES home_visit_bookings(id),
      user_id TEXT NOT NULL,
      subject TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'OPEN',
      resolution_notes TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS platform_integrations (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      masked_key TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      last_sync_at TEXT,
      health_status TEXT NOT NULL DEFAULT 'HEALTHY'
    );

    CREATE TABLE IF NOT EXISTS feature_flags (
      key TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      is_enabled INTEGER NOT NULL DEFAULT 1,
      rollout_pct INTEGER NOT NULL DEFAULT 100,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS platform_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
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
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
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
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS blog_posts (
      slug TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      excerpt TEXT NOT NULL,
      content_markdown TEXT NOT NULL,
      author_name TEXT NOT NULL,
      read_time_mins INTEGER NOT NULL DEFAULT 5,
      published_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      description TEXT NOT NULL,
      checksum TEXT,
      applied_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pharmacy_inventory (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      medicine_name TEXT NOT NULL,
      generic_name TEXT,
      batch_no TEXT NOT NULL,
      expiry_date TEXT NOT NULL,
      stock_qty INTEGER NOT NULL DEFAULT 0,
      reorder_level INTEGER NOT NULL DEFAULT 20,
      unit_price REAL NOT NULL DEFAULT 0,
      schedule_class TEXT NOT NULL DEFAULT 'OTC',
      updated_at TEXT NOT NULL,
      UNIQUE(clinic_id, medicine_name, batch_no)
    );

    CREATE TABLE IF NOT EXISTS coupons (
      code TEXT PRIMARY KEY,
      description TEXT NOT NULL,
      discount_pct INTEGER NOT NULL,
      max_uses INTEGER NOT NULL DEFAULT 100,
      used_count INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS signed_download_tokens (
      token TEXT PRIMARY KEY,
      resource_type TEXT NOT NULL,
      resource_id TEXT NOT NULL,
      clinic_id TEXT,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS device_tokens (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      platform TEXT NOT NULL DEFAULT 'ANDROID',
      fcm_token TEXT UNIQUE NOT NULL,
      device_label TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      last_refreshed_at TEXT NOT NULL,
      created_at TEXT NOT NULL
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
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS dlt_templates (
      id TEXT PRIMARY KEY,
      template_code TEXT UNIQUE NOT NULL,
      dlt_template_id TEXT NOT NULL,
      sender_id TEXT NOT NULL DEFAULT 'SMRTCL',
      channel TEXT NOT NULL DEFAULT 'SMS',
      body_template TEXT NOT NULL,
      is_approved INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS uq_appointments_active_slot
      ON appointments (doctor_id, appointment_date, appointment_time)
      WHERE booking_type = 'FIXED_SLOT' AND appointment_time IS NOT NULL AND status NOT IN ('CANCELLED', 'NO_SHOW');
    CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_ref_nonnull
      ON payment_records (clinic_id, payment_reference)
      WHERE payment_reference IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS uq_queue_entry_token_per_session
      ON queue_entries (session_id, token_sequence);
  `);
}

module.exports = {
  isPostgresEngine,
  getTenantContext,
  setRequestTenantContext,
  runWithTenantContext,
  withSystemRlsBypass,
  getDb,
  withTransaction,
  uuid,
  generateSchid,
  countRowsAcrossTenants,
  nowIso,
  todayDateStr,
};
