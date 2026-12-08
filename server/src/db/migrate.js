const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const env = require('../config/env');
const { getDb, nowIso, isPostgresEngine } = require('./database');
const { getPgPool, withPgTransaction, closePgPool } = require('./pgClient');

const SQL_MIGRATIONS_DIR = path.resolve(__dirname, '../../sql/migrations');

function loadPgMigrations() {
  const files = fs.existsSync(SQL_MIGRATIONS_DIR)
    ? fs.readdirSync(SQL_MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort()
    : [];
  return files.map((file) => {
    const version = file.replace(/\.sql$/, '');
    const sql = fs.readFileSync(path.join(SQL_MIGRATIONS_DIR, file), 'utf8');
    return {
      version,
      description: `PostgreSQL migration ${file}`,
      sql,
      checksum: crypto.createHash('sha256').update(sql).digest('hex').slice(0, 16),
    };
  });
}

async function runSqliteMigrations() {
  const db = getDb();
  if (db.engine !== 'sqlite') {
    return { engine: 'SQLITE_WAL', skipped: true, reason: 'Runtime configured for PostgreSQL' };
  }
  // Databases created by earlier builds have no checksum column, which would stop startup.
  const migCols = await db.prepare('PRAGMA table_info(schema_migrations)').all();
  if (!migCols.some((c) => c.name === 'checksum')) await db.exec('ALTER TABLE schema_migrations ADD COLUMN checksum TEXT;');
  const applied = [];
  const sqliteSteps = [
    { version: '001_full_postgres_schema', description: 'Baseline Smart Clinic OS multi-tenant tables', sql: 'SELECT 1' },
    { version: '002_row_level_security_and_roles', description: 'SQLite inventory and queue indexes', sql: 'CREATE INDEX IF NOT EXISTS idx_inventory_expiry ON pharmacy_inventory(clinic_id, expiry_date);' },
    { version: '003_performance_indexes_and_pool_tuning', description: 'SQLite composite tenant lookup indexes', sql: 'CREATE INDEX IF NOT EXISTS idx_payments_clinic_created ON payment_records(clinic_id, created_at);' },
    { version: '004_phase1_to_4_gap_closures', description: 'SQLite queue policy DEC-002/DEC-003 columns', sql: 'SELECT 1;' },
  ];
  for (const m of sqliteSteps) {
    const existing = await db.prepare('SELECT version FROM schema_migrations WHERE version = ?').get(m.version);
    if (!existing) {
      if (m.version === '004_phase1_to_4_gap_closures') {
        const cols = await db.prepare('PRAGMA table_info(queue_policies)').all();
        const names = new Set(cols.map((c) => c.name));
        if (!names.has('walk_in_ratio_pct')) await db.exec('ALTER TABLE queue_policies ADD COLUMN walk_in_ratio_pct INTEGER NOT NULL DEFAULT 40;');
        if (!names.has('slot_ratio_pct')) await db.exec('ALTER TABLE queue_policies ADD COLUMN slot_ratio_pct INTEGER NOT NULL DEFAULT 60;');
        if (!names.has('patient_convenience_fee_inr')) await db.exec('ALTER TABLE queue_policies ADD COLUMN patient_convenience_fee_inr REAL NOT NULL DEFAULT 0;');
      } else {
        await db.exec(m.sql);
      }
      await db.prepare('INSERT OR IGNORE INTO schema_migrations (version, description, checksum, applied_at) VALUES (?, ?, ?, ?)')
        .run(m.version, m.description, 'sqlite', nowIso());
      applied.push(m.version);
    }
  }
  const all = await db.prepare('SELECT * FROM schema_migrations ORDER BY version ASC').all();
  return { engine: 'SQLITE_WAL', newly_applied: applied, applied_versions: all.map((r) => r.version) };
}

async function runPgMigrations(overrideUrl = null) {
  const migUrl = overrideUrl || process.env.PG_MIGRATE_URL || process.env.DATABASE_URL || env.PG_MIGRATE_URL;
  if (!migUrl) return { engine: 'POSTGRESQL', skipped: true, reason: 'DATABASE_URL unset' };

  return withPgTransaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(77112233)');
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        description TEXT NOT NULL,
        checksum TEXT,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const migrations = loadPgMigrations();
    const newlyApplied = [];
    for (const m of migrations) {
      const res = await client.query('SELECT version, checksum FROM schema_migrations WHERE version = $1', [m.version]);
      if (res.rowCount === 0) {
        await client.query(m.sql);
        await client.query(
          'INSERT INTO schema_migrations (version, description, checksum) VALUES ($1, $2, $3) ON CONFLICT (version) DO NOTHING',
          [m.version, m.description, m.checksum]
        );
        newlyApplied.push(m.version);
      }
    }
    const all = await client.query('SELECT version, description, applied_at FROM schema_migrations ORDER BY version ASC');
    return { engine: 'POSTGRESQL_18_RLS', newly_applied: newlyApplied, applied_versions: all.rows.map((r) => r.version) };
  }, null, migUrl);
}

async function runAllMigrations(overridePgUrl = null) {
  let pgResult = { engine: 'POSTGRESQL', skipped: true, reason: 'DATABASE_URL unset' };
  let sqliteResult = { engine: 'SQLITE_WAL', skipped: true, reason: 'PostgreSQL primary active' };

  if (overridePgUrl || isPostgresEngine()) {
    try {
      pgResult = await runPgMigrations(overridePgUrl);
    } catch (err) {
      pgResult = { engine: 'POSTGRESQL', error: err.message, connected: false };
    }
  } else {
    sqliteResult = await runSqliteMigrations();
  }
  return { sqlite: sqliteResult, postgresql: pgResult };
}

if (require.main === module) {
  runAllMigrations()
    .then(async (out) => {
      console.log(JSON.stringify(out, null, 2));
      await closePgPool();
      if (out.postgresql?.error) process.exit(1);
    })
    .catch(async (err) => {
      console.error(err);
      await closePgPool();
      process.exit(1);
    });
}

module.exports = {
  loadPgMigrations,
  runSqliteMigrations,
  runPgMigrations,
  runAllMigrations,
};
