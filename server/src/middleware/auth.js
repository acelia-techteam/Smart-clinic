const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { getDb, uuid, nowIso, setRequestTenantContext, withSystemRlsBypass, withTransaction } = require('../db/database');

const rolePermCache = new Map(); // roleName -> { codes: Set<string>, expiresAt: number }

function clearRolePermCache(roleName = null) {
  if (roleName) rolePermCache.delete(roleName);
  else rolePermCache.clear();
}

async function getRolePermissionSet(dbOrTx, roleName) {
  const hit = rolePermCache.get(roleName);
  if (hit && hit.expiresAt > Date.now()) {
    return hit.codes;
  }
  const rows = await dbOrTx.prepare(`
    SELECT p.code
    FROM role_permissions rp
    JOIN roles r ON r.id = rp.role_id
    JOIN permissions p ON p.id = rp.permission_id
    WHERE r.name = ?
  `).all(roleName);
  const codes = new Set(rows.map((r) => r.code));
  rolePermCache.set(roleName, { codes, expiresAt: Date.now() + 60000 });
  return codes;
}

function signAccessToken(user, extra = {}) {
  const jti = uuid();
  return jwt.sign(
    {
      sub: user.id,
      role: user.role,
      full_name: user.full_name,
      phone_number: user.phone_number,
      email: user.email,
      jti,
      type: 'access',
      ...extra,
    },
    env.JWT_SECRET,
    { expiresIn: '24h' }
  );
}

function signRefreshToken(user) {
  const jti = uuid();
  return jwt.sign(
    { sub: user.id, jti, type: 'refresh' },
    env.JWT_REFRESH_SECRET,
    { expiresIn: '30d' }
  );
}

function requestIdMiddleware(req, res, next) {
  const reqId = req.headers['x-request-id'] || uuid();
  req.requestId = reqId;
  res.setHeader('X-Request-ID', reqId);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  next();
}

async function getUserPermissions(userId, roleName, clinicId = null) {
  const db = getDb();
  let effectiveRole = roleName;
  let customPerms = [];

  if (clinicId && roleName !== 'SUPER_ADMIN') {
    const membership = await db.prepare(`
      SELECT cm.status, cm.custom_permissions_json, r.name as role_name
      FROM clinic_memberships cm
      JOIN roles r ON r.id = cm.role_id
      WHERE cm.user_id = ? AND cm.clinic_id = ? AND cm.status = 'ACTIVE'
    `).get(userId, clinicId);
    if (membership) {
      effectiveRole = membership.role_name;
      try {
        customPerms = JSON.parse(membership.custom_permissions_json || '[]');
      } catch (_) {
        customPerms = [];
      }
    }
  }

  const rows = await db.prepare(`
    SELECT p.code
    FROM role_permissions rp
    JOIN roles r ON r.id = rp.role_id
    JOIN permissions p ON p.id = rp.permission_id
    WHERE r.name = ?
  `).all(effectiveRole);

  const set = new Set(rows.map((r) => r.code));
  for (const cp of customPerms) set.add(cp);
  return { effectiveRole, permissions: Array.from(set) };
}

function authenticate(optional = false) {
  return async (req, res, next) => {
    try {
      const authHeader = req.headers.authorization || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!token) {
        if (optional) return next();
        return res.status(401).json({
          success: false,
          timestamp: nowIso(),
          error: { code: 'UNAUTHORIZED', message: 'Authentication token required', request_id: req.requestId },
        });
      }

      let payload;
      try {
        payload = jwt.verify(token, env.JWT_SECRET);
      } catch (_) {
        if (optional) return next();
        return res.status(401).json({
          success: false,
          timestamp: nowIso(),
          error: { code: 'INVALID_TOKEN', message: 'Session expired or invalid token', request_id: req.requestId },
        });
      }

      const db = getDb();
      const user = await db.prepare(`
        SELECT u.id, u.phone_number, u.email, u.full_name, u.role, u.language_pref, u.theme_pref, u.is_active, u.is_suspended,
               EXISTS(SELECT 1 FROM jwt_blacklist jb WHERE jb.jti = ?) AS is_revoked
        FROM users u WHERE u.id = ?
      `).get(payload.jti || '', payload.sub);
      if (user && Boolean(user.is_revoked)) {
        return res.status(401).json({
          success: false,
          timestamp: nowIso(),
          error: { code: 'TOKEN_REVOKED', message: 'Session has been logged out', request_id: req.requestId },
        });
      }
      if (!user) {
        const blacklistedOnly = await db.prepare('SELECT jti FROM jwt_blacklist WHERE jti = ?').get(payload.jti);
        if (blacklistedOnly) {
          return res.status(401).json({
            success: false,
            timestamp: nowIso(),
            error: { code: 'TOKEN_REVOKED', message: 'Session has been logged out', request_id: req.requestId },
          });
        }
      }
      if (!user || !user.is_active) {
        return res.status(401).json({
          success: false,
          timestamp: nowIso(),
          error: { code: 'ACCOUNT_INACTIVE', message: 'User account is inactive', request_id: req.requestId },
        });
      }
      if (user.is_suspended) {
        return res.status(403).json({
          success: false,
          timestamp: nowIso(),
          error: { code: 'ACCOUNT_SUSPENDED', message: 'Account suspended. Contact platform support.', request_id: req.requestId },
        });
      }

      req.user = user;
      req.jwt = payload;
      const isGlobalAdmin = ['SUPER_ADMIN', 'SUPPORT_ADMIN', 'FINANCE_ADMIN'].includes(user.role);
      setRequestTenantContext({
        userId: user.id,
        role: user.role,
        bypassRls: isGlobalAdmin,
      });
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required' } });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        timestamp: nowIso(),
        error: { code: 'FORBIDDEN', message: `Access denied for role ${req.user.role}`, request_id: req.requestId },
      });
    }
    return next();
  };
}

function requireTenant(permissionCode = null) {
  return async (req, res, next) => {
    try {
      if (!req.user) {
        return res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required' } });
      }
      const db = getDb();
      let clinicId = req.params.clinicId || req.headers['x-clinic-id'] || req.query.clinic_id;

      if (!clinicId && req.user.role !== 'SUPER_ADMIN') {
        const firstMembership = await db.prepare("SELECT clinic_id FROM clinic_memberships WHERE user_id = ? AND status = 'ACTIVE' LIMIT 1").get(req.user.id);
        clinicId = firstMembership?.clinic_id;
      }
      if (!clinicId && req.user.role === 'SUPER_ADMIN') {
        const firstClinic = await db.prepare('SELECT id FROM clinics LIMIT 1').get();
        clinicId = firstClinic?.id;
      }
      if (!clinicId) {
        return res.status(403).json({
          success: false,
          error: { code: 'TENANT_REQUIRED', message: 'No active clinic context associated with account' },
        });
      }

      if (req.user.role === 'SUPER_ADMIN') {
        req.clinicId = clinicId;
        req.tenantRole = 'SUPER_ADMIN';
        setRequestTenantContext({ clinicId, userId: req.user.id, role: 'SUPER_ADMIN', bypassRls: true });
        return next();
      }

      const membership = await withTransaction(async (tx) => {
        const mem = await tx.prepare(`
          SELECT cm.*, r.name as role_name
          FROM clinic_memberships cm
          JOIN roles r ON r.id = cm.role_id
          WHERE cm.clinic_id = ? AND cm.user_id = ? AND cm.status = 'ACTIVE'
        `).get(clinicId, req.user.id);
        if (!mem) return null;
        if (permissionCode) {
          let customPerms = [];
          try { customPerms = JSON.parse(mem.custom_permissions_json || '[]'); } catch (_) { customPerms = []; }
          if (!customPerms.includes(permissionCode)) {
            const roleCodes = await getRolePermissionSet(tx, mem.role_name);
            if (!roleCodes.has(permissionCode)) {
              return { deniedPermission: permissionCode };
            }
          }
        }
        return mem;
      });

      if (!membership) {
        return res.status(403).json({
          success: false,
          error: { code: 'TENANT_FORBIDDEN', message: 'Cross-clinic access is strictly prohibited' },
        });
      }
      if (membership.deniedPermission) {
        return res.status(403).json({
          success: false,
          error: { code: 'PERMISSION_DENIED', message: `Missing permission: ${membership.deniedPermission}` },
        });
      }

      req.clinicId = clinicId;
      req.tenantRole = membership.role_name;
      req.branchId = req.headers['x-branch-id'] || membership.branch_id || null;
      setRequestTenantContext({
        clinicId,
        userId: req.user.id,
        role: membership.role_name,
        bypassRls: false,
      });
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

async function logAudit({ actor, clinicId = null, action, resourceType, resourceId = null, ip = '127.0.0.1', details = {}, requestId = null }) {
  try {
    await withSystemRlsBypass(async () => {
      const db = getDb();
      await db.prepare(`
        INSERT INTO audit_logs (id, actor_user_id, actor_name, actor_role, clinic_id, action, resource_type, resource_id, request_id, ip_address, details_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        uuid(),
        actor?.id || null,
        actor?.full_name || 'System',
        actor?.role || 'SYSTEM',
        clinicId,
        action,
        resourceType,
        resourceId,
        requestId,
        ip,
        JSON.stringify(details),
        nowIso()
      );
    });
  } catch (_) {
    // non-fatal audit error
  }
}

function ok(res, data, meta = undefined, statusCode = 200) {
  const payload = { success: true, timestamp: nowIso(), data };
  if (meta) payload.meta = meta;
  return res.status(statusCode).json(payload);
}

function fail(res, statusCode, code, message, details = undefined) {
  return res.status(statusCode).json({
    success: false,
    timestamp: nowIso(),
    error: { code, message, ...(details ? { details } : {}) },
  });
}

function sanitizePhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
  if (String(raw || '').startsWith('+')) return raw;
  return `+91${digits.slice(-10)}`;
}

function hashOtp(code, phone) {
  return crypto.createHash('sha256').update(`${code}:${phone}`).digest('hex');
}

module.exports = {
  clearRolePermCache,
  signAccessToken,
  signRefreshToken,
  requestIdMiddleware,
  getUserPermissions,
  authenticate,
  requireRole,
  requireTenant,
  logAudit,
  ok,
  fail,
  sanitizePhone,
  hashOtp,
};
