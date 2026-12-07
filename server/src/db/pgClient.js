const { Pool, types } = require('pg');
const env = require('../config/env');

// Ensure PostgreSQL native financial NUMERIC, BIGINT COUNT(*), DATE, and TIMESTAMPTZ values map seamlessly
types.setTypeParser(1700, (v) => (v === null ? null : parseFloat(v)));
types.setTypeParser(20, (v) => (v === null ? null : Number(v)));
types.setTypeParser(1082, (v) => v);
types.setTypeParser(1184, (v) => (v === null ? null : new Date(v).toISOString()));
types.setTypeParser(1114, (v) => (v === null ? null : new Date(`${v}Z`).toISOString()));

let pool = null;
let poolConnectionString = '';

function getActiveDatabaseUrl() {
  return process.env.DATABASE_URL || env.DATABASE_URL || '';
}

function getPgPool(overrideUrl = null) {
  const connStr = overrideUrl || getActiveDatabaseUrl();
  if (!connStr) return null;
  if (pool && poolConnectionString === connStr) return pool;
  if (pool && poolConnectionString !== connStr) {
    pool.end().catch(() => {});
    pool = null;
  }
  poolConnectionString = connStr;
  pool = new Pool({
    connectionString: connStr,
    max: Number(process.env.PG_POOL_MAX || 25),
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: Number(process.env.PG_CONNECT_TIMEOUT_MS || 5000),
    statement_timeout: Number(process.env.PG_STATEMENT_TIMEOUT_MS || 15000),
    ssl: process.env.PG_SSL === 'true' ? { rejectUnauthorized: process.env.PG_SSL_REJECT_UNAUTHORIZED !== 'false' } : false,
  });
  pool.on('error', (err) => {
    if (process.env.NODE_ENV !== 'test') {
      console.error('[PG Pool Error]', err.message);
    }
  });
  return pool;
}

/**
 * Safely translates portable SQL (? placeholders, INSERT OR IGNORE, GROUP_CONCAT, SQLite case-insensitive LIKE)
 * into parameterized PostgreSQL SQL without touching quoted string literals.
 */
function translateSqlForPg(rawSql) {
  let sql = String(rawSql || '').trim();
  const hadInsertIgnore = /^\s*INSERT\s+OR\s+IGNORE\s+INTO\s+/i.test(sql);
  if (hadInsertIgnore) {
    sql = sql.replace(/^\s*INSERT\s+OR\s+IGNORE\s+INTO\s+/i, 'INSERT INTO ');
  }
  sql = sql.replace(/GROUP_CONCAT\s*\(/gi, 'STRING_AGG(');

  // Convert unquoted `?` to `$1, $2, ...` and unquoted ` LIKE ` -> ` ILIKE `
  let out = '';
  let paramIdx = 1;
  let inSingleQuote = false;
  let i = 0;

  while (i < sql.length) {
    const ch = sql[i];
    if (ch === "'") {
      out += ch;
      if (inSingleQuote && sql[i + 1] === "'") {
        out += "'";
        i += 2;
        continue;
      }
      inSingleQuote = !inSingleQuote;
      i += 1;
      continue;
    }

    if (!inSingleQuote) {
      if (ch === '?') {
        out += `$${paramIdx++}`;
        i += 1;
        continue;
      }
      if (
        (sql.slice(i, i + 6).toUpperCase() === ' LIKE ') ||
        (sql.slice(i, i + 6).toUpperCase() === '\nLIKE ') ||
        (sql.slice(i, i + 6).toUpperCase() === ' LIKE(')
      ) {
        out += sql[i] + 'ILIKE' + sql[i + 5];
        i += 6;
        continue;
      }
    }
    out += ch;
    i += 1;
  }

  if (hadInsertIgnore && !/ON\s+CONFLICT/i.test(out)) {
    out = out.replace(/;+\s*$/, '') + ' ON CONFLICT DO NOTHING';
  }
  return out;
}

function sanitizePgParams(params) {
  return params.map((p) => (p === undefined ? null : p));
}

async function applyTenantSettings(client, ctx = {}) {
  await client.query(
    "SELECT set_config('app.current_clinic_id', $1, true), set_config('app.current_user_id', $2, true), set_config('app.current_role', $3, true), set_config('app.bypass_rls', $4, true)",
    [
      String(ctx.clinicId || ''),
      String(ctx.userId || ''),
      String(ctx.role || ''),
      ctx.bypassRls ? 'true' : 'false',
    ]
  );
}

async function checkPgHealth() {
  const p = getPgPool();
  if (!p) {
    return { configured: false, connected: false, mode: 'SQLITE_LOCAL_FALLBACK' };
  }
  try {
    const res = await p.query('SELECT current_user AS role_name, current_database() AS db_name');
    return {
      configured: true,
      connected: true,
      mode: 'POSTGRESQL_18_RLS_POOL',
      role: res.rows[0]?.role_name,
      database: res.rows[0]?.db_name,
      total_count: p.totalCount,
      idle_count: p.idleCount,
      waiting_count: p.waitingCount,
    };
  } catch (err) {
    return {
      configured: true,
      connected: false,
      mode: 'POSTGRESQL_CONNECTION_ERROR',
      error: err.message,
    };
  }
}

async function withPgTransaction(fn, ctx = null, overrideUrl = null) {
  const p = getPgPool(overrideUrl);
  if (!p) throw new Error('DATABASE_URL is not configured for PostgreSQL transactions');
  const client = await p.connect();
  try {
    await client.query('BEGIN');
    if (ctx) {
      await applyTenantSettings(client, ctx);
    }
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (_) {
      // ignore rollback failure
    }
    throw err;
  } finally {
    client.release();
  }
}

async function withPgTenantTransaction({ clinicId = '', userId = '', role = '', bypassRls = false }, fn) {
  return withPgTransaction(fn, { clinicId, userId, role, bypassRls });
}

function getPoolMetrics() {
  if (!pool) {
    return { configured: false, total_count: 0, idle_count: 0, waiting_count: 0, max_pool: Number(process.env.PG_POOL_MAX || 25), max_waiting_queue: Number(process.env.PG_MAX_WAITING_QUEUE || 50) };
  }
  return {
    configured: true,
    total_count: pool.totalCount,
    idle_count: pool.idleCount,
    waiting_count: pool.waitingCount,
    max_pool: Number(process.env.PG_POOL_MAX || 25),
    max_waiting_queue: Number(process.env.PG_MAX_WAITING_QUEUE || 50),
  };
}

function checkPoolBackpressure(req, res, next) {
  if (req.path === '/health' || req.path === '/metrics') return next();
  const maxQueue = Number(process.env.PG_MAX_WAITING_QUEUE || 50);
  if (pool && pool.waitingCount >= maxQueue) {
    res.setHeader('Retry-After', '2');
    return res.status(503).json({
      success: false,
      timestamp: new Date().toISOString(),
      error: {
        code: 'SERVICE_BUSY_BACKPRESSURE',
        message: 'Database connection pool saturated; retry after 2 seconds',
        waiting_count: pool.waitingCount,
      },
    });
  }
  return next();
}

async function closePgPool() {
  if (pool) {
    await pool.end();
    pool = null;
    poolConnectionString = '';
  }
}

module.exports = {
  getActiveDatabaseUrl,
  getPgPool,
  getPoolMetrics,
  checkPoolBackpressure,
  translateSqlForPg,
  sanitizePgParams,
  applyTenantSettings,
  checkPgHealth,
  withPgTransaction,
  withPgTenantTransaction,
  closePgPool,
};
