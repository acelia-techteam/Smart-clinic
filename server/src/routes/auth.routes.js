const { createAsyncRouter } = require('../utils/asyncRouter');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { getDb, uuid, generateSchid, nowIso, withSystemRlsBypass } = require('../db/database');
const {
  signAccessToken,
  signRefreshToken,
  authenticate,
  logAudit,
  ok,
  fail,
  sanitizePhone,
  hashOtp,
} = require('../middleware/auth');
const { sendSmsGateway } = require('../services/messagingService');

const router = createAsyncRouter();

async function buildAuthResponse(user) {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const memberships = await db.prepare(`
      SELECT cm.clinic_id, cm.branch_id, c.name as clinic_name, c.verification_status, r.name as role_name
      FROM clinic_memberships cm
      JOIN clinics c ON c.id = cm.clinic_id
      JOIN roles r ON r.id = cm.role_id
      WHERE cm.user_id = ? AND cm.status = 'ACTIVE'
    `).all(user.id);

    const doctorProfile = user.role === 'DOCTOR'
      ? await db.prepare('SELECT id, clinic_id, primary_branch_id, verification_status, specialty FROM doctor_profiles WHERE user_id = ? LIMIT 1').get(user.id)
      : null;
    const providerProfile = user.role === 'HOME_PROVIDER'
      ? await db.prepare('SELECT id, verification_status, specialty FROM healthcare_provider_profiles WHERE user_id = ? LIMIT 1').get(user.id)
      : null;

    const access_token = signAccessToken(user);
    const refresh_token = signRefreshToken(user);

    return {
      access_token,
      refresh_token,
      user: {
        id: user.id,
        full_name: user.full_name,
        email: user.email,
        phone_number: user.phone_number,
        role: user.role,
        language_pref: user.language_pref || 'en',
        theme_pref: user.theme_pref || 'system',
        mfa_enabled: Boolean(user.mfa_enabled),
        dpdp_consent_accepted: Boolean(user.dpdp_consent_accepted),
      },
      memberships,
      doctor_profile: doctorProfile,
      provider_profile: providerProfile,
    };
  });
}

router.post('/request-otp', async (req, res) => {
  const { phone_number } = req.body || {};
  if (!phone_number || String(phone_number).replace(/\D/g, '').length < 10) {
    return fail(res, 400, 'INVALID_PHONE', 'Please enter a valid 10-digit mobile number');
  }
  const phone = sanitizePhone(phone_number);
  const db = getDb();
  const now = new Date();
  const latest = await db.prepare('SELECT * FROM otp_verifications WHERE phone_number = ? ORDER BY created_at DESC LIMIT 1').get(phone);
  if (latest && latest.resend_available_at > now.toISOString() && !latest.is_verified) {
    return fail(res, 429, 'OTP_COOLDOWN', 'Please wait 30 seconds before requesting another OTP');
  }

  const code = env.IS_DEMO_ENV ? '123456' : String(crypto.randomInt(100000, 999999));
  const id = uuid();
  const expiresAt = new Date(now.getTime() + 120000).toISOString();
  const resendAt = new Date(now.getTime() + 30000).toISOString();
  await db.prepare(`
    INSERT INTO otp_verifications (id, phone_number, otp_hash, expires_at, resend_available_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(id, phone, hashOtp(code, phone), expiresAt, resendAt, now.toISOString());

  const smsStatus = (env.SMS_GATEWAY_API_KEY || (env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN))
    ? await sendSmsGateway({ phone, message: `Your Smart Clinic OS OTP is ${code}. Valid for 2 minutes.`, dltTemplateId: 'OTP_LOGIN' })
    : { sent: false, status: 'DEMO_LOCAL_ONLY' };

  return ok(res, {
    session_id: id,
    phone_number: phone,
    expires_in_seconds: 120,
    resend_cooldown_seconds: 30,
    delivery_channel: smsStatus.status,
    sandbox_hint: env.IS_DEMO_ENV ? 'Use sandbox OTP 123456' : undefined,
  });
});

router.post('/verify-otp', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const { phone_number, otp_code, full_name, role } = req.body || {};
    if (!phone_number || !otp_code) return fail(res, 400, 'VALIDATION_ERROR', 'Mobile number and 6-digit OTP are required');

    const phone = sanitizePhone(phone_number);
    const db = getDb();
    const otpRow = await db.prepare('SELECT * FROM otp_verifications WHERE phone_number = ? AND is_verified = 0 ORDER BY created_at DESC LIMIT 1').get(phone);
    if (!otpRow) return fail(res, 401, 'OTP_NOT_FOUND', 'Invalid or expired OTP session');
    if (otpRow.expires_at < nowIso()) return fail(res, 401, 'OTP_EXPIRED', 'OTP has expired. Request a new code.');
    if (otpRow.attempt_count >= otpRow.max_attempts) return fail(res, 429, 'OTP_MAX_ATTEMPTS', 'Maximum OTP attempts exceeded.');

    await db.prepare('UPDATE otp_verifications SET attempt_count = attempt_count + 1 WHERE id = ?').run(otpRow.id);
    if (hashOtp(String(otp_code).trim(), phone) !== otpRow.otp_hash) {
      return fail(res, 401, 'INVALID_OTP', 'Invalid OTP code');
    }

    await db.prepare('UPDATE otp_verifications SET is_verified = 1 WHERE id = ?').run(otpRow.id);

    let user = await db.prepare('SELECT * FROM users WHERE phone_number = ?').get(phone);
    let isNew = false;
    if (!user) {
      isNew = true;
      const uid = uuid();
      const now = nowIso();
      const assignedRole = ['PATIENT', 'CLINIC_OWNER', 'HOME_PROVIDER'].includes(role) ? role : 'PATIENT';
      await db.prepare(`
        INSERT INTO users (id, phone_number, full_name, role, dpdp_consent_accepted, dpdp_consent_at, is_active, is_verified, last_login_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, 1, ?, 1, 1, ?, ?, ?)
      `).run(uid, phone, full_name || 'Smart Clinic User', assignedRole, now, now, now, now);

      if (assignedRole === 'PATIENT') {
        const clinic = await db.prepare("SELECT id FROM clinics WHERE verification_status = 'APPROVED' LIMIT 1").get();
        if (clinic) {
          await db.prepare(`
            INSERT INTO patients (id, user_id, clinic_id, schid, full_name, phone_number, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
          `).run(uuid(), uid, clinic.id, generateSchid(), full_name || 'Smart Clinic User', phone, now);
        }
      } else if (assignedRole === 'HOME_PROVIDER') {
        await db.prepare(`
          INSERT INTO healthcare_provider_profiles (id, user_id, full_name, specialty, council_registration_number, qualification, verification_status, created_at)
          VALUES (?, ?, ?, 'Registered Nurse', ?, 'B.Sc Nursing', 'DRAFT', ?)
        `).run(uuid(), uid, full_name || 'Smart Clinic Provider', `PEND-${Date.now().toString().slice(-6)}`, now);
      }
      user = await db.prepare('SELECT * FROM users WHERE id = ?').get(uid);
    } else {
      if (!user.is_active) return fail(res, 401, 'ACCOUNT_INACTIVE', 'User account is inactive');
      if (user.is_suspended) return fail(res, 403, 'ACCOUNT_SUSPENDED', 'Account suspended. Contact platform administrator.');
      await db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(nowIso(), user.id);
    }

    await logAudit({ actor: user, action: 'USER_OTP_LOGIN', resourceType: 'USER', resourceId: user.id, ip: req.ip, requestId: req.requestId });
    return ok(res, { is_new_user: isNew, ...(await buildAuthResponse(user)) });
  });
});

router.post('/login-password', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const { identifier, email, phone_number, password, mfa_code } = req.body || {};
    const loginId = (identifier || email || phone_number || '').trim();
    if (!loginId || !password) return fail(res, 400, 'VALIDATION_ERROR', 'Credentials are required');

    const db = getDb();
    const phoneCandidate = /\d{10}/.test(loginId) && !loginId.includes('@') ? sanitizePhone(loginId) : loginId;
    const user = await db.prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?) OR phone_number = ?').get(loginId, phoneCandidate);

    if (!user || !user.password_hash || !bcrypt.compareSync(password, user.password_hash)) {
      return fail(res, 401, 'INVALID_CREDENTIALS', 'Invalid credentials or password');
    }
    if (!user.is_active) {
      return fail(res, 401, 'ACCOUNT_INACTIVE', 'User account is inactive');
    }
    if (user.is_suspended) {
      return fail(res, 403, 'ACCOUNT_SUSPENDED', 'Account suspended. Contact platform administrator.');
    }

    if (user.mfa_enabled) {
      if (!mfa_code) {
        const mfaKey = `mfa:${user.id}`;
        const dynamicCode = env.IS_DEMO_ENV ? '654321' : String(crypto.randomInt(100000, 999999));
        const expiresAt = new Date(Date.now() + 300000).toISOString();
        await db.prepare('INSERT INTO otp_verifications (id, phone_number, otp_hash, expires_at, resend_available_at, created_at) VALUES (?, ?, ?, ?, ?, ?)')
          .run(uuid(), mfaKey, hashOtp(dynamicCode, mfaKey), expiresAt, expiresAt, nowIso());
        const challengeToken = jwt.sign({ sub: user.id, type: 'mfa_challenge' }, env.JWT_SECRET, { expiresIn: '5m' });
        return ok(res, {
          mfa_required: true,
          mfa_challenge_token: challengeToken,
          sandbox_hint: env.IS_DEMO_ENV ? 'Use MFA code 654321' : undefined,
        });
      }
      if (!(env.IS_DEMO_ENV && String(mfa_code).trim() === '654321')) {
        const mfaKey = `mfa:${user.id}`;
        const row = await db.prepare('SELECT * FROM otp_verifications WHERE phone_number = ? AND is_verified = 0 AND expires_at > ? ORDER BY created_at DESC LIMIT 1').get(mfaKey, nowIso());
        if (!row || hashOtp(String(mfa_code).trim(), mfaKey) !== row.otp_hash) {
          return fail(res, 401, 'INVALID_MFA', 'Invalid MFA verification code');
        }
        await db.prepare('UPDATE otp_verifications SET is_verified = 1 WHERE id = ?').run(row.id);
      }
    }

    await db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(nowIso(), user.id);
    await logAudit({ actor: user, action: 'USER_PASSWORD_LOGIN', resourceType: 'USER', resourceId: user.id, ip: req.ip, requestId: req.requestId });
    return ok(res, await buildAuthResponse(user));
  });
});

router.post('/mfa/verify', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const { mfa_challenge_token, mfa_code } = req.body || {};
    if (!mfa_challenge_token || !mfa_code) return fail(res, 400, 'VALIDATION_ERROR', 'MFA challenge token and code required');
    try {
      const payload = jwt.verify(mfa_challenge_token, env.JWT_SECRET);
      if (payload.type !== 'mfa_challenge') return fail(res, 401, 'INVALID_CHALLENGE', 'Invalid MFA challenge');
      const db = getDb();
      if (!(env.IS_DEMO_ENV && String(mfa_code).trim() === '654321')) {
        const mfaKey = `mfa:${payload.sub}`;
        const row = await db.prepare('SELECT * FROM otp_verifications WHERE phone_number = ? AND is_verified = 0 AND expires_at > ? ORDER BY created_at DESC LIMIT 1').get(mfaKey, nowIso());
        if (!row || hashOtp(String(mfa_code).trim(), mfaKey) !== row.otp_hash) {
          return fail(res, 401, 'INVALID_MFA', 'Invalid MFA verification code');
        }
        await db.prepare('UPDATE otp_verifications SET is_verified = 1 WHERE id = ?').run(row.id);
      }
      const user = await db.prepare('SELECT * FROM users WHERE id = ?').get(payload.sub);
      if (!user || !user.is_active) return fail(res, 401, 'ACCOUNT_INACTIVE', 'User account is inactive');
      if (user.is_suspended) return fail(res, 403, 'ACCOUNT_SUSPENDED', 'Account suspended. Contact platform administrator.');
      await db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(nowIso(), user.id);
      await logAudit({ actor: user, action: 'USER_MFA_VERIFIED', resourceType: 'USER', resourceId: user.id, ip: req.ip });
      return ok(res, await buildAuthResponse(user));
    } catch {
      return fail(res, 401, 'EXPIRED_CHALLENGE', 'MFA challenge expired');
    }
  });
});

router.post('/mfa/toggle', authenticate(), async (req, res) => {
  const db = getDb();
  const nextVal = req.body?.enabled ? 1 : 0;
  await db.prepare('UPDATE users SET mfa_enabled = ?, updated_at = ? WHERE id = ?').run(nextVal, nowIso(), req.user.id);
  await logAudit({ actor: req.user, action: nextVal ? 'MFA_ENABLED' : 'MFA_DISABLED', resourceType: 'USER', resourceId: req.user.id, ip: req.ip });
  return ok(res, { mfa_enabled: Boolean(nextVal) });
});

router.post('/register', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const { full_name, email, phone_number, password, role, dpdp_consent } = req.body || {};
    if (!full_name || !phone_number || !password) {
      return fail(res, 400, 'VALIDATION_ERROR', 'Full name, mobile number, and password are required');
    }
    if (!dpdp_consent) {
      return fail(res, 400, 'CONSENT_REQUIRED', 'DPDP Act 2023 privacy consent must be accepted');
    }

    const db = getDb();
    const phone = sanitizePhone(phone_number);
    const existing = await db.prepare('SELECT id FROM users WHERE phone_number = ? OR (email IS NOT NULL AND LOWER(email) = LOWER(?))').get(phone, email || '');
    if (existing) return fail(res, 409, 'USER_EXISTS', 'An account with this mobile or email already exists');

    const uid = uuid();
    const now = nowIso();
    const allowedRole = ['PATIENT', 'CLINIC_OWNER', 'HOME_PROVIDER'].includes(role) ? role : 'PATIENT';
    const pwdHash = bcrypt.hashSync(password, 10);

    await db.prepare(`
      INSERT INTO users (id, phone_number, email, password_hash, full_name, role, dpdp_consent_accepted, dpdp_consent_at, is_active, is_verified, last_login_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?, 1, 1, ?, ?, ?)
    `).run(uid, phone, email || null, pwdHash, full_name, allowedRole, now, now, now, now);

    if (allowedRole === 'PATIENT') {
      const clinic = await db.prepare("SELECT id FROM clinics WHERE verification_status = 'APPROVED' LIMIT 1").get();
      if (clinic) {
        await db.prepare('INSERT INTO patients (id, user_id, clinic_id, schid, full_name, phone_number, email, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .run(uuid(), uid, clinic.id, generateSchid(), full_name, phone, email || null, now);
      }
    } else if (allowedRole === 'HOME_PROVIDER') {
      await db.prepare(`
        INSERT INTO healthcare_provider_profiles (id, user_id, full_name, specialty, council_registration_number, qualification, verification_status, created_at)
        VALUES (?, ?, ?, 'Registered Nurse', ?, 'B.Sc Nursing', 'DRAFT', ?)
      `).run(uuid(), uid, full_name, `PEND-${Date.now().toString().slice(-6)}`, now);
    }

    const user = await db.prepare('SELECT * FROM users WHERE id = ?').get(uid);
    await logAudit({ actor: user, action: 'USER_REGISTERED', resourceType: 'USER', resourceId: uid, ip: req.ip, requestId: req.requestId });
    return ok(res, await buildAuthResponse(user), undefined, 201);
  });
});

router.post('/refresh', async (req, res) => {
  const { refresh_token } = req.body || {};
  if (!refresh_token) return fail(res, 400, 'MISSING_REFRESH', 'Refresh token required');
  try {
    const payload = jwt.verify(refresh_token, env.JWT_REFRESH_SECRET);
    const db = getDb();
    if (payload.jti) {
      const used = await db.prepare('SELECT jti FROM jwt_blacklist WHERE jti = ?').get(payload.jti);
      if (used) return fail(res, 401, 'REFRESH_REUSE_DETECTED', 'Refresh token has already been rotated or revoked');
      const expIso = new Date((payload.exp || Math.floor(Date.now() / 1000) + 86400) * 1000).toISOString();
      await db.prepare('INSERT OR IGNORE INTO jwt_blacklist (jti, expires_at, created_at) VALUES (?, ?, ?)').run(payload.jti, expIso, nowIso());
    }
    const user = await db.prepare('SELECT * FROM users WHERE id = ?').get(payload.sub);
    if (!user || !user.is_active || user.is_suspended) return fail(res, 401, 'INVALID_USER', 'User not found, inactive, or suspended');
    return ok(res, { access_token: signAccessToken(user), refresh_token: signRefreshToken(user) });
  } catch (_) {
    return fail(res, 401, 'INVALID_REFRESH', 'Refresh token expired or invalid');
  }
});

router.post('/logout', authenticate(), async (req, res) => {
  const db = getDb();
  const expIso = new Date((req.jwt.exp || Math.floor(Date.now() / 1000) + 3600) * 1000).toISOString();
  await db.prepare('INSERT OR IGNORE INTO jwt_blacklist (jti, expires_at, created_at) VALUES (?, ?, ?)').run(req.jwt.jti, expIso, nowIso());
  if (req.body?.refresh_token) {
    try {
      const refPayload = jwt.verify(req.body.refresh_token, env.JWT_REFRESH_SECRET);
      if (refPayload?.jti) {
        const refExpIso = new Date((refPayload.exp || Math.floor(Date.now() / 1000) + 86400) * 1000).toISOString();
        await db.prepare('INSERT OR IGNORE INTO jwt_blacklist (jti, expires_at, created_at) VALUES (?, ?, ?)').run(refPayload.jti, refExpIso, nowIso());
      }
    } catch (_) {
      // Ignore invalid optional refresh token on logout
    }
  }
  await logAudit({ actor: req.user, action: 'USER_LOGOUT', resourceType: 'USER', resourceId: req.user.id, ip: req.ip, requestId: req.requestId });
  return ok(res, { logged_out: true });
});

router.get('/me', authenticate(), async (req, res) => {
  const db = getDb();
  const user = await db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  const data = await buildAuthResponse(user);
  delete data.access_token;
  delete data.refresh_token;
  return ok(res, data);
});

router.patch('/me', authenticate(), async (req, res) => {
  const { full_name, email, language_pref, theme_pref, mfa_enabled } = req.body || {};
  const db = getDb();
  const now = nowIso();
  await db.prepare(`
    UPDATE users SET
      full_name = COALESCE(?, full_name),
      email = COALESCE(?, email),
      language_pref = COALESCE(?, language_pref),
      theme_pref = COALESCE(?, theme_pref),
      mfa_enabled = COALESCE(?, mfa_enabled),
      updated_at = ?
    WHERE id = ?
  `).run(full_name || null, email || null, language_pref || null, theme_pref || null, typeof mfa_enabled === 'boolean' ? (mfa_enabled ? 1 : 0) : null, now, req.user.id);
  const updated = await db.prepare('SELECT id, full_name, email, phone_number, role, language_pref, theme_pref, mfa_enabled FROM users WHERE id = ?').get(req.user.id);
  return ok(res, updated);
});

router.post('/change-password', authenticate(), async (req, res) => {
  const { current_password, new_password } = req.body || {};
  if (!new_password || new_password.length < 8) return fail(res, 400, 'WEAK_PASSWORD', 'New password must be at least 8 characters');
  const db = getDb();
  const user = await db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (user.password_hash && (!current_password || !bcrypt.compareSync(String(current_password), user.password_hash))) {
    return fail(res, 400, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect or missing');
  }
  await db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(bcrypt.hashSync(new_password, 10), nowIso(), user.id);
  await logAudit({ actor: req.user, action: 'PASSWORD_CHANGED', resourceType: 'USER', resourceId: user.id, ip: req.ip, requestId: req.requestId });
  return ok(res, { updated: true });
});

router.post('/forgot-password', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const rawId = String(req.body?.identifier || req.body?.email || req.body?.phone_number || '').trim();
    if (rawId) {
      const db = getDb();
      const phoneCandidate = /\d{10}/.test(rawId) && !rawId.includes('@') ? sanitizePhone(rawId) : rawId;
      const user = await db.prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?) OR phone_number = ?').get(rawId, phoneCandidate);
      if (user && user.is_active && !user.is_suspended && user.phone_number) {
        const code = env.IS_DEMO_ENV ? '123456' : String(crypto.randomInt(100000, 999999));
        const expiresAt = new Date(Date.now() + 300000).toISOString();
        await db.prepare('INSERT INTO otp_verifications (id, phone_number, otp_hash, expires_at, resend_available_at, created_at) VALUES (?, ?, ?, ?, ?, ?)')
          .run(uuid(), user.phone_number, hashOtp(code, user.phone_number), expiresAt, nowIso(), nowIso());
        if (env.SMS_GATEWAY_API_KEY || (env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN)) {
          await sendSmsGateway({ phone: user.phone_number, message: `Smart Clinic OS password reset OTP: ${code}`, dltTemplateId: 'OTP_RESET' }).catch(() => {});
        }
        await logAudit({ actor: user, action: 'PASSWORD_RESET_OTP_REQUESTED', resourceType: 'USER', resourceId: user.id, ip: req.ip, requestId: req.requestId });
      }
    }
    return ok(res, { message: 'If an account matches those details, a recovery OTP has been dispatched.' });
  });
});

router.post('/request-email-otp', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) return fail(res, 400, 'VALIDATION_ERROR', 'Valid email address required');
    const db = getDb();
    const user = await db.prepare('SELECT id, email, is_active, is_suspended FROM users WHERE LOWER(email) = LOWER(?)').get(cleanEmail);
    if (user && !user.is_suspended) {
      const code = env.IS_DEMO_ENV ? '123456' : String(crypto.randomInt(100000, 999999));
      const key = `email:${cleanEmail}`;
      const expiresAt = new Date(Date.now() + 300000).toISOString();
      await db.prepare('INSERT INTO otp_verifications (id, phone_number, otp_hash, expires_at, resend_available_at, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(uuid(), key, hashOtp(code, key), expiresAt, nowIso(), nowIso());
    }
    return ok(res, { sent: true, sandbox_hint: env.IS_DEMO_ENV ? 'Use verification code 123456' : undefined });
  });
});

router.post('/reset-password', async (req, res) => {
  const { phone_number, otp_code, new_password } = req.body || {};
  if (!phone_number || !otp_code || !new_password || new_password.length < 8) {
    return fail(res, 400, 'VALIDATION_ERROR', 'Valid mobile, OTP, and 8+ character password are required');
  }
  const db = getDb();
  const phone = sanitizePhone(phone_number);
  if (!(env.IS_DEMO_ENV && String(otp_code).trim() === '123456')) {
    const otpRow = await db.prepare('SELECT * FROM otp_verifications WHERE phone_number = ? AND is_verified = 0 AND expires_at > ? ORDER BY created_at DESC LIMIT 1').get(phone, nowIso());
    if (!otpRow || hashOtp(String(otp_code).trim(), phone) !== otpRow.otp_hash) {
      return fail(res, 400, 'INVALID_OTP', 'Invalid or expired reset OTP');
    }
    await db.prepare('UPDATE otp_verifications SET is_verified = 1 WHERE id = ?').run(otpRow.id);
  }
  const user = await db.prepare('SELECT * FROM users WHERE phone_number = ?').get(phone);
  if (user) {
    await db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(bcrypt.hashSync(new_password, 10), nowIso(), user.id);
  }
  return ok(res, { reset: true, message: 'Password updated. You may now sign in.' });
});

router.post('/verify-email', async (req, res) => {
  const { email, verification_code } = req.body || {};
  if (!email) return fail(res, 400, 'VALIDATION_ERROR', 'Email address is required');
  const db = getDb();
  const cleanEmail = String(email).trim().toLowerCase();
  if (!(env.IS_DEMO_ENV && String(verification_code || '123456').trim() === '123456')) {
    const otpRow = await db.prepare('SELECT * FROM otp_verifications WHERE phone_number = ? AND is_verified = 0 AND expires_at > ? ORDER BY created_at DESC LIMIT 1').get(`email:${cleanEmail}`, nowIso());
    if (!verification_code || !otpRow || hashOtp(String(verification_code).trim(), `email:${cleanEmail}`) !== otpRow.otp_hash) {
      return fail(res, 400, 'INVALID_CODE', 'Invalid or expired email verification code');
    }
    await db.prepare('UPDATE otp_verifications SET is_verified = 1 WHERE id = ?').run(otpRow.id);
  }
  const user = await db.prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?)').get(cleanEmail);
  if (!user) return fail(res, 404, 'USER_NOT_FOUND', 'No account found with that email');
  await db.prepare('UPDATE users SET email_verified = 1, updated_at = ? WHERE id = ?').run(nowIso(), user.id);
  await logAudit({ actor: user, action: 'EMAIL_VERIFIED', resourceType: 'USER', resourceId: user.id, ip: req.ip, requestId: req.requestId });
  return ok(res, { email_verified: true, email: user.email });
});

router.post('/activate', async (req, res) => {
  const { identifier, activation_code } = req.body || {};
  if (!identifier) return fail(res, 400, 'VALIDATION_ERROR', 'Email or mobile number is required');
  const db = getDb();
  const clean = String(identifier).trim();
  const phone = sanitizePhone(clean);
  if (!(env.IS_DEMO_ENV && String(activation_code || '123456').trim() === '123456')) {
    const otpRow = await db.prepare('SELECT * FROM otp_verifications WHERE phone_number IN (?, ?) AND is_verified = 0 AND expires_at > ? ORDER BY created_at DESC LIMIT 1').get(phone, `email:${clean.toLowerCase()}`, nowIso());
    if (!activation_code || !otpRow || hashOtp(String(activation_code).trim(), otpRow.phone_number) !== otpRow.otp_hash) {
      return fail(res, 400, 'INVALID_CODE', 'Invalid or expired activation code');
    }
    await db.prepare('UPDATE otp_verifications SET is_verified = 1 WHERE id = ?').run(otpRow.id);
  }
  const user = await db.prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?) OR phone_number = ?').get(clean, phone);
  if (!user) return fail(res, 404, 'USER_NOT_FOUND', 'Account not found');
  if (user.is_suspended) return fail(res, 403, 'ACCOUNT_SUSPENDED', user.suspension_reason || 'Account is suspended');
  await db.prepare('UPDATE users SET is_active = 1, is_verified = 1, email_verified = 1, updated_at = ? WHERE id = ?').run(nowIso(), user.id);
  await logAudit({ actor: user, action: 'ACCOUNT_ACTIVATED', resourceType: 'USER', resourceId: user.id, ip: req.ip, requestId: req.requestId });
  return ok(res, { activated: true, user_id: user.id });
});

router.post('/consent', authenticate(), async (req, res) => {
  const db = getDb();
  await db.prepare('UPDATE users SET dpdp_consent_accepted = 1, dpdp_consent_at = ? WHERE id = ?').run(nowIso(), req.user.id);
  return ok(res, { consent_accepted: true });
});

module.exports = router;
