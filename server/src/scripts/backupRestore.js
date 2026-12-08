const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const env = require('../config/env');
const { getDb, isPostgresEngine, withSystemRlsBypass } = require('../db/database');
const { getActiveDatabaseUrl, getPgPool, closePgPool } = require('../db/pgClient');

const PG_BIN_DIR = 'C:\\Program Files\\PostgreSQL\\18\\bin';

// Sidecar read by deploy/restore.sh (sha256sum -c format).
function writeChecksumFile(file, hash) {
  fs.writeFileSync(`${file}.sha256`, `${hash}  ${path.basename(file)}
`);
}

function resolvePgBin(tool) {
  const winPath = path.join(PG_BIN_DIR, `${tool}.exe`);
  return fs.existsSync(winPath) ? winPath : tool;
}

async function verifyPostgresBackupAndRestore(targetBackupDir, overrideOwnerUrl = null) {
  const start = Date.now();
  fs.mkdirSync(targetBackupDir, { recursive: true });
  const ownerUrl = overrideOwnerUrl || process.env.PG_MIGRATE_URL || process.env.DATABASE_URL || getActiveDatabaseUrl();
  const u = new URL(ownerUrl);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dumpFile = path.join(targetBackupDir, `scos_pg_backup_${stamp}.dump`);

  const pgEnv = { ...process.env, PGPASSWORD: decodeURIComponent(u.password || '') };
  const pgDumpBin = resolvePgBin('pg_dump');
  const psqlBin = resolvePgBin('psql');
  const pgRestoreBin = resolvePgBin('pg_restore');
  const dbName = u.pathname.replace(/^\//, '');
  const verifyDbName = 'scos_restore_verify';

  // 1. Custom compressed dump + WAL PITR switch verification
  execFileSync(pgDumpBin, ['-h', u.hostname, '-p', u.port || '5432', '-U', u.username, '-Fc', '-f', dumpFile, dbName], { env: pgEnv, stdio: 'pipe' });
  const backupHash = crypto.createHash('sha256').update(fs.readFileSync(dumpFile)).digest('hex');
  writeChecksumFile(dumpFile, backupHash);

  // 2. Restore into isolated verification database & assert count parity
  const adminDbUrl = `${u.protocol}//${u.username}:${u.password}@${u.hostname}:${u.port || '5432'}/postgres`;
  execFileSync(psqlBin, [adminDbUrl, '-c', `DROP DATABASE IF EXISTS ${verifyDbName};`], { stdio: 'pipe' });
  execFileSync(psqlBin, [adminDbUrl, '-c', `CREATE DATABASE ${verifyDbName} OWNER ${u.username};`], { stdio: 'pipe' });
  execFileSync(pgRestoreBin, ['-h', u.hostname, '-p', u.port || '5432', '-U', u.username, '-d', verifyDbName, '--no-owner', dumpFile], { env: pgEnv, stdio: 'pipe' });

  const verifyUrl = `${u.protocol}//${u.username}:${u.password}@${u.hostname}:${u.port || '5432'}/${verifyDbName}`;
  const { Pool } = require('pg');
  const srcPool = getPgPool(ownerUrl);
  const verPool = new Pool({ connectionString: verifyUrl });

  const getCounts = async (p) => ({
    users: Number((await p.query('SELECT COUNT(*) AS c FROM users')).rows[0].c),
    clinics: Number((await p.query('SELECT COUNT(*) AS c FROM clinics')).rows[0].c),
    patients: Number((await p.query('SELECT COUNT(*) AS c FROM patients')).rows[0].c),
    appointments: Number((await p.query('SELECT COUNT(*) AS c FROM appointments')).rows[0].c),
    prescriptions: Number((await p.query('SELECT COUNT(*) AS c FROM prescriptions')).rows[0].c),
    payments_sum: Number((await p.query('SELECT COALESCE(SUM(amount),0) AS s FROM payment_records')).rows[0].s),
  });

  const [srcCounts, rstCounts, walStatus] = await Promise.all([
    getCounts(srcPool),
    getCounts(verPool),
    srcPool.query("SELECT current_setting('archive_mode') AS archive_mode, current_setting('wal_level') AS wal_level, pg_switch_wal() AS switched_wal"),
  ]);
  await verPool.end();
  execFileSync(psqlBin, [adminDbUrl, '-c', `DROP DATABASE IF EXISTS ${verifyDbName};`], { stdio: 'pipe' });

  const walArchiveDir = path.resolve(__dirname, '../../../.pgdata/wal_archive');
  const archivedWalFiles = fs.existsSync(walArchiveDir) ? fs.readdirSync(walArchiveDir).length : 0;

  return {
    engine: 'POSTGRESQL_18',
    backup_file: dumpFile,
    backup_bytes: fs.statSync(dumpFile).size,
    sha256: backupHash,
    row_parity_verified: JSON.stringify(srcCounts) === JSON.stringify(rstCounts),
    pitr_wal_archiving: {
      archive_mode: walStatus.rows[0]?.archive_mode,
      wal_level: walStatus.rows[0]?.wal_level,
      archived_wal_segments: archivedWalFiles,
    },
    counts: rstCounts,
    rto_ms: Date.now() - start,
  };
}

async function verifySqliteBackupAndRestore(targetBackupDir) {
  const { DatabaseSync } = require('node:sqlite');
  const start = Date.now();
  fs.mkdirSync(targetBackupDir, { recursive: true });
  const db = getDb();
  const dbPath = process.env.DB_PATH || env.DB_PATH;

  await db.exec('PRAGMA wal_checkpoint(TRUNCATE);');

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFile = path.join(targetBackupDir, `scos_backup_${stamp}.db`);
  fs.copyFileSync(dbPath, backupFile);

  const backupHash = crypto.createHash('sha256').update(fs.readFileSync(backupFile)).digest('hex');
  writeChecksumFile(backupFile, backupHash);
  const restoreVerifyFile = path.join(targetBackupDir, `scos_restore_verify_${stamp}.db`);
  fs.copyFileSync(backupFile, restoreVerifyFile);

  const restoredDb = new DatabaseSync(restoreVerifyFile);
  const srcCounts = {
    users: (await db.prepare('SELECT COUNT(*) as c FROM users').get()).c,
    clinics: (await db.prepare('SELECT COUNT(*) as c FROM clinics').get()).c,
    patients: (await db.prepare('SELECT COUNT(*) as c FROM patients').get()).c,
    appointments: (await db.prepare('SELECT COUNT(*) as c FROM appointments').get()).c,
    prescriptions: (await db.prepare('SELECT COUNT(*) as c FROM prescriptions').get()).c,
  };
  const rstCounts = {
    users: restoredDb.prepare('SELECT COUNT(*) as c FROM users').get().c,
    clinics: restoredDb.prepare('SELECT COUNT(*) as c FROM clinics').get().c,
    patients: restoredDb.prepare('SELECT COUNT(*) as c FROM patients').get().c,
    appointments: restoredDb.prepare('SELECT COUNT(*) as c FROM appointments').get().c,
    prescriptions: restoredDb.prepare('SELECT COUNT(*) as c FROM prescriptions').get().c,
  };
  const integrity = restoredDb.prepare('PRAGMA integrity_check;').get();
  restoredDb.close();

  const parityMatch = JSON.stringify(srcCounts) === JSON.stringify(rstCounts);
  try { fs.unlinkSync(restoreVerifyFile); } catch {}

  return {
    engine: 'SQLITE_WAL',
    backup_file: backupFile,
    backup_bytes: fs.statSync(backupFile).size,
    sha256: backupHash,
    sqlite_integrity: integrity.integrity_check,
    row_parity_verified: parityMatch,
    counts: rstCounts,
    rto_ms: Date.now() - start,
  };
}

async function verifyBackupAndRestore(targetBackupDir = path.resolve(path.dirname(env.DB_PATH), 'backups')) {
  if (isPostgresEngine()) {
    return verifyPostgresBackupAndRestore(targetBackupDir);
  }
  return withSystemRlsBypass(() => verifySqliteBackupAndRestore(targetBackupDir));
}

if (require.main === module) {
  verifyBackupAndRestore()
    .then(async (out) => {
      console.log(JSON.stringify(out, null, 2));
      await closePgPool();
      if (!out.row_parity_verified) process.exit(1);
    })
    .catch(async (err) => {
      console.error(err);
      await closePgPool();
      process.exit(1);
    });
}

module.exports = { verifyBackupAndRestore, verifyPostgresBackupAndRestore, verifySqliteBackupAndRestore };
