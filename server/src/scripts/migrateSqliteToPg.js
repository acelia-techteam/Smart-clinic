const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const env = require('../config/env');
const { getPgPool, closePgPool } = require('../db/pgClient');
const { runPgMigrations } = require('../db/migrate');

// Dependency-ordered list of tables to migrate from SQLite WAL to PostgreSQL 18.6
const MIGRATION_TABLES = [
  'users',
  'roles',
  'permissions',
  'role_permissions',
  'clinics',
  'clinic_branches',
  'clinic_branch_schedules',
  'clinic_memberships',
  'clinic_documents',
  'clinic_verification_history',
  'clinic_correction_requests',
  'doctor_profiles',
  'doctor_credentials',
  'doctor_verification_history',
  'doctor_schedules',
  'patients',
  'patient_dependents',
  'appointments',
  'consultation_notes',
  'payment_records',
  'payment_adjustments',
  'clinic_expenses',
  'queue_policies',
  'queue_sessions',
  'queue_token_counters',
  'queue_entries',
  'queue_state_history',
  'queue_pause_history',
  'traffic_route_snapshots',
  'departure_recommendations',
  'delay_event_logs',
  'automation_settings',
  'automation_job_logs',
  'notification_preferences',
  'notifications',
  'prescriptions',
  'prescription_versions',
  'prescription_medications',
  'medical_documents',
  'follow_up_records',
  'referrals',
  'medical_record_shares',
  'record_access_logs',
  'ai_consultation_drafts',
  'ai_lab_report_extractions',
  'teleconsultation_rooms',
  'abdm_integrations',
  'abdm_consents',
  'diagnostic_laboratories',
  'diagnostic_lab_orders',
  'pharmacy_partners',
  'pharmacy_orders',
  'subscription_plans',
  'clinic_subscriptions',
  'billing_profiles',
  'subscription_payments',
  'subscription_invoices',
  'payment_webhook_events',
  'subscription_audit_logs',
  'healthcare_service_categories',
  'healthcare_services',
  'healthcare_provider_profiles',
  'provider_credentials',
  'provider_services',
  'provider_availability',
  'home_visit_bookings',
  'home_visit_status_history',
  'home_visit_service_records',
  'provider_reviews',
  'provider_complaints',
  'platform_integrations',
  'feature_flags',
  'platform_settings',
  'support_tickets',
  'public_inquiries',
  'blog_posts',
  'pharmacy_inventory',
  'coupons',
  'signed_download_tokens',
  'audit_logs',
];

async function migrateSqliteToPostgres({
  sqlitePath = process.env.DB_PATH || env.DB_PATH,
  pgOwnerUrl = process.env.PG_MIGRATE_URL || process.env.DATABASE_URL || env.PG_MIGRATE_URL,
} = {}) {
  if (!pgOwnerUrl) throw new Error('PG_MIGRATE_URL / DATABASE_URL is required to run PostgreSQL data migration');
  if (!fs.existsSync(sqlitePath)) throw new Error(`Source SQLite database not found at ${sqlitePath}`);

  // Step 1: Mandatory pre-migration binary snapshot backup
  const { DatabaseSync } = require('node:sqlite');
  const backupDir = path.resolve(path.dirname(sqlitePath), 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const preBackupPath = path.join(backupDir, `pre_pg_migration_${stamp}.db`);

  const sqlite = new DatabaseSync(sqlitePath);
  sqlite.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  fs.copyFileSync(sqlitePath, preBackupPath);
  const preBackupSha = crypto.createHash('sha256').update(fs.readFileSync(preBackupPath)).digest('hex');

  // Step 2: Apply PostgreSQL schema + RLS migrations first
  await runPgMigrations(pgOwnerUrl);
  const pool = getPgPool(pgOwnerUrl);
  const client = await pool.connect();

  const tableParity = [];
  let totalRowsMigrated = 0;

  try {
    await client.query('BEGIN');
    // Fetch PG column names per table so any SQLite-only/nullable blanks align cleanly
    const pgColsByTable = new Map();
    const colRes = await client.query(`
      SELECT table_name, column_name, data_type
      FROM information_schema.columns
      WHERE table_schema = 'public'
      ORDER BY ordinal_position
    `);
    for (const r of colRes.rows) {
      if (!pgColsByTable.has(r.table_name)) pgColsByTable.set(r.table_name, []);
      pgColsByTable.get(r.table_name).push({ name: r.column_name, type: r.data_type });
    }

    for (const tbl of MIGRATION_TABLES) {
      const pgCols = pgColsByTable.get(tbl);
      if (!pgCols) continue;
      const rows = sqlite.prepare(`SELECT * FROM ${tbl}`).all();
      if (rows.length > 0) {
        const pgColNames = new Set(pgCols.map((c) => c.name));
        const pgColTypes = new Map(pgCols.map((c) => [c.name, c.type]));
        const cols = Object.keys(rows[0]).filter((k) => pgColNames.has(k));
        const placeholders = cols.map((_, idx) => `$${idx + 1}`).join(', ');
        const insertSql = `INSERT INTO ${tbl} (${cols.join(', ')}) VALUES (${placeholders}) ON CONFLICT DO NOTHING`;

        for (const row of rows) {
          const values = cols.map((c) => {
            const v = row[c];
            if (v === '' && (pgColTypes.get(c) === 'date' || pgColTypes.get(c) === 'timestamp with time zone')) {
              return null;
            }
            return v === undefined ? null : v;
          });
          await client.query(insertSql, values);
        }
        totalRowsMigrated += rows.length;
      }

      const pgCountRes = await client.query(`SELECT COUNT(*) AS c FROM ${tbl}`);
      const pgCount = Number(pgCountRes.rows[0].c);
      tableParity.push({
        table: tbl,
        sqlite_rows: rows.length,
        postgres_rows: pgCount,
        matched: pgCount >= rows.length,
      });
    }

    // Validate exact financial sum parity
    const sqliteFin = {
      payment_records_sum: Number(sqlite.prepare('SELECT COALESCE(SUM(amount), 0) AS s FROM payment_records').get().s.toFixed(2)),
      sub_payments_sum: Number(sqlite.prepare('SELECT COALESCE(SUM(total_amount_inr), 0) AS s FROM subscription_payments').get().s.toFixed(2)),
      home_visits_sum: Number(sqlite.prepare('SELECT COALESCE(SUM(total_payable), 0) AS s FROM home_visit_bookings').get().s.toFixed(2)),
    };
    const pgFin = {
      payment_records_sum: Number((await client.query('SELECT COALESCE(SUM(amount), 0) AS s FROM payment_records')).rows[0].s),
      sub_payments_sum: Number((await client.query('SELECT COALESCE(SUM(total_amount_inr), 0) AS s FROM subscription_payments')).rows[0].s),
      home_visits_sum: Number((await client.query('SELECT COALESCE(SUM(total_payable), 0) AS s FROM home_visit_bookings')).rows[0].s),
    };

    const financialParityVerified =
      Math.abs(sqliteFin.payment_records_sum - pgFin.payment_records_sum) < 0.01 &&
      Math.abs(sqliteFin.sub_payments_sum - pgFin.sub_payments_sum) < 0.01 &&
      Math.abs(sqliteFin.home_visits_sum - pgFin.home_visits_sum) < 0.01;

    await client.query('COMMIT');
    sqlite.close();

    return {
      success: tableParity.every((t) => t.matched) && financialParityVerified,
      pre_migration_backup: preBackupPath,
      pre_migration_backup_sha256: preBackupSha,
      tables_checked: tableParity.length,
      total_source_rows: totalRowsMigrated,
      mismatched_tables: tableParity.filter((t) => !t.matched),
      financial_parity_verified: financialParityVerified,
      sqlite_financials: sqliteFin,
      postgres_financials: pgFin,
      sample_parity: tableParity.filter((t) => t.sqlite_rows > 0),
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    sqlite.close();
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  migrateSqliteToPostgres()
    .then(async (out) => {
      console.log(JSON.stringify(out, null, 2));
      await closePgPool();
      if (!out.success) process.exit(1);
    })
    .catch(async (err) => {
      console.error(err);
      await closePgPool();
      process.exit(1);
    });
}

module.exports = { migrateSqliteToPostgres, MIGRATION_TABLES };
