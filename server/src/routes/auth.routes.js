const { createAsyncRouter } = require('../utils/asyncRouter');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { getDb, withTransaction, uuid, generateSchid, nowIso, withSystemRlsBypass } = require('../db/database');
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
const {
  hasLiveSmsGateway,
  hasLiveEmailGateway,
  sendSmsGateway,
  sendEmailGateway,
} = require('../services/messagingService');

const router = createAsyncRouter();

function generateOtpCode(isLiveChannel) {
  return isLiveChannel || !env.IS_DEMO_ENV
    ? String(crypto.randomInt(100000, 999999))
    : '123456';
}

async function issueOtpSession(db, targetKey, { isLiveChannel, ttlMs = 120000, cooldownMs = 30000, enforceCooldown = true } = {}) {
  const now = new Date();
  if (enforceCooldown && cooldownMs > 0) {
    const latest = await db.prepare('SELECT * FROM otp_verifications WHERE phone_number = ? ORDER BY created_at DESC LIMIT 1').get(targetKey);
    if (latest && latest.resend_available_at > now.toISOString() && !latest.is_verified) {
      return { cooldownBlocked: true };
    }
  }
  const code = generateOtpCode(isLiveChannel);
  const id = uuid();
  const expiresAt = new Date(now.getTime() + ttlMs).toISOString();
  const resendAt = new Date(now.getTime() + cooldownMs).toISOString();
  await db.prepare(`
    INSERT INTO otp_verifications (id, phone_number, otp_hash, expires_at, resend_available_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(id, targetKey, hashOtp(code, targetKey), expiresAt, resendAt, now.toISOString());
  return { id, code, expiresAt };
}

async function verifyOtpRecord(db, targetKey, code, { allowDemoShortcut = false } = {}) {
  const cleanCode = String(code || '').trim();
  if (!cleanCode) {
    return { ok: false, status: 400, code: 'VALIDATION_ERROR', message: '6-digit verification code is required' };
  }
  if (allowDemoShortcut && env.IS_DEMO_ENV && cleanCode === '123456') {
    return { ok: true, bypassedDemo: true };
  }
  const otpRow = await db.prepare('SELECT * FROM otp_verifications WHERE phone_number = ? AND is_verified = 0 ORDER BY created_at DESC LIMIT 1').get(targetKey);
  if (!otpRow) return { ok: false, status: 401, code: 'OTP_NOT_FOUND', message: 'Invalid or expired OTP session' };
  if (otpRow.expires_at < nowIso()) return { ok: false, status: 401, code: 'OTP_EXPIRED', message: 'OTP has expired. Request a new code.' };
  if (otpRow.attempt_count >= otpRow.max_attempts) return { ok: false, status: 429, code: 'OTP_MAX_ATTEMPTS', message: 'Maximum OTP attempts exceeded.' };

  await db.prepare('UPDATE otp_verifications SET attempt_count = attempt_count + 1 WHERE id = ?').run(otpRow.id);
  if (hashOtp(cleanCode, targetKey) !== otpRow.otp_hash) {
    return { ok: false, status: 401, code: 'INVALID_OTP', message: 'Invalid OTP code' };
  }
  await db.prepare('UPDATE otp_verifications SET is_verified = 1 WHERE id = ?').run(otpRow.id);
  return { ok: true, otpId: otpRow.id };
}

// Link clinic-created (walk-in) records to a newly verified mobile number, and make sure one record exists.
// Call only after the number has been proven by OTP.
async function linkPatientRecords(db, { userId, fullName, phone, email, now }) {
  await db.prepare('UPDATE patients SET user_id = ? WHERE phone_number = ? AND user_id IS NULL').run(userId, phone);
  const linked = await db.prepare('SELECT id FROM patients WHERE user_id = ? LIMIT 1').get(userId);
  if (linked) return;
  const clinic = await db.prepare("SELECT id FROM clinics WHERE verification_status = 'APPROVED' LIMIT 1").get();
  if (!clinic) return;
  const taken = await db.prepare('SELECT id FROM patients WHERE clinic_id = ? AND phone_number = ?').get(clinic.id, phone);
  if (taken) return;
  await db.prepare('INSERT INTO patients (id, user_id, clinic_id, schid, full_name, phone_number, email, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(uuid(), userId, clinic.id, generateSchid(), fullName, phone, email, now);
}

// MFA codes use their own key and are sent to the account's mobile and/or email.
async function issueMfaChallenge(db, user) {
  const smsGw = hasLiveSmsGateway();
  const emailGw = hasLiveEmailGateway();
  const canSms = smsGw.configured && Boolean(user.phone_number);
  const canEmail = emailGw.configured && Boolean(user.email);
  const isLive = canSms || canEmail;
  if (!isLive && !env.IS_DEMO_ENV) {
    return { ok: false, status: 503, code: 'MFA_DELIVERY_UNCONFIGURED', message: 'No SMS or email gateway is available to deliver the MFA code' };
  }
  const code = isLive ? String(crypto.randomInt(100000, 999999)) : '654321';
  const key = `mfa:${user.id}`;
  const expiresAt = new Date(Date.now() + 300000).toISOString();
  await db.prepare('INSERT INTO otp_verifications (id, phone_number, otp_hash, expires_at, resend_available_at, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(uuid(), key, hashOtp(code, key), expiresAt, expiresAt, nowIso());
  let delivered = false;
  if (canSms) {
    const sms = await sendSmsGateway({ phone: user.phone_number, message: `Your Smart Clinic OS sign-in code is ${code}. Valid for 5 minutes.`, dltTemplateId: 'OTP_LOGIN' });
    delivered = delivered || Boolean(sms.sent);
  }
  if (canEmail) {
    const mail = await sendEmailGateway({ to: user.email, ...buildOtpEmailTemplate(code, 'Sign-in') });
    delivered = delivered || Boolean(mail.sent);
  }
  if (isLive && !delivered) {
    return { ok: false, status: 502, code: 'MFA_DELIVERY_FAILED', message: 'Could not deliver the MFA code. Please try again.' };
  }
  return { ok: true, sandbox: !isLive };
}

function buildOtpEmailTemplate(code, purposeLabel = 'Verification') {
  return {
    subject: `Smart Clinic OS — ${purposeLabel} Code: ${code}`,
    text: `Your Smart Clinic OS ${purposeLabel.toLowerCase()} code is ${code}. Valid for 5 minutes. Do not share this code with anyone.`,
    html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;border:1px solid #E4ECE8;border-radius:12px;background:#F5F9F7;"><h2 style="color:#006B4E;margin-top:0;">Smart Clinic OS</h2><p style="color:#101820;">Your <strong>${purposeLabel}</strong> verification code is:</p><div style="font-size:28px;font-weight:800;letter-spacing:6px;padding:14px 20px;background:#FFFFFF;border:1px solid #BCEEDB;border-radius:10px;text-align:center;color:#00875F;">${code}</div><p style="color:#64748B;font-size:13px;margin-top:16px;">This code expires in 5 minutes. Do not share it with anyone.</p></div>`,
  };
}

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
  return withSystemRlsBypass(async () => {
    const { phone_number, purpose } = req.body || {};
    if (!phone_number || String(phone_number).replace(/\D/g, '').length < 10) {
      return fail(res, 400, 'INVALID_PHONE', 'Please enter a valid 10-digit mobile number');
    }
    const smsGw = hasLiveSmsGateway();
    if (!smsGw.configured && !env.IS_DEMO_ENV) {
      return fail(res, 503, 'SMS_GATEWAY_UNCONFIGURED', 'Live SMS gateway is required in production');
    }

    const phone = sanitizePhone(phone_number);
    const db = getDb();
    const session = await issueOtpSession(db, phone, { isLiveChannel: smsGw.configured, ttlMs: 120000, cooldownMs: 30000 });
    if (session.cooldownBlocked) {
      return fail(res, 429, 'OTP_COOLDOWN', 'Please wait 30 seconds before requesting another OTP');
    }

    const templateCode = String(purpose || '').toUpperCase() === 'SIGNUP' ? 'OTP_SIGNUP' : 'OTP_LOGIN';
    const smsStatus = smsGw.configured
      ? await sendSmsGateway({ phone, message: `Your Smart Clinic OS OTP is ${session.code}. Valid for 2 minutes.`, dltTemplateId: templateCode })
      : { sent: false, status: 'DEMO_LOCAL_ONLY', provider: null };

    if (smsGw.configured && !smsStatus.sent) {
      await db.prepare('DELETE FROM otp_verifications WHERE id = ?').run(session.id).catch(() => {});
      return fail(res, 502, 'SMS_DELIVERY_FAILED', `Failed to deliver OTP via ${smsGw.provider}: ${smsStatus.status}`, { provider_error: smsStatus.error });
    }

    return ok(res, {
      session_id: session.id,
      phone_number: phone,
      expires_in_seconds: 120,
      resend_cooldown_seconds: 30,
      sent: smsGw.configured ? true : false,
      delivery_channel: smsStatus.status,
      provider: smsGw.provider,
      sandbox_hint: !smsGw.configured && env.IS_DEMO_ENV ? 'Use sandbox OTP 123456' : undefined,
    });
  });
});

router.post('/verify-otp', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const { phone_number, otp_code, full_name, role, email } = req.body || {};
    if (!phone_number || !otp_code) return fail(res, 400, 'VALIDATION_ERROR', 'Mobile number and 6-digit OTP are required');

    const phone = sanitizePhone(phone_number);
    const db = getDb();
    const check = await verifyOtpRecord(db, phone, otp_code, { allowDemoShortcut: false });
    if (!check.ok) return fail(res, check.status, check.code, check.message);

    let user = await db.prepare('SELECT * FROM users WHERE phone_number = ?').get(phone);
    let isNew = false;
    if (!user) {
      isNew = true;
      const uid = uuid();
      const now = nowIso();
      const assignedRole = ['PATIENT', 'CLINIC_OWNER', 'HOME_PROVIDER'].includes(role) ? role : 'PATIENT';
      const cleanName = String(full_name || '').trim() || 'Smart Clinic User';
      const cleanEmail = email ? String(email).trim().toLowerCase() : null;
      await withTransaction(async (tx) => {
        await tx.prepare(`
          INSERT INTO users (id, phone_number, email, full_name, role, dpdp_consent_accepted, dpdp_consent_at, is_active, is_verified, last_login_at, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, 1, ?, 1, 1, ?, ?, ?)
        `).run(uid, phone, cleanEmail, cleanName, assignedRole, now, now, now, now);

        if (assignedRole === 'PATIENT') {
          await linkPatientRecords(tx, { userId: uid, fullName: cleanName, phone, email: cleanEmail, now });
        } else if (assignedRole === 'HOME_PROVIDER') {
          await tx.prepare(`
            INSERT INTO healthcare_provider_profiles (id, user_id, full_name, specialty, council_registration_number, qualification, verification_status, created_at)
            VALUES (?, ?, ?, 'Registered Nurse', ?, 'B.Sc Nursing', 'DRAFT', ?)
          `).run(uuid(), uid, cleanName, `PEND-${Date.now().toString().slice(-6)}`, now);
        }
      });
      user = await db.prepare('SELECT * FROM users WHERE id = ?').get(uid);
    } else {
      if (!user.is_active) return fail(res, 401, 'ACCOUNT_INACTIVE', 'User account is inactive');
      if (user.is_suspended) return fail(res, 403, 'ACCOUNT_SUSPENDED', 'Account suspended. Contact platform administrator.');
      const nextName = (full_name && user.full_name === 'Smart Clinic User') ? String(full_name).trim() : null;
      await db.prepare('UPDATE users SET is_verified = 1, full_name = COALESCE(?, full_name), last_login_at = ? WHERE id = ?')
        .run(nextName, nowIso(), user.id);
      if (nextName) user = await db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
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
        const issued = await issueMfaChallenge(db, user);
        if (!issued.ok) return fail(res, issued.status, issued.code, issued.message);
        const challengeToken = jwt.sign({ sub: user.id, type: 'mfa_challenge' }, env.JWT_SECRET, { expiresIn: '5m' });
        return ok(res, {
          mfa_required: true,
          mfa_challenge_token: challengeToken,
          sandbox_hint: issued.sandbox ? 'Use MFA code 654321' : undefined,
        });
      }
      const check = await verifyOtpRecord(db, `mfa:${user.id}`, mfa_code);
      if (!check.ok) return fail(res, check.status, check.status === 429 ? check.code : 'INVALID_MFA', check.status === 429 ? check.message : 'Invalid MFA verification code');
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
      const check = await verifyOtpRecord(db, `mfa:${payload.sub}`, mfa_code);
      if (!check.ok) return fail(res, check.status, check.status === 429 ? check.code : 'INVALID_MFA', check.status === 429 ? check.message : 'Invalid MFA verification code');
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
    const { full_name, email, phone_number, password, role, dpdp_consent, otp_code, email_code } = req.body || {};
    if (!full_name || !phone_number || !password) {
      return fail(res, 400, 'VALIDATION_ERROR', 'Full name, mobile number, and password are required');
    }
    if (String(phone_number).replace(/\D/g, '').length < 10) {
      return fail(res, 400, 'INVALID_PHONE', 'Please enter a valid 10-digit mobile number');
    }
    if (String(password).length < 8) {
      return fail(res, 400, 'WEAK_PASSWORD', 'Password must be at least 8 characters');
    }
    if (!dpdp_consent) {
      return fail(res, 400, 'CONSENT_REQUIRED', 'DPDP Act 2023 privacy consent must be accepted');
    }

    const db = getDb();
    const phone = sanitizePhone(phone_number);
    const cleanEmail = email ? String(email).trim().toLowerCase() : null;
    const existing = await db.prepare('SELECT id FROM users WHERE phone_number = ? OR (email IS NOT NULL AND LOWER(email) = LOWER(?))').get(phone, cleanEmail || '');
    if (existing) return fail(res, 409, 'USER_EXISTS', 'An account with this mobile or email already exists');

    // Records are matched to accounts by mobile number, so ownership of the number must be proven.
    if (!String(otp_code ?? '').trim()) {
      return fail(res, 400, 'OTP_REQUIRED', 'Mobile OTP verification is required to complete signup');
    }
    const otpCheck = await verifyOtpRecord(db, phone, otp_code);
    if (!otpCheck.ok) return fail(res, otpCheck.status, otpCheck.code, otpCheck.message);

    let emailVerified = 0;
    if (cleanEmail && email_code !== undefined && email_code !== null && String(email_code).trim() !== '') {
      const emailCheck = await verifyOtpRecord(db, `email:${cleanEmail}`, email_code, { allowDemoShortcut: !hasLiveEmailGateway().configured });
      if (!emailCheck.ok) return fail(res, emailCheck.status, emailCheck.code, emailCheck.message);
      emailVerified = 1;
    }

    const uid = uuid();
    const now = nowIso();
    const allowedRole = ['PATIENT', 'CLINIC_OWNER', 'HOME_PROVIDER'].includes(role) ? role : 'PATIENT';
    const pwdHash = bcrypt.hashSync(password, 10);

    await withTransaction(async (tx) => {
      await tx.prepare(`
        INSERT INTO users (id, phone_number, email, password_hash, full_name, role, email_verified, dpdp_consent_accepted, dpdp_consent_at, is_active, is_verified, last_login_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, 1, 1, ?, ?, ?)
      `).run(uid, phone, cleanEmail, pwdHash, String(full_name).trim(), allowedRole, emailVerified, now, now, now, now);

      if (allowedRole === 'PATIENT') {
        await linkPatientRecords(tx, { userId: uid, fullName: String(full_name).trim(), phone, email: cleanEmail, now });
      } else if (allowedRole === 'HOME_PROVIDER') {
        await tx.prepare(`
          INSERT INTO healthcare_provider_profiles (id, user_id, full_name, specialty, council_registration_number, qualification, verification_status, created_at)
          VALUES (?, ?, ?, 'Registered Nurse', ?, 'B.Sc Nursing', 'DRAFT', ?)
        `).run(uuid(), uid, String(full_name).trim(), `PEND-${Date.now().toString().slice(-6)}`, now);
      }
    });

    let emailDispatchStatus = null;
    const emailGw = hasLiveEmailGateway();
    if (cleanEmail && !emailVerified && emailGw.configured) {
      const emailOtp = await issueOtpSession(db, `email:${cleanEmail}`, { isLiveChannel: true, ttlMs: 300000, cooldownMs: 0, enforceCooldown: false });
      const tpl = buildOtpEmailTemplate(emailOtp.code, 'Welcome & Email Verification');
      const mailRes = await sendEmailGateway({ to: cleanEmail, ...tpl });
      emailDispatchStatus = mailRes.status;
    }

    const user = await db.prepare('SELECT * FROM users WHERE id = ?').get(uid);
    await logAudit({ actor: user, action: 'USER_REGISTERED', resourceType: 'USER', resourceId: uid, ip: req.ip, requestId: req.requestId });
    return ok(res, { email_verification_channel: emailDispatchStatus, ...(await buildAuthResponse(user)) }, undefined, 201);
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
    const smsGw = hasLiveSmsGateway();
    const emailGw = hasLiveEmailGateway();
    let deliveryChannel = 'DEMO_LOCAL_ONLY';

    if (rawId) {
      const db = getDb();
      const phoneCandidate = /\d{10}/.test(rawId) && !rawId.includes('@') ? sanitizePhone(rawId) : rawId;
      const user = await db.prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?) OR phone_number = ?').get(rawId, phoneCandidate);
      if (user && user.is_active && !user.is_suspended && user.phone_number) {
        const isLive = smsGw.configured || (emailGw.configured && Boolean(user.email));
        const session = await issueOtpSession(db, user.phone_number, { isLiveChannel: isLive, ttlMs: 300000, cooldownMs: 0, enforceCooldown: false });
        if (smsGw.configured) {
          const smsRes = await sendSmsGateway({ phone: user.phone_number, message: `Smart Clinic OS password reset OTP: ${session.code}`, dltTemplateId: 'OTP_RESET' });
          deliveryChannel = smsRes.status;
        }
        if (emailGw.configured && user.email) {
          const mailRes = await sendEmailGateway({ to: user.email, ...buildOtpEmailTemplate(session.code, 'Password Reset') });
          if (!smsGw.configured) deliveryChannel = mailRes.status;
        }
        await logAudit({ actor: user, action: 'PASSWORD_RESET_OTP_REQUESTED', resourceType: 'USER', resourceId: user.id, ip: req.ip, requestId: req.requestId });
      }
    }
    return ok(res, {
      message: 'If an account matches those details, a recovery OTP has been dispatched.',
      delivery_channel: deliveryChannel,
      sandbox_hint: !smsGw.configured && !emailGw.configured && env.IS_DEMO_ENV ? 'Use sandbox OTP 123456' : undefined,
    });
  });
});

router.post('/request-email-otp', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) return fail(res, 400, 'VALIDATION_ERROR', 'Valid email address required');

    const emailGw = hasLiveEmailGateway();
    if (!emailGw.configured && !env.IS_DEMO_ENV) {
      return fail(res, 503, 'EMAIL_GATEWAY_UNCONFIGURED', 'Live email provider is required in production');
    }

    const db = getDb();
    const user = await db.prepare('SELECT id, email, is_active, is_suspended FROM users WHERE LOWER(email) = LOWER(?)').get(cleanEmail);
    if (user && user.is_suspended) {
      return fail(res, 403, 'ACCOUNT_SUSPENDED', 'Account suspended. Contact platform administrator.');
    }

    const key = `email:${cleanEmail}`;
    const session = await issueOtpSession(db, key, { isLiveChannel: emailGw.configured, ttlMs: 300000, cooldownMs: 30000 });
    if (session.cooldownBlocked) {
      return fail(res, 429, 'OTP_COOLDOWN', 'Please wait 30 seconds before requesting another email OTP');
    }

    const mailRes = emailGw.configured
      ? await sendEmailGateway({ to: cleanEmail, ...buildOtpEmailTemplate(session.code, 'Email Verification') })
      : { sent: false, status: 'DEMO_LOCAL_ONLY', provider: null };

    if (emailGw.configured && !mailRes.sent) {
      await db.prepare('DELETE FROM otp_verifications WHERE id = ?').run(session.id).catch(() => {});
      return fail(res, 502, 'EMAIL_DELIVERY_FAILED', `Failed to send verification email via ${emailGw.provider}: ${mailRes.status}`, { provider_error: mailRes.error });
    }

    return ok(res, {
      sent: emailGw.configured ? true : true,
      email_dispatched: emailGw.configured,
      delivery_channel: mailRes.status,
      provider: emailGw.provider,
      sandbox_hint: !emailGw.configured && env.IS_DEMO_ENV ? 'Use verification code 123456' : undefined,
    });
  });
});

router.post('/reset-password', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const { phone_number, otp_code, new_password } = req.body || {};
    if (!phone_number || !otp_code || !new_password || String(new_password).length < 8) {
      return fail(res, 400, 'VALIDATION_ERROR', 'Valid mobile, OTP, and 8+ character password are required');
    }
    const db = getDb();
    const phone = sanitizePhone(phone_number);
    const hasLiveChannel = hasLiveSmsGateway().configured || hasLiveEmailGateway().configured;
    const otpCheck = await verifyOtpRecord(db, phone, otp_code, { allowDemoShortcut: !hasLiveChannel });
    if (!otpCheck.ok) {
      return fail(res, 400, otpCheck.code, otpCheck.message === 'Invalid OTP code' ? 'Invalid or expired reset OTP' : otpCheck.message);
    }
    const user = await db.prepare('SELECT * FROM users WHERE phone_number = ?').get(phone);
    if (user) {
      await db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(bcrypt.hashSync(new_password, 10), nowIso(), user.id);
    }
    return ok(res, { reset: true, message: 'Password updated. You may now sign in.' });
  });
});

router.post('/verify-email', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const { email, verification_code } = req.body || {};
    if (!email) return fail(res, 400, 'VALIDATION_ERROR', 'Email address is required');
    const db = getDb();
    const cleanEmail = String(email).trim().toLowerCase();
    const emailGw = hasLiveEmailGateway();
    const suppliedCode = verification_code !== undefined ? verification_code : (!emailGw.configured && env.IS_DEMO_ENV ? '123456' : '');
    const otpCheck = await verifyOtpRecord(db, `email:${cleanEmail}`, suppliedCode, { allowDemoShortcut: !emailGw.configured });
    if (!otpCheck.ok) {
      return fail(res, 400, 'INVALID_CODE', 'Invalid or expired email verification code');
    }
    const user = await db.prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?)').get(cleanEmail);
    if (!user) return fail(res, 404, 'USER_NOT_FOUND', 'No account found with that email');
    await db.prepare('UPDATE users SET email_verified = 1, updated_at = ? WHERE id = ?').run(nowIso(), user.id);
    await logAudit({ actor: user, action: 'EMAIL_VERIFIED', resourceType: 'USER', resourceId: user.id, ip: req.ip, requestId: req.requestId });
    return ok(res, { email_verified: true, email: user.email });
  });
});

router.post('/activate', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const { identifier, activation_code } = req.body || {};
    if (!identifier) return fail(res, 400, 'VALIDATION_ERROR', 'Email or mobile number is required');
    const db = getDb();
    const clean = String(identifier).trim();
    const phone = sanitizePhone(clean);
    const hasLiveChannel = hasLiveSmsGateway().configured || hasLiveEmailGateway().configured;
    const codeKey = clean.includes('@') ? `email:${clean.toLowerCase()}` : phone;
    const check = await verifyOtpRecord(db, codeKey, activation_code, { allowDemoShortcut: !hasLiveChannel });
    if (!check.ok) {
      return fail(res, check.status === 429 ? 429 : 400, check.status === 429 ? check.code : 'INVALID_CODE', check.status === 429 ? check.message : 'Invalid or expired activation code');
    }
    const user = await db.prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?) OR phone_number = ?').get(clean, phone);
    if (!user) return fail(res, 404, 'USER_NOT_FOUND', 'Account not found');
    if (user.is_suspended) return fail(res, 403, 'ACCOUNT_SUSPENDED', user.suspension_reason || 'Account is suspended');
    await db.prepare('UPDATE users SET is_active = 1, is_verified = 1, email_verified = 1, updated_at = ? WHERE id = ?').run(nowIso(), user.id);
    await logAudit({ actor: user, action: 'ACCOUNT_ACTIVATED', resourceType: 'USER', resourceId: user.id, ip: req.ip, requestId: req.requestId });
    return ok(res, { activated: true, user_id: user.id });
  });
});

router.post('/consent', authenticate(), async (req, res) => {
  const db = getDb();
  await db.prepare('UPDATE users SET dpdp_consent_accepted = 1, dpdp_consent_at = ? WHERE id = ?').run(nowIso(), req.user.id);
  return ok(res, { consent_accepted: true });
});

module.exports = router;
