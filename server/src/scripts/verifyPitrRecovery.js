const fs = require('fs');
const path = require('path');
const { execFileSync, spawn } = require('child_process');
const { Pool } = require('pg');
const { getActiveDatabaseUrl } = require('../db/pgClient');

const PG_BIN = fs.existsSync('C:\\Program Files\\PostgreSQL\\18\\bin\\pg_basebackup.exe')
  ? 'C:\\Program Files\\PostgreSQL\\18\\bin'
  : '';

function cpDirSync(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) cpDirSync(s, d);
    else fs.copyFileSync(s, d);
  }
}

async function runRealPitrVerification() {
  if (!PG_BIN) throw new Error('PostgreSQL 18 bin directory not found');
  const ownerUrl = process.env.PG_MIGRATE_URL || process.env.DATABASE_URL || getActiveDatabaseUrl();
  if (!ownerUrl) throw new Error('PG_MIGRATE_URL / DATABASE_URL required for PITR verification');

  const u = new URL(ownerUrl);
  const pgEnv = { ...process.env, PGPASSWORD: decodeURIComponent(u.password) };
  const host = u.hostname || '127.0.0.1';
  const port = String(u.port || 5433);
  const user = decodeURIComponent(u.username || 'scos_owner');
  const dbName = 'smartclinicos_test';

  const baseBackupDir = path.resolve(__dirname, '../../..', 'server/data/backups/pitr_base');
  const pitrDataDir = path.resolve(__dirname, '../../..', '.pgdata_pitr_verify');
  const walArchiveDir = path.resolve(__dirname, '../../..', '.pgdata/wal_archive');

  fs.rmSync(baseBackupDir, { recursive: true, force: true });
  fs.rmSync(pitrDataDir, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(baseBackupDir), { recursive: true });

  const tBaseStart = Date.now();
  execFileSync(path.join(PG_BIN, 'pg_basebackup.exe'), [
    '-h', host, '-p', port, '-U', user,
    '-D', baseBackupDir,
    '-F', 'p', '-X', 'fetch', '-c', 'fast',
  ], { env: pgEnv, stdio: 'pipe' });
  const baseBackupMs = Date.now() - tBaseStart;

  const primaryPool = new Pool({
    connectionString: `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(decodeURIComponent(u.password))}@${host}:${port}/${dbName}`,
  });

  // Step 2: Insert valid pre-accident record and capture target recovery timestamp
  const markerKeep = `pitr_keep_${Date.now()}`;
  const markerBad = `pitr_bad_${Date.now()}`;

  await primaryPool.query(
    "INSERT INTO public_inquiries (id, full_name, email, phone, inquiry_type, message, status, created_at) VALUES ($1, 'PITR Valid Patient Inquiry', 'pitr-valid@example.in', '+919000011122', 'PITR_CHECK', 'Committed BEFORE target timestamp', 'NEW', NOW())",
    [markerKeep]
  );
  await new Promise((r) => setTimeout(r, 1500));
  const targetTs = (await primaryPool.query('SELECT NOW()::timestamptz::text AS ts')).rows[0].ts;
  await new Promise((r) => setTimeout(r, 2200));

  // Step 3: Simulate accidental data destruction AFTER target timestamp & flush WAL
  await primaryPool.query('DELETE FROM public_inquiries WHERE id = $1', [markerKeep]);
  await primaryPool.query(
    "INSERT INTO public_inquiries (id, full_name, email, phone, inquiry_type, message, status, created_at) VALUES ($1, 'PITR Corrupt Post-Target Row', 'pitr-corrupt@example.in', '+919000011133', 'PITR_CHECK', 'Committed AFTER accidental deletion', 'NEW', NOW())",
    [markerBad]
  );
  await primaryPool.query('SELECT pg_switch_wal()');
  await new Promise((r) => setTimeout(r, 1500));
  await primaryPool.end();

  // Step 4: Restore physical base backup to isolated directory on port 5434 and configure WAL PITR
  const tRecoveryStart = Date.now();
  cpDirSync(baseBackupDir, pitrDataDir);
  try { fs.unlinkSync(path.join(pitrDataDir, 'postmaster.pid')); } catch {}
  try { fs.unlinkSync(path.join(pitrDataDir, 'standby.signal')); } catch {}

  const walForward = walArchiveDir.replace(/\\/g, '/');
  const autoConfLines = [
    '',
    'port = 5434',
    'archive_mode = off',
    `restore_command = 'powershell -NoProfile -Command "if (Test-Path ''${walArchiveDir.replace(/\\/g, '\\\\')}\\\\%f'') { Copy-Item ''${walArchiveDir.replace(/\\/g, '\\\\')}\\\\%f'' ''%p'' -Force; exit 0 } else { exit 1 }"'`,
    `recovery_target_time = '${targetTs}'`,
    "recovery_target_inclusive = 'true'",
    "recovery_target_action = 'promote'",
  ].join('\n');
  fs.appendFileSync(path.join(pitrDataDir, 'postgresql.auto.conf'), autoConfLines + '\n');
  fs.writeFileSync(path.join(pitrDataDir, 'recovery.signal'), '');

  const pgChild = spawn(path.join(PG_BIN, 'postgres.exe'), ['-D', pitrDataDir], {
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: false,
  });

  const pitrPool = new Pool({
    connectionString: `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(decodeURIComponent(u.password))}@127.0.0.1:5434/${dbName}`,
    connectionTimeoutMillis: 1500,
  });

  let promoted = false;
  let waitErr = null;
  for (let i = 0; i < 40; i += 1) {
    await new Promise((r) => setTimeout(r, 400));
    try {
      const r = await pitrPool.query('SELECT pg_is_in_recovery() AS in_rec');
      if (r.rows[0].in_rec === false) {
        promoted = true;
        break;
      }
    } catch (err) {
      waitErr = err.message;
    }
  }
  const rtoMs = Date.now() - tRecoveryStart;

  let keepCount = 0;
  let badCount = -1;
  try {
    if (!promoted) throw new Error(`PITR instance on 5434 failed to promote cleanly: ${waitErr}`);
    keepCount = Number((await pitrPool.query('SELECT COUNT(*)::int AS c FROM public_inquiries WHERE id = $1', [markerKeep])).rows[0].c);
    badCount = Number((await pitrPool.query('SELECT COUNT(*)::int AS c FROM public_inquiries WHERE id = $1', [markerBad])).rows[0].c);
  } finally {
    await pitrPool.end().catch(() => {});
    try {
      execFileSync(path.join(PG_BIN, 'pg_ctl.exe'), ['stop', '-D', pitrDataDir, '-m', 'immediate'], { stdio: 'pipe' });
    } catch {
      try { pgChild.kill('SIGKILL'); } catch {}
    }
    fs.rmSync(pitrDataDir, { recursive: true, force: true });
  }

  const archivedWalFiles = fs.existsSync(walArchiveDir) ? fs.readdirSync(walArchiveDir).length : 0;

  return {
    engine: 'POSTGRESQL_18_PHYSICAL_PITR',
    base_backup_dir: baseBackupDir,
    base_backup_ms: baseBackupMs,
    wal_archive_dir: walForward,
    archived_wal_segments: archivedWalFiles,
    target_timestamp: targetTs,
    rto_ms: rtoMs,
    estimated_rpo_window: '< 1 archived WAL segment / exact committed transaction timestamp',
    keep_marker_id: markerKeep,
    keep_row_recovered: keepCount === 1,
    post_target_row_excluded: badCount === 0,
    pitr_verified: promoted && keepCount === 1 && badCount === 0,
  };
}

if (require.main === module) {
  runRealPitrVerification()
    .then((out) => {
      console.log(JSON.stringify(out, null, 2));
      if (!out.pitr_verified) process.exit(1);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}

module.exports = { runRealPitrVerification };
